"""
Runs with a controller: one controller, one weather profile, 24 hours.

Warm start: before the evaluated day its weather is replayed `experiment.spin_up_days` times while a
reference thermostat holds the target. Without it a 24-hour run would mostly measure warming up a
cold greenhouse (in winter the floor alone adds ~20 % to the day's heating). The reference thermostat
is not one of the compared controllers, so every controller starts from the identical state.

Two ways to run, with identical results:
    offline  the controller is called directly (fast: tuning, tests)
    mqtt     emulator and controller talk through the Mosquitto broker, the emulator waiting
             for the reply to every step (lockstep)
"""

import copy
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import numpy as np
import pandas as pd

from src.controllers.base import Controller
from src.controllers.controller_nn_mpc import NNMPCController
from src.controllers.controller_pid import PIDController
from src.controllers.mqtt_node import ControllerNode
from src.emulator.greenhouse_emulator import GreenhouseEmulator
from src.emulator.mqtt_node import EmulatorNode
from src.emulator.simulation import create_emulator, forecast_at, hold_target_policy, weather_at
from src.emulator.weather import KG_PREFIX, SYNTHETIC_PROFILES, build_weather
from src.models.data import jittered_cfg
from src.utils.config import load_config
from src.utils.metrics import control_metrics

TUNING_SEEDS = (101, 102, 103)


# Emulator at the start of the weather, after `spin_up_days` with the reference thermostat holding `target`
# (default: the config target) and venting above `vent_above` (default: target + band). Each controller is
# warmed up at its own heating set-point: a controller that holds 21 °C must not start with a floor charged
# to 22 °C, whose stored heat it would then get for free during the evaluated day.
def warm_emulator(weather: pd.DataFrame, cfg: dict, target: float | None = None,
                  vent_above: float | None = None) -> GreenhouseEmulator:
    exp = cfg["experiment"]
    target = cfg["target"]["temperature"] if target is None else float(target)
    vent_above = cfg["target"]["temperature"] + exp["temperature_band"] if vent_above is None else float(vent_above)
    policy = hold_target_policy(target, vent_above=vent_above)
    return create_emulator(weather, cfg, spin_up_days=exp["spin_up_days"], spin_up_policy=policy)


# Days for tuning controllers, never used for evaluation: 3 synthetic profiles × 3 seeds with
# randomly changed weather, then the Kyrgyz tuning days of the config (training year, not the evaluation year).
# Each day: {"profile", "seed", "cfg" (changed copy), "weather"}
def tuning_weather(cfg: dict) -> list[dict]:
    rng = np.random.default_rng(2024)
    days = []
    for profile in SYNTHETIC_PROFILES:
        for seed in TUNING_SEEDS:
            day_cfg = jittered_cfg(cfg, profile, rng)
            weather = build_weather(day_cfg, profile, hours=cfg["experiment"]["hours"], seed=seed)
            days.append({"profile": profile, "seed": seed, "cfg": day_cfg, "weather": weather})
    for i, profile in enumerate(cfg["experiment"].get("kyrgyz_tuning_days", [])):
        weather = build_weather(cfg, profile, hours=cfg["experiment"]["hours"])
        days.append({"profile": "kyrgyz", "seed": i, "cfg": cfg, "weather": weather})
    return days


# Weather of the evaluated day and a warm-started emulator. `day` replays another Texcoco day with the
# dataset profile; warm_target / vent_above set the warm start (default: the config target)
def prepare_run(cfg: dict, profile: str, seed: int = 0, hours: float | None = None, day: str | None = None,
                warm_target: float | None = None, vent_above: float | None = None):
    if day is not None:
        cfg = copy.deepcopy(cfg)
        cfg["weather_profiles"]["dataset"]["day"] = day
    weather = build_weather(cfg, profile, hours or cfg["experiment"]["hours"], seed)
    return weather, warm_emulator(weather, cfg, warm_target, vent_above)


