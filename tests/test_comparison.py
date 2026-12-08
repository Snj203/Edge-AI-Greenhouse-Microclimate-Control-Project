"""Comparison setup: band objective, PID set-points, warm start per controller, new metrics, evaluation days."""

import numpy as np
import pandas as pd
import pytest

from src.controllers.controller_nn_mpc import NNMPCController
from src.controllers.controller_pid import PIDController
from src.controllers.experiment import (controller_specs, evaluation_days, make_controller, prepare_run,
                                        tuning_weather)
from src.utils.config import load_config
from src.utils.metrics import control_metrics


@pytest.fixture(scope="module")
def cfg():
    return load_config()


# Band objective: zero comfort cost inside the band, exact gradient (finite differences)
def test_band_cost_and_gradient(cfg):
    mpc = NNMPCController.from_config(cfg, objective="band", band=(21.0, 23.0), alpha=0.0, move_weight=0.0)
    assert float(mpc._deviation(22.0)) == 0.0
    assert float(mpc._deviation(20.0)) == pytest.approx(1.0)
    assert float(mpc._deviation(24.5)) == pytest.approx(2.25)
    rng = np.random.default_rng(3)
    x = rng.uniform(0, 1, 2 * mpc.N)
    s0 = np.array([19.5, 70.0, 0.8, 5000.0, 50.0, 18.0])  # below the band: the cost depends on the plan
    w = np.tile([100.0, 2.0, 70.0, 6.0], (mpc.N, 1)).ravel()
    J, g = mpc.cost(x, s0, w)
    assert J > 0
    eps = 1e-5
    num = [(mpc.cost(x + eps * np.eye(len(x))[i], s0, w)[0] - mpc.cost(x - eps * np.eye(len(x))[i], s0, w)[0])
           / (2 * eps) for i in range(len(x))]
    assert np.allclose(g, num, rtol=1e-3, atol=1e-6)


# The band controller costs nothing when it stays inside the band, so with energy priced it does not heat
def test_band_mpc_does_not_heat_inside_band(cfg):
    mpc = NNMPCController.from_config(cfg, objective="band", band=(21.0, 23.0))
    night = {"outdoor_temp": 15.0, "outdoor_humidity": 70.0, "solar_radiation": 0.0, "wind_speed": 3.0}
    obs = {"temperature": 22.5, "humidity": 70.0, "vpd": 0.8, "light_lux": 0.0, "soil_moisture": 50.0,
           "soil_temperature": 20.0, **night}
    heater, _ = mpc(obs)
    assert heater < 5.0
    assert mpc.name == "nn_mpc_band"


# TI objective: control blocks, exact gradient, the mean shortfall is penalised
def test_ti_cost_gradient_and_mean_penalty(cfg):
    mpc = NNMPCController.from_config(cfg, objective="ti", horizon=12, block_steps=6, alpha=0.0, move_weight=0.0)
    assert mpc.n_blocks == 2 and mpc.name == "nn_mpc_ti"
    rng = np.random.default_rng(5)
    x = rng.uniform(0, 1, 2 * mpc.n_blocks)
    s0 = np.array([20.0, 70.0, 0.8, 0.0, 50.0, 18.0])
    w = np.tile([0.0, 2.0, 80.0, 6.0], (mpc.N, 1)).ravel()
    mask = np.ones(mpc.N)
    # a cold day so far: the mean is short, the cost is positive and falls when heating more
    args = (s0, w, 0.0, None, 18.0 * 100, mask, 100.0 + mpc.N)
    J, g = mpc.cost(x, *args)
    assert J > 0 and g[0] < 0
    eps = 1e-5
    num = [(mpc.cost(x + eps * np.eye(len(x))[i], *args)[0] - mpc.cost(x - eps * np.eye(len(x))[i], *args)[0])
           / (2 * eps) for i in range(len(x))]
    assert np.allclose(g, num, rtol=1e-3, atol=1e-5)
    # a warm day so far: no shortfall, a lower cost
    J_ok, _ = mpc.cost(x, s0, w, 0.0, None, 24.0 * 100, mask, 100.0 + mpc.N)
    assert J_ok < J


# TI bookkeeping: steps of today, mask up to midnight, a new day starts afresh
def test_ti_window(cfg):
    mpc = NNMPCController.from_config(cfg, objective="ti")
    mpc.reset()
    past, mask, n = mpc._ti_window({"timestamp": "2025-01-15T00:00:00"}, 21.0)
    assert past == 21.0 and n == 1 + mpc.N and mask.sum() == mpc.N
    past, mask, n = mpc._ti_window({"timestamp": "2025-01-15T23:00:00"}, 20.0)  # 11 steps left today
    i = 23 * 12
    assert mask.sum() == 288 - (i + 1) and n == 288
    assert past == pytest.approx(21.0 + 20.0 + (i + 1 - 2) * mpc.ti_mean)
    past, _, _ = mpc._ti_window({"timestamp": "2025-01-16T00:00:00"}, 19.0)
    assert past == 19.0


# PID schedule: night set-point without sun, day set-point with sun
def test_pid_schedule(cfg):
    pid = PIDController.from_config(cfg, "heat_vent", night_setpoint=20.0, day_setpoint=24.0, setpoint=20.0,
                                    vent_setpoint=26.5, light_threshold=20.0)
    pid({"temperature": 21.0, "solar_radiation": 0.0})
    assert pid.heater.setpoint == 20.0
    heater, _ = pid({"temperature": 21.0, "solar_radiation": 300.0})
    assert pid.heater.setpoint == 24.0 and heater > 0


