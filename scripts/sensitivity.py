"""
Sensitivity of the conclusions to the emulator parameters that were NOT calibrated (or are least certain).

The Texcoco week was measured with the heater and the vents off, so the actuator parameters are assumed,
and the floor heat store is not measured at all. Each of them is changed by ±30 % in the emulator only,
one at a time; the controllers stay as they are (PID gains, the network trained on the nominal emulator,
γ). For the NN-MPC this is also a model-mismatch test: its network no longer matches the "plant".

    heater_max_power   W/m² at 100 % (assumed)
    vent_max_ach       1/h at 100 % ventilation (assumed)
    floor_capacity     J/(m²·K) floor heat store (fitted, but the floor is not measured)
    heat_loss_coeff    W/(m²·K) cover losses (fitted; the main driver of heating energy)

Pairs: hold 22 °C (pid_heat_vent vs nn_mpc) and temperature integration (pid_ti vs nn_mpc_ti).
Days: synthetic winter and spring, the real Texcoco day and a real Kyrgyz spring day.
The question: does the sign of the energy and comfort differences stay the same?

    python scripts/sensitivity.py                 # 4 parameters × 2 changes + nominal (~15 min)
    python scripts/sensitivity.py --tables-only   # tables again from results/sensitivity/runs.csv

    -> results/sensitivity/runs.csv, pairs.csv
"""

import argparse
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd

from src.controllers.experiment import evaluation_days, run_jobs
from src.utils.config import ensure_dir, load_config

PARAMETERS = ["heater_max_power", "vent_max_ach", "floor_capacity", "heat_loss_coeff"]
FACTORS = [0.7, 1.3]
DAYS = ["winter_cloudy_s0", "spring_variable_s0", "texcoco_0914", "kg_bishkek_2024-04-08"]
PAIRS = [("hold 22 °C", "pid_heat_vent", "nn_mpc"), ("temperature integration", "pid_ti", "nn_mpc_ti")]
SATURATED_HOURS = 1.0  # as in run_comparison: such days are left out of energy_diff_pct (all days: _all_days)
OUT = Path("results/sensitivity")


# Jobs: every controller of the pairs × day × (nominal + each parameter × each factor)
def build_jobs(cfg: dict) -> list[dict]:
    days = {d["id"]: d for d in evaluation_days(cfg)}
    phys = cfg["emulator"]["physics"]
    cases = [("nominal", None, 1.0, {})]
    cases += [(f"{p} x{f:g}", p, f, {p: float(phys[p]) * f}) for p in PARAMETERS for f in FACTORS]
    controllers = sorted({c for _, a, b in PAIRS for c in (a, b)})
    return [{"controller": c, "day": days[d], "physics": change, "label": c,
             "case": case, "parameter": p or "nominal", "factor": f}
            for case, p, f, change in cases for d in DAYS for c in controllers]


# One row per case and pair: energy totals and difference, days lower, comfort of both controllers
def pair_table(runs: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for case, g in runs.groupby("case", sort=False):
        for name, pid, mpc in PAIRS:
            a = g[g["controller"] == pid].set_index("day")
            b = g[g["controller"] == mpc].set_index("day")
            days = a.index.intersection(b.index)
            sat = (a.loc[days, "heater_saturated_hours"] > SATURATED_HOURS) | \
                  (b.loc[days, "heater_saturated_hours"] > SATURATED_HOURS)
            use = days[~sat.to_numpy()]
            e_a, e_b = a.loc[use, "total_kwh"].sum(), b.loc[use, "total_kwh"].sum()
            diff = (b.loc[use, "total_kwh"] - a.loc[use, "total_kwh"]).to_numpy()
            row = {"case": case, "parameter": g["parameter"].iloc[0], "factor": g["factor"].iloc[0],
                   "pair": name, "days": len(use), "saturated_days": int(sat.sum()),
                   "pid_kwh": e_a, "nn_mpc_kwh": e_b, "energy_diff_pct": 100 * (e_b - e_a) / e_a,
                   "energy_diff_pct_all_days": 100 * (b.loc[days, "total_kwh"].sum() / a.loc[days, "total_kwh"].sum()
                                                      - 1),
                   "days_nn_mpc_lower": int((diff < 0).sum()), "days_nn_mpc_higher": int((diff > 0).sum()),
                   "pid_rmse_cold_c": float(np.sqrt(np.mean(a.loc[days, "temp_rmse_cold_c"] ** 2))),
                   "nn_mpc_rmse_cold_c": float(np.sqrt(np.mean(b.loc[days, "temp_rmse_cold_c"] ** 2))),
                   "pid_heater_travel": a.loc[days, "heater_travel_pct"].sum(),
                   "nn_mpc_heater_travel": b.loc[days, "heater_travel_pct"].sum(),
                   "pid_ti_max_shortfall_c": a.loc[days, "ti_mean_shortfall_c"].max(),
                   "nn_mpc_ti_max_shortfall_c": b.loc[days, "ti_mean_shortfall_c"].max(),
                   "pid_min_temp_c": a.loc[days, "temp_min_c"].min(),
                   "nn_mpc_min_temp_c": b.loc[days, "temp_min_c"].min(),
                   "nn_mpc_not_converged_steps": int(b.loc[days, "mpc_not_converged_steps"].sum())}
            rows.append(row)
    return pd.DataFrame(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--tables-only", action="store_true", help="recompute the tables from runs.csv")
    parser.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    args = parser.parse_args()
    out = ensure_dir(OUT)
    if args.tables_only:
        runs = pd.read_csv(out / "runs.csv")
    else:
        cfg = load_config()
        jobs = build_jobs(cfg)
        print(f"{len(jobs)} runs on {args.workers} workers")
        t0 = time.time()
        rows = run_jobs(jobs, args.workers, progress_every=20)
        runs = pd.DataFrame([{"case": j["case"], "parameter": j["parameter"], "factor": j["factor"], **r}
                             for j, r in zip(jobs, rows)])
        runs.to_csv(out / "runs.csv", index=False)
        print(f"done in {(time.time() - t0) / 60:.1f} min")
    pairs = pair_table(runs)
    pairs.to_csv(out / "pairs.csv", index=False)
    pd.set_option("display.width", 220)
    cols = ["case", "pair", "days", "saturated_days", "pid_kwh", "nn_mpc_kwh", "energy_diff_pct",
            "energy_diff_pct_all_days", "days_nn_mpc_lower", "pid_rmse_cold_c", "nn_mpc_rmse_cold_c", "nn_mpc_ti_max_shortfall_c",
            "pid_ti_max_shortfall_c", "nn_mpc_min_temp_c", "nn_mpc_not_converged_steps"]
    print(pairs[cols].round(3).to_string(index=False))
    print(f"\nsaved {out / 'runs.csv'} and {out / 'pairs.csv'}")


if __name__ == "__main__":
    main()