# Evaluated day with weather for the forecast past its end: the weather is built for hours + extra_hours
# and the day is its first `hours`, so every controller sees the same day whatever its horizon. Where the
# data ends earlier (the last Texcoco day) the forecast holds the last value.
# Returns (weather of the day, warm-started emulator, forecast weather)
def prepare_day(cfg: dict, day: dict, warm_target: float | None = None, extra_hours: float | None = None):
    hours = cfg["experiment"]["hours"]
    extra = cfg["experiment"].get("forecast_extra_hours", 0) if extra_hours is None else extra_hours
    if day.get("day") is not None:
        cfg = copy.deepcopy(cfg)
        cfg["weather_profiles"]["dataset"]["day"] = day["day"]
    try:
        full = build_weather(cfg, day["profile"], hours + extra, day.get("seed", 0))
    except ValueError:
        full = build_weather(cfg, day["profile"], hours, day.get("seed", 0))
    n = round(hours * 60 / cfg["emulator"]["timestep_minutes"])
    weather = full.iloc[:n].copy()
    weather.attrs = dict(full.attrs)
    return weather, warm_emulator(weather, cfg, warm_target), full


# Days of the controller comparison. None of them is a tuning day, and the weather of none of them was
# used to train the network. Each day: {"id", "group", "profile", "seed", "day"}
#   standard  the 4 days of parts 1-4: real Texcoco day + the 3 synthetic profiles with seed 0
#   synthetic the 3 synthetic profiles with seeds 1-3
#   texcoco   the other real Texcoco evaluation days
#   kyrgyz    one representative day per city and month of the evaluation year
def evaluation_days(cfg: dict) -> list[dict]:
    std_day = cfg["weather_profiles"]["dataset"]["day"]
    days = [{"id": f"texcoco_{std_day[5:7]}{std_day[8:]}", "group": "standard", "profile": "dataset",
             "seed": 0, "day": std_day}]
    days += [{"id": f"{p}_s0", "group": "standard", "profile": p, "seed": 0, "day": None}
             for p in SYNTHETIC_PROFILES]
    days += [{"id": f"{p}_s{s}", "group": "synthetic", "profile": p, "seed": s, "day": None}
             for p in SYNTHETIC_PROFILES for s in (1, 2, 3)]
    days += [{"id": f"texcoco_{d[5:7]}{d[8:]}", "group": "texcoco", "profile": "dataset", "seed": 0, "day": d}
             for d in cfg["experiment"].get("texcoco_eval_days", [])]
    days += [{"id": p.replace(KG_PREFIX, "kg_").replace(":", "_"), "group": "kyrgyz", "profile": p,
              "seed": 0, "day": None} for p in cfg["kyrgyz_weather"].get("eval_days", [])]
    return days


# The compared controllers, built from the config target T (22 °C) and band b (1 °C):
#   pid_heat        heater-only PID at T (the plan's baseline)
#   pid_heat_vent   PID at T, vents above T + b                     ┐ same goal: hold T
#   nn_mpc          NN-MPC, plan's cost (T − target)²               ┘
#   pid_band        PID heating to T − b, vents above T + b          ┐ same goal: stay inside T ± b
#   nn_mpc_band     NN-MPC, zero cost inside T ± b                   ┘   with the least energy
# plus a sweep of lower set-points for the energy-comfort curves. "warm" = set-point of the warm start
def controller_specs(cfg: dict) -> dict[str, dict]:
    t, b = cfg["target"]["temperature"], cfg["experiment"]["temperature_band"]
    vent = t + b
    specs = {
        "pid_heat": {"kind": "pid", "mode": "heat", "setpoint": t, "warm": t},
        "pid_heat_vent": {"kind": "pid", "mode": "heat_vent", "setpoint": t, "vent_setpoint": vent, "warm": t},
        "nn_mpc": {"kind": "mpc", "objective": "track", "target": t, "warm": t},
        "pid_band": {"kind": "pid", "mode": "heat_vent", "setpoint": t - b, "vent_setpoint": vent, "warm": t - b},
        "nn_mpc_band": {"kind": "mpc", "objective": "band", "band": (t - b, vent), "warm": t - b},
    }
    for sp in (t - b / 2,):
        specs[f"pid_sp{sp:g}"] = {"kind": "pid", "mode": "heat_vent", "setpoint": sp, "vent_setpoint": vent,
                                  "warm": sp}
        specs[f"nn_mpc_band_{sp:g}"] = {"kind": "mpc", "objective": "band", "band": (sp, vent), "warm": sp}
    for sp in (t - b / 2, t - b):
        specs[f"nn_mpc_t{sp:g}"] = {"kind": "mpc", "objective": "track", "target": sp, "warm": sp}
    # temperature integration: daily (calendar-day) mean ≥ T, always within the TI limits; both warm-started at T
    ti = cfg["pid"]["ti"]
    specs["pid_ti"] = {"kind": "pid", "mode": "heat_vent", "setpoint": ti["night_setpoint"],
                       "vent_setpoint": ti["vent_setpoint"], "night_setpoint": ti["night_setpoint"],
                       "day_setpoint": ti["day_setpoint"], "light_threshold": ti["light_threshold"], "warm": t}
    specs["nn_mpc_ti"] = {"kind": "mpc", "objective": "ti", "warm": t}
    return specs


