"""
Data of the interactive day replay (web/), from saved results only.

    python scripts/export_replay.py   # -> web/data/index.json, web/data/days/<day>.json

For every evaluation day it writes the weather and the 5-minute logs of the controller pairs with the same goal
(results/comparison/logs), plus the 300 W/m² heater runs of the coldest day (results/winter_capacity/logs).
Day totals come from the runs.csv files. Checks: 288 steps per log, the cumulative kWh of every log ends at total_kwh
of runs.csv, and all controllers of every pair are present.
"""

import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd

from src.controllers.experiment import evaluation_days
from src.utils.config import ensure_dir, load_config

COMP = Path("results/comparison")
WINTER = Path("results/winter_capacity")
OUT = Path("web/data")
STEPS = 288
WINTER_DAY = "kg_naryn_2024-01-09"

CITY = {"bishkek": "Bishkek", "osh": "Osh", "naryn": "Naryn", "cholpon_ata": "Cholpon-Ata"}
PROFILE = {"summer_clear": "Synthetic clear summer", "winter_cloudy": "Synthetic cloudy winter",
           "spring_variable": "Synthetic variable spring"}
GROUP = {"standard": "Standard days (midterm)", "synthetic": "Synthetic weather", "texcoco": "Real days, Texcoco",
         "kyrgyz": "Kyrgyzstan 2024"}
METRICS = ["total_kwh", "heater_kwh", "vent_kwh", "temp_mean_c", "temp_min_c", "temp_max_c", "temp_rmse_cold_c",
           "hours_in_band", "degree_hours_below_target", "degree_hours_above_target", "heater_saturated_hours",
           "heater_travel_pct", "vent_travel_pct", "ti_mean_shortfall_c", "ti_hours_outside_limits",
           "latency_mean_ms", "latency_max_ms"]


def day_label(d: dict) -> tuple[str, str]:
    """Readable name of the day and where its weather comes from."""
    if d["profile"] == "dataset":
        dt = date.fromisoformat(d["day"])
        return f"Texcoco · {dt.day} {dt:%b %Y}", "Real weather of the Texcoco greenhouse site (dataset, Mexico)"
    if d["profile"] in PROFILE:
        return f"{PROFILE[d['profile']]} · seed {d['seed']}", "Synthetic weather profile"
    _, city, iso = d["profile"].split(":")
    dt = date.fromisoformat(iso)
    return f"{CITY[city]} · {dt.day} {dt:%b %Y}", "Real 2024 weather, Open-Meteo archive"


def series(log: pd.DataFrame, col: str, nd: int) -> list:
    vals = log[col].round(nd).tolist()
    return [int(v) if nd == 0 else v for v in vals]


def read_log(path: Path, total_kwh: float, cfg: dict, heater_w: float) -> pd.DataFrame:
    """A log row holds the state at its time and the energy used *before* that step's action. "kwh" is the energy
    by the end of the step (as in the figures): the next row's value, and for the last row that value plus the last
    action's energy. It must end at total_kwh of runs.csv."""
    log = pd.read_csv(path)
    assert len(log) == STEPS, (path, len(log))
    before = log["heater_energy_kwh"] + log["vent_energy_kwh"]
    emu = cfg["emulator"]
    last_kw = (log["heater_power"].iloc[-1] / 100 * heater_w
               + log["ventilation_rate"].iloc[-1] / 100 * emu["physics"]["vent_fan_power"]) * emu["floor_area_m2"] / 1000
    log["kwh"] = before.shift(-1)
    log.loc[log.index[-1], "kwh"] = before.iloc[-1] + last_kw * emu["timestep_minutes"] / 60
    assert abs(log["kwh"].iloc[-1] - total_kwh) < 0.01, (path, log["kwh"].iloc[-1], total_kwh)
    return log


def controller_block(log: pd.DataFrame, mpc: bool) -> dict:
    block = {"T": series(log, "temperature", 2), "RH": series(log, "humidity", 1),
             "heater": series(log, "heater_power", 1), "vent": series(log, "ventilation_rate", 1),
             "kwh": series(log, "kwh", 2)}
    if mpc:
        block["latency_ms"] = series(log, "latency_ms", 0)
    return block


def totals_of(row: pd.Series) -> dict:
    """Day metrics of one run. "mqtt": the run went over the broker one at a time on an idle machine, so only its
    compute times are representative (direct runs share the CPU with parallel processes)."""
    out = {m: (None if pd.isna(row[m]) else round(float(row[m]), 3)) for m in METRICS if m in row}
    out["mqtt"] = bool(row["mqtt"])
    return out