# PID set-point overrides: heating set-point and absolute vent set-point
def test_pid_setpoints(cfg):
    pid = PIDController.from_config(cfg, "heat_vent", setpoint=21.0, vent_setpoint=23.0, name="pid_band")
    assert pid.heater.setpoint == 21.0 and pid.vent.setpoint == 23.0 and pid.name == "pid_band"
    heater, vent = pid({"temperature": 21.5})
    assert heater == 0.0 and vent == 0.0  # inside 21-23: neither loop acts


# Each controller is warm-started at its own set-point: a 21 °C start has a cooler floor than a 22 °C one
def test_warm_start_at_own_setpoint(cfg):
    _, emu22 = prepare_run(cfg, "winter_cloudy", warm_target=22.0)
    _, emu21 = prepare_run(cfg, "winter_cloudy", warm_target=21.0)
    assert emu21.T < emu22.T and emu21.Tf < emu22.Tf


# Specs and controllers: names, kinds, warm-start set-points
def test_controller_specs(cfg):
    specs = controller_specs(cfg)
    for name in ["pid_heat", "pid_heat_vent", "nn_mpc", "pid_band", "nn_mpc_band", "pid_sp21.5",
                 "nn_mpc_band_21.5", "nn_mpc_t21.5", "nn_mpc_t21"]:
        assert name in specs
    assert specs["pid_band"]["warm"] == 21.0 and specs["nn_mpc_band"]["warm"] == 21.0
    assert make_controller(cfg, "pid_band").heater.setpoint == 21.0
    assert make_controller(cfg, "nn_mpc_t21").target == 21.0
    assert make_controller(cfg, "nn_mpc_band_21.5").band == (21.5, 23.0)


# Evaluation days: groups, no duplicates, none of them a tuning day, Kyrgyz days from the evaluation year
def test_evaluation_days(cfg):
    days = evaluation_days(cfg)
    ids = [d["id"] for d in days]
    assert len(ids) == len(set(ids))
    groups = pd.Series([d["group"] for d in days]).value_counts().to_dict()
    assert groups["standard"] == 4 and groups["synthetic"] == 9
    assert groups["kyrgyz"] == len(cfg["kyrgyz_weather"]["eval_days"])
    year = str(cfg["kyrgyz_weather"]["eval_year"])
    assert all(year in d["profile"] for d in days if d["group"] == "kyrgyz")
    tuning = {(t["profile"], t["seed"]) for t in tuning_weather(cfg) if t["profile"] != "kyrgyz"}
    assert not tuning & {(d["profile"], d["seed"]) for d in days}
    train_days = set(cfg["nn"]["data"]["dataset_weather_days"])
    assert not train_days & {d["day"] for d in days if d["day"]}


# New metrics on a known log: cold/warm RMSE, band tolerance, degree-hours vs target, heater at its limit
def test_new_metrics(cfg):
    temps = [20.98, 22.0, 24.0, 21.0]
    log = pd.DataFrame({"temperature": temps, "heater_power": [100, 50, 0, 99.5], "ventilation_rate": 0.0,
                        "humidity": 65.0, "vpd": 0.8, "light_ppfd": 0.0, "soil_moisture": 50.0,
                        "outdoor_temp": [5.0, 6.0, 7.0, 8.0]})
    m = control_metrics(log, cfg)
    h = cfg["emulator"]["timestep_minutes"] / 60
    assert m["hours_in_band"] == pytest.approx(3 * h)        # 20.98 counts as inside (tolerance), 24 does not
    assert m["temp_rmse_cold_c"] == pytest.approx(np.sqrt((1.02 ** 2 + 1.0) / 4))
    assert m["temp_rmse_warm_c"] == pytest.approx(np.sqrt(4.0 / 4))
    assert m["degree_hours_below_target"] == pytest.approx((1.02 + 1.0) * h)
    assert m["degree_hours_above_target"] == pytest.approx(2.0 * h)
    assert m["heater_saturated_hours"] == pytest.approx(2 * h)
    assert m["outdoor_temp_mean_c"] == pytest.approx(6.5)


# Sensitivity runs: a changed emulator parameter reaches the plant and the energy meter, not the controller
def test_run_job_physics_change(cfg):
    from src.controllers.experiment import run_job
    day = {d["id"]: d for d in evaluation_days(cfg)}["winter_cloudy_s0"]
    base = run_job({"controller": "pid_heat_vent", "day": day})
    leaky = run_job({"controller": "pid_heat_vent", "day": day,
                     "physics": {"heat_loss_coeff": cfg["emulator"]["physics"]["heat_loss_coeff"] * 1.3}})
    weak = run_job({"controller": "pid_heat_vent", "day": day, "physics": {"heater_max_power": 350.0}})
    assert leaky["total_kwh"] > 1.1 * base["total_kwh"]
    assert weak["heater_pct_hours"] > 1.2 * base["heater_pct_hours"]
    assert abs(weak["total_kwh"] - base["total_kwh"]) < 0.1 * base["total_kwh"]
    assert load_config()["emulator"]["physics"]["heat_loss_coeff"] == cfg["emulator"]["physics"]["heat_loss_coeff"]
