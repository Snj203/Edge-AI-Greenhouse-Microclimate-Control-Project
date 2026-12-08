"""
Tune the day/night schedule of the temperature-integration PID (pid_ti) on the tuning days.

    python scripts/tune_pid_ti.py                  # grid search (~2 min), table
    python scripts/tune_pid_ti.py --write-config   # also store the chosen set-points in configs/default.yaml

Requirement of temperature integration (mpc.ti in the config): the mean temperature of every day at least
mean_target (22 °C) and never below `low` (18 °C). The PID cannot see the forecast, so it gets one fixed
schedule: heating set-point `night` while the sun is below light_threshold, `day` above it; vents above
vent_setpoint. Gains are the tuned PID gains.

Criterion: the least mean energy over the tuning days among the schedules that meet the requirement on EVERY
tuning day (a fixed schedule has to work on cold, cloudy days too; that is exactly what the forecast of the
NN-MPC is for).

    -> results/pid/tuning_ti.csv
"""

import argparse
import copy
import itertools
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd

from src.controllers.controller_pid import PIDController
from src.controllers.experiment import run_offline, tuning_weather, warm_emulator
from src.utils.config import DEFAULT_CONFIG_PATH, ensure_dir, load_config
from src.utils.metrics import control_metrics

NIGHT = np.arange(18.0, 22.01, 0.5)
DAY = np.arange(22.0, 25.51, 0.5)
MEAN_TOLERANCE = 0.05  # °C


# Store the chosen set-points in the pid.ti block, keeping the comments
def write_config(night: float, day: float, path: Path = DEFAULT_CONFIG_PATH):
    text = path.read_text(encoding="utf-8")
    for key, value in (("night_setpoint", night), ("day_setpoint", day)):
        text, n = re.subn(rf"^(    {key}: )[0-9.]+", rf"\g<1>{value:.1f}", text, count=1, flags=re.M)
        if n != 1:
            raise ValueError(f"pid.ti.{key} not found in {path}")
    path.write_text(text, encoding="utf-8")
    print(f"Wrote night {night:g} °C, day {day:g} °C to {path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--write-config", action="store_true")
    args = parser.parse_args()

    cfg = load_config()
    ti = cfg["mpc"]["ti"]
    t0 = time.time()
    # tuning days come with their own (jittered) config; warm-started at the mean target like the comparison
    days = [{"profile": d["profile"], "seed": d["seed"], "weather": d["weather"],
             "emu": warm_emulator(d["weather"], d["cfg"], ti["mean_target"])} for d in tuning_weather(cfg)]
    print(f"{len(days)} tuning days ready ({time.time() - t0:.0f}s)")

    rows = []
    for night, day in itertools.product(NIGHT, DAY):
        per_day = []
        for d in days:
            ctrl = PIDController.from_config(cfg, "heat_vent", night_setpoint=night, day_setpoint=day,
                                             setpoint=night, vent_setpoint=cfg["pid"]["ti"]["vent_setpoint"],
                                             light_threshold=cfg["pid"]["ti"]["light_threshold"])
            log = run_offline(ctrl, copy.deepcopy(d["emu"]), d["weather"])
            m = control_metrics(log, cfg)
            per_day.append((m["total_kwh"], m["temp_mean_c"], m["temp_min_c"]))
        e, mean, tmin = map(np.array, zip(*per_day))
        rows.append({"night": night, "day": day, "kwh_mean": e.mean(), "worst_day_mean_c": mean.min(),
                     "min_temp_c": tmin.min(),
                     "ok": bool((mean >= ti["mean_target"] - MEAN_TOLERANCE).all() and (tmin >= ti["low"] - 0.1).all())})
    table = pd.DataFrame(rows)
    if not table["ok"].any():
        raise RuntimeError("no schedule meets the requirement on every tuning day")
    best = table[table["ok"]].sort_values("kwh_mean").iloc[0]
    table["chosen"] = (table["night"] == best["night"]) & (table["day"] == best["day"])
    out = ensure_dir("results/pid")
    table.round(3).to_csv(out / "tuning_ti.csv", index=False)
    ref = table[(table["night"] == ti["mean_target"]) & (table["day"] == ti["mean_target"])].iloc[0]
    print(table[table["ok"]].sort_values("kwh_mean").head(8).round(2).to_string(index=False))
    print(f"\nChosen: night {best['night']:g} °C, day {best['day']:g} °C -> {best['kwh_mean']:.1f} kWh/day "
          f"(constant 22 °C: {ref['kwh_mean']:.1f} kWh/day, {100 * (best['kwh_mean'] / ref['kwh_mean'] - 1):+.1f} %)")
    print(f"({time.time() - t0:.0f}s)")
    if args.write_config:
        write_config(float(best["night"]), float(best["day"]))


if __name__ == "__main__":
    main()