def main():
    cfg = load_config()
    t, b = cfg["target"]["temperature"], cfg["experiment"]["temperature_band"]
    ti, phys = cfg["mpc"]["ti"], cfg["emulator"]["physics"]
    step_h = cfg["emulator"]["timestep_minutes"] / 60
    goals = {
        "hold": {"label": f"Hold {t:g} °C", "pid": "pid_heat_vent", "mpc": "nn_mpc", "target": t, "pid_setpoint": t,
                 "vent_above": t + b, "heater_w_m2": phys["heater_max_power"],
                 "horizon_h": cfg["mpc"]["horizon_steps"] * step_h,
                 "rule": f"Both controllers hold {t:g} °C; vents open above {t + b:g} °C."},
        "band": {"label": f"Comfort band {t - b:g}–{t + b:g} °C", "pid": "pid_band", "mpc": "nn_mpc_band",
                 "band": [t - b, t + b], "pid_setpoint": t - b, "vent_above": t + b, "heater_w_m2": phys["heater_max_power"],
                 "horizon_h": cfg["mpc"]["horizon_steps"] * step_h,
                 "rule": f"Stay within {t - b:g}–{t + b:g} °C with the least energy. The PID heats to {t - b:g} °C."},
        "ti": {"label": "Temperature integration", "pid": "pid_ti", "mpc": "nn_mpc_ti",
               "limits": [ti["low"], ti["high"]], "mean_target": ti["mean_target"],
               "heater_w_m2": phys["heater_max_power"], "horizon_h": ti["horizon_steps"] * step_h,
               "pid_schedule": [cfg["pid"]["ti"]["night_setpoint"], cfg["pid"]["ti"]["day_setpoint"]],
               "light_threshold": cfg["pid"]["ti"]["light_threshold"], "vent_above": cfg["pid"]["ti"]["vent_setpoint"],
               "rule": (f"Daily mean ≥ {ti['mean_target']:g} °C, always within {ti['low']:g}–{ti['high']:g} °C. "
                        f"The PID follows a fixed day/night schedule ({cfg['pid']['ti']['night_setpoint']:g} / "
                        f"{cfg['pid']['ti']['day_setpoint']:g} °C); the NN-MPC plans with the weather forecast.")},
        "heater300": {"label": f"Hold {t:g} °C, heater 300 W/m²", "pid": "pid_heat_vent_300W", "mpc": "nn_mpc_300W",
                      "target": t, "pid_setpoint": t, "vent_above": t + b, "heater_w_m2": 300.0,
                      "horizon_h": cfg["mpc"]["horizon_steps"] * step_h, "days": [WINTER_DAY],
                      "rule": (f"Same controllers as 'Hold {t:g} °C', but the greenhouse has the midterm's "
                               f"300 W/m² heater instead of {phys['heater_max_power']:g} W/m².")},
    }

    runs = pd.read_csv(COMP / "runs.csv")
    runs = runs[runs["mqtt"] == runs.groupby(["controller", "day"])["mqtt"].transform("max")]  # MQTT run if any
    winter = pd.read_csv(WINTER / "runs.csv")
    ensure_dir(OUT / "days")
    days, totals = [], {}
    for d in evaluation_days(cfg):
        label, source = day_label(d)
        ctrls = [g[k] for g in list(goals.values())[:3] for k in ("pid", "mpc")]
        rows = {c: runs[(runs["controller"] == c) & (runs["day"] == d["id"])] for c in ctrls}
        for c, r in rows.items():
            assert len(r) == 1, (c, d["id"], len(r))
        logs = {c: read_log(COMP / "logs" / f"{c}__{d['id']}.csv", rows[c]["total_kwh"].iloc[0], cfg,
                            phys["heater_max_power"]) for c in ctrls}
        tot = {c: totals_of(rows[c].iloc[0]) for c in ctrls}
        if d["id"] == WINTER_DAY:
            for c in ("pid_heat_vent_300W", "nn_mpc_300W"):
                r = winter[winter["controller"] == c]
                assert len(r) == 1, c
                logs[c] = read_log(WINTER / "logs" / f"{c}__{d['id']}.csv", r["total_kwh"].iloc[0], cfg, 300.0)
                tot[c] = totals_of(r.iloc[0])
            ref = logs["nn_mpc"]
            for c in ("pid_heat_vent_300W", "nn_mpc_300W"):
                assert (logs[c]["outdoor_temp"] == ref["outdoor_temp"]).all(), "winter runs: other weather"
        ref = logs["pid_heat_vent"]
        for c, log in logs.items():
            assert (log["time"] == ref["time"]).all() and (log["outdoor_temp"] == ref["outdoor_temp"]).all(), c
        doc = {"id": d["id"], "start": str(ref["time"].iloc[0]), "step_min": cfg["emulator"]["timestep_minutes"],
               "weather": {"outdoor_temp": series(ref, "outdoor_temp", 1), "solar": series(ref, "solar_radiation", 1),
                           "wind": series(ref, "wind_speed", 1)},
               "runs": {c: controller_block(log, c.startswith("nn_mpc")) for c, log in logs.items()}}
        path = OUT / "days" / f"{d['id']}.json"
        path.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
        days.append({"id": d["id"], "label": label, "group": d["group"], "group_label": GROUP[d["group"]],
                     "weather_source": source, "file": f"data/days/{d['id']}.json",
                     "outdoor_min_c": round(float(ref["outdoor_temp"].min()), 1),
                     "outdoor_max_c": round(float(ref["outdoor_temp"].max()), 1)})
        totals[d["id"]] = tot
        print(f"  {path}  {path.stat().st_size / 1024:.0f} KB")

    def pct(a, b_):
        return f"{(b_ - a) / a * 100:+.1f}".replace("-", "−")

    def lowest(p, m):
        lo_p, lo_m = f"{tt[nar][p]['temp_min_c']:.1f}", f"{tt[nar][m]['temp_min_c']:.1f}"
        return f"{lo_p} °C with both" if lo_p == lo_m else f"{lo_p} °C (PID) and {lo_m} °C (NN-MPC)"

    tt = totals
    jan, apr, tex, nar = "kg_bishkek_2024-01-01", "kg_bishkek_2024-04-08", "texcoco_0914", WINTER_DAY
    assert tt[nar]["pid_heat_vent_300W"]["heater_saturated_hours"] == tt[nar]["nn_mpc_300W"]["heater_saturated_hours"]
    featured = [
        {"id": "winter-hold", "title": "Winter: both hold 22 °C", "goal": "hold", "day": jan, "t": 36,
         "text": (f"A cold January day in Bishkek. PID {tt[jan]['pid_heat_vent']['total_kwh']:.2f} kWh, "
                  f"NN-MPC {tt[jan]['nn_mpc']['total_kwh']:.2f} kWh. At a fixed set-point the heat loss is set by the "
                  f"temperature held, not by the controller, so there is nothing to save.")},
        {"id": "spring-ti", "title": "Spring sun: let the sun heat", "goal": "ti", "day": apr, "t": 84,
         "text": (f"Temperature integration on a sunny April day in Bishkek. At sunrise the PID schedule jumps to its "
                  f"day set-point and heats at 100 %. The NN-MPC keeps the air near the 18 °C limit, because its "
                  f"forecast shows that the sun will lift the daily mean: "
                  f"{pct(tt[apr]['pid_ti']['total_kwh'], tt[apr]['nn_mpc_ti']['total_kwh'])} % energy against "
                  f"the PID schedule ({tt[apr]['nn_mpc_ti']['total_kwh']:.0f} vs "
                  f"{tt[apr]['pid_ti']['total_kwh']:.0f} kWh). Its warm period after midnight is a known weakness: "
                  f"the 6-hour horizon does not yet reach the morning sun.")},
        {"id": "texcoco-ti", "title": "Real Texcoco day", "goal": "ti", "day": tex, "t": 78,
         "text": (f"The weather of 14 Sep 2025 at the real greenhouse, same goal. Again the PID heats at 100 % at "
                  f"sunrise while the NN-MPC waits for the sun. The NN-MPC uses "
                  f"{pct(tt[tex]['pid_ti']['total_kwh'], tt[tex]['nn_mpc_ti']['total_kwh'])} % energy against "
                  f"the PID schedule ({tt[tex]['nn_mpc_ti']['total_kwh']:.0f} vs "
                  f"{tt[tex]['pid_ti']['total_kwh']:.0f} kWh).")},
        {"id": "heater-300", "title": "Heater too small", "goal": "heater300", "day": nar, "t": 96,
         "text": (f"The coldest day (Naryn, 9 Jan 2024) with the midterm's 300 W/m² heater. Both controllers run it "
                  f"at 100 % for {tt[nar]['pid_heat_vent_300W']['heater_saturated_hours']:.1f} h and the air falls to "
                  f"{lowest('pid_heat_vent_300W', 'nn_mpc_300W')}. The two lines lie on top of each other: a hardware "
                  f"limit, not a control problem.")},
    ]
    index = {"generated": date.today().isoformat(), "steps": STEPS, "step_min": cfg["emulator"]["timestep_minutes"],
             "floor_area_m2": cfg["emulator"]["floor_area_m2"], "goals": goals, "days": days, "totals": totals,
             "featured": featured,
             "saturation_rule_h": 1.0}
    path = OUT / "index.json"
    path.write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    size = sum(p.stat().st_size for p in OUT.rglob("*.json")) / 1024
    print(f"  {path}\n  {len(days)} days, data {size:.0f} KB")
    for f in featured:
        print(f"  [{f['id']}] {f['text']}")


if __name__ == "__main__":
    main()
