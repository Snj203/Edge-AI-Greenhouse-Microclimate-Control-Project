"""
Winter scenario: what happens when the heater is too small for the night.

The coldest evaluation day (Naryn, 9 January 2024, outdoor minimum −10.3 °C) is run with the final heater
(500 W/m²) and with the midterm heater (300 W/m²), for the PID and the NN-MPC that hold 22 °C. Only the
emulator's heater changes; the controllers stay as they are (as in scripts/sensitivity.py).

The question: is the shortfall at 300 W/m² a property of the controller or of the hardware?

    python scripts/winter_capacity.py          # 4 runs, about 1 min
    -> results/winter_capacity/runs.csv and logs/<controller>_<W>W__<day>.csv
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd

from src.controllers.experiment import evaluation_days, run_jobs
from src.utils.config import ensure_dir, load_config

DAY = "kg_naryn_2024-01-09"
CONTROLLERS = ["pid_heat_vent", "nn_mpc"]
HEATERS = [500.0, 300.0]   # W/m²: final and midterm value
OUT = Path("results/winter_capacity")


def main():
    cfg = load_config()
    day = {d["id"]: d for d in evaluation_days(cfg)}[DAY]
    logs = ensure_dir(OUT / "logs")
    jobs = [{"controller": c, "day": day, "physics": {"heater_max_power": w}, "label": f"{c}_{w:.0f}W",
             "log_dir": str(logs), "heater_w_m2": w} for w in HEATERS for c in CONTROLLERS]
    rows = run_jobs(jobs, workers=4)
    runs = pd.DataFrame([{"heater_w_m2": j["heater_w_m2"], **r} for j, r in zip(jobs, rows)])
    for j in jobs:
        log = pd.read_csv(logs / f"{j['label']}__{DAY}.csv")
        r = runs["controller"] == j["label"]
        runs.loc[r, "min_temp_c"] = log["temperature"].min()
        runs.loc[r, "hours_below_21_5"] = (log["temperature"] < 21.5).sum() * 5 / 60
        runs.loc[r, "hours_heater_full"] = (log["heater_power"] >= 99).sum() * 5 / 60
    runs.to_csv(OUT / "runs.csv", index=False)
    cols = ["controller", "heater_w_m2", "total_kwh", "min_temp_c", "hours_below_21_5", "hours_heater_full",
            "degree_hours_below_target"]
    print(runs[[c for c in cols if c in runs]].round(2).to_string(index=False))


if __name__ == "__main__":
    main()