# Controller from its name in controller_specs; overrides go to NNMPCController.from_config (e.g. horizon)
def make_controller(cfg: dict, name: str, **overrides) -> Controller:
    spec = controller_specs(cfg)[name]
    if spec["kind"] == "pid":
        keys = ("setpoint", "vent_setpoint", "night_setpoint", "day_setpoint", "light_threshold")
        gains = {k: spec[k] for k in keys if k in spec} | overrides
        return PIDController.from_config(cfg, spec["mode"], name=name, **gains)
    kwargs = {k: spec[k] for k in ("objective", "target", "band") if k in spec}
    return NNMPCController.from_config(cfg, name=name, **kwargs, **overrides)


# One run of a comparison: controller `name` on evaluation day `day` -> one row of metrics.
# Runs in a worker process (everything is rebuilt from the config); the per-step log is saved if log_dir is set
#   job["physics"] (optional) changes the emulator's physical parameters only: the controller is built from
#   the nominal config and does not know (a model-mismatch check); energy is metered with the changed values
def run_job(job: dict) -> dict:
    cfg = load_config()
    name, day = job["controller"], job["day"]
    overrides = job.get("overrides", {})
    spec = controller_specs(cfg)[name]
    ctrl = make_controller(cfg, name, **overrides)
    if job.get("physics"):
        cfg = copy.deepcopy(cfg)
        cfg["emulator"]["physics"].update(job["physics"])
    weather, emu, forecast = prepare_day(cfg, day, warm_target=spec["warm"])
    log = (run_mqtt(ctrl, emu, weather, cfg, forecast_weather=forecast) if job.get("mqtt")
           else run_offline(ctrl, emu, weather, forecast))
    label = job.get("label", name)
    row = {"controller": label, "base_controller": name, "day": day["id"], "group": day["group"],
           "mqtt": bool(job.get("mqtt")), **{f"param_{k}": v for k, v in overrides.items()},
           **control_metrics(log, cfg)}
    if job.get("mqtt"):
        row["mqtt_commands"] = log.attrs["mqtt"]["commands_received"]
        row["mqtt_timeouts"] = log.attrs["mqtt"]["timeouts"]
    if "mpc_converged" in log:
        row["mpc_not_converged_steps"] = int((~log["mpc_converged"].astype(bool)).sum())
    if job.get("log_dir"):
        log.to_csv(Path(job["log_dir"]) / f"{label}__{day['id']}.csv", index=False, float_format="%.4f")
    return row


# Many jobs: first all offline jobs in parallel worker processes, then the MQTT jobs and the jobs marked
# "sequential" one at a time in this process, on an idle machine (MQTT jobs share the broker topics, and
# their compute times are the ones reported). Returns the rows in the order of the jobs
def run_jobs(jobs: list[dict], workers: int, progress_every: int = 10) -> list[dict]:
    rows: dict[int, dict] = {}
    t0 = time.time()
    parallel = [(i, j) for i, j in enumerate(jobs) if not (j.get("mqtt") or j.get("sequential"))]
    if parallel:
        with ProcessPoolExecutor(workers) as pool:
            futures = {pool.submit(run_job, j): i for i, j in parallel}
            for n, fut in enumerate(as_completed(futures), 1):
                rows[futures[fut]] = fut.result()
                if n % progress_every == 0 or n == len(futures):
                    print(f"  parallel runs {n}/{len(futures)}  ({time.time() - t0:.0f}s)", flush=True)
    for i, j in enumerate(jobs):
        if j.get("mqtt") or j.get("sequential"):
            rows[i] = run_job(j)
            how = "mqtt" if j.get("mqtt") else "sequential"
            print(f"  {how} {j.get('label', j['controller'])} / {j['day']['id']}  ({time.time() - t0:.0f}s)",
                  flush=True)
    return [rows[i] for i in range(len(jobs))]


# Run with direct calls, no MQTT; the controller gets the same message as over MQTT. One row per step.
# The forecast comes from forecast_weather (default: the day's weather), which may run past the end of the day
def run_offline(controller: Controller, emu: GreenhouseEmulator, weather: pd.DataFrame,
                forecast_weather: pd.DataFrame | None = None) -> pd.DataFrame:
    controller.reset()
    fw = weather if forecast_weather is None else forecast_weather
    rows = []
    for k in range(len(weather)):
        w = weather_at(weather, k)
        obs = emu.observe(w)
        payload = {"timestamp": emu.time.isoformat(), "step": k, **obs}
        if controller.forecast_steps:
            payload["forecast"] = forecast_at(fw, k, controller.forecast_steps)
        heater, vent = controller(payload)
        rows.append({"time": emu.time, "step": k, **obs, "heater_power": heater, "ventilation_rate": vent,
                     "heater_energy_kwh": emu.heater_energy_kwh, "vent_energy_kwh": emu.vent_energy_kwh,
                     "latency_ms": controller.last_latency_ms, **controller.last_info})
        emu.step(w, heater, vent)
    return pd.DataFrame(rows)


# Run with the emulator and the controller as two MQTT nodes (in this process) talking through the broker.
# log.attrs["mqtt"] holds the number of commands received and of lockstep waits that timed out
def run_mqtt(controller: Controller, emu: GreenhouseEmulator, weather: pd.DataFrame, cfg: dict,
             command_timeout: float = 5.0, verbose: bool = False,
             forecast_weather: pd.DataFrame | None = None) -> pd.DataFrame:
    node = ControllerNode(cfg, controller, verbose=verbose).start()
    try:
        time.sleep(0.2)  # let the controller's subscriptions settle
        emulator = EmulatorNode(cfg, emu, weather, lockstep=True, command_timeout=command_timeout, verbose=verbose,
                                forecast_steps=controller.forecast_steps, forecast_weather=forecast_weather)
        log = emulator.run()
        node.wait(2.0)
    finally:
        node.stop()
    log["latency_ms"] = log["step"].map(node.latency_ms)
    info = pd.DataFrame.from_dict(node.info, orient="index")
    for col in info.columns:
        log[col] = log["step"].map(info[col])
    log.attrs["mqtt"] = {"commands_received": emulator.commands_received, "timeouts": emulator.timeouts}
    return log


# Warm-started run of a controller on a weather profile; returns the log and its metrics
def run_experiment(controller: Controller, profile: str, cfg: dict, mqtt: bool = False, seed: int = 0,
                   hours: float | None = None) -> tuple[pd.DataFrame, dict]:
    weather, emu = prepare_run(cfg, profile, seed, hours)
    log = run_mqtt(controller, emu, weather, cfg) if mqtt else run_offline(controller, emu, weather)
    return log, control_metrics(log, cfg)
