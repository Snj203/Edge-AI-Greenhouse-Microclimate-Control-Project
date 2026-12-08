"""
Full comparison of PID and NN-MPC (weekend 6 of the plan).

    python scripts/run_comparison.py              # all controllers × all evaluation days (~30 min)
    python scripts/run_comparison.py --quick      # 3 days, main controllers, no MQTT / horizon (~2 min)
    python scripts/run_comparison.py --tables-only  # statistics again from results/comparison/runs.csv

Evaluation days (src/controllers/experiment.py: evaluation_days): the 4 standard days, 9 more synthetic days,
2 more real Texcoco days and 12 Kyrgyz days of 2024. None is a tuning day, and the network never saw their
weather in training. Every controller is warm-started at its own heating set-point.

Pairs (each compares controllers with the same goal):
    hold 22 °C         pid_heat_vent  vs nn_mpc         the plan's comparison
    band 21-23 °C      pid_band       vs nn_mpc_band    least energy inside the band
    band 21.5-23 °C    pid_sp21.5     vs nn_mpc_band_21.5
    plan-style         pid_heat_vent  vs nn_mpc_band    UNEQUAL comfort (22 °C vs 21-23 °C), for reference only
    temperature integration  pid_ti   vs nn_mpc_ti      daily mean ≥ 22 °C, always 18-27 °C: fixed day/night
                                                        schedule vs NN-MPC with the weather forecast
    TI vs constant 22 °C     pid_heat_vent vs nn_mpc_ti what temperature integration saves over the plan's goal

Statistics per pair: totals over the days, per-day differences with a bootstrap 95 % confidence interval
(days resampled) and the number of days won / lost by the NN-MPC. Days on which the heater of either
controller is at its limit for more than an hour are left out of the energy statistics.

The 4 standard days run over MQTT (lockstep, one at a time on an idle machine): their compute times are the
reported ones. Horizon study: NN-MPC (plan's cost) with N = 6 / 12 / 24 on the standard days, and its compute
time measured one run at a time on the spring day.

    -> results/comparison/runs.csv, summary.csv, pairs.csv, horizon.csv, logs/
"""

import argparse
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd

from src.controllers.experiment import controller_specs, evaluation_days, run_jobs
from src.utils.config import ensure_dir, load_config

PAIRS = [
    ("hold 22 °C", "pid_heat_vent", "nn_mpc"),
    ("band 21-23 °C", "pid_band", "nn_mpc_band"),
    ("band 21.5-23 °C", "pid_sp21.5", "nn_mpc_band_21.5"),
    ("plan-style, unequal comfort", "pid_heat_vent", "nn_mpc_band"),
    ("temperature integration", "pid_ti", "nn_mpc_ti"),
    ("TI vs constant 22 °C", "pid_heat_vent", "nn_mpc_ti"),
]
MQTT_CONTROLLERS = ["pid_heat_vent", "nn_mpc", "pid_band", "nn_mpc_band", "pid_ti", "nn_mpc_ti"]
QUICK_DAYS = ["winter_cloudy_s0", "texcoco_0914", "kg_bishkek_2024-01-01"]
HORIZONS = [6, 12, 24]
LATENCY_DAY = "spring_variable_s0"
# metric -> (lower is better?, aggregate over days: "sum" or "rms")
METRICS = {
    "total_kwh": "sum", "heater_kwh": "sum", "vent_kwh": "sum",
    "temp_rmse_c": "rms", "temp_rmse_cold_c": "rms", "temp_rmse_warm_c": "rms",
    "cold_degree_hours": "sum", "warm_degree_hours": "sum",
    "degree_hours_below_target": "sum", "degree_hours_above_target": "sum",
    "hours_in_band": "sum", "heater_travel_pct": "sum", "vent_travel_pct": "sum",
    "temp_mean_c": "mean", "temp_min_c": "min", "ti_mean_shortfall_c": "sum", "ti_hours_outside_limits": "sum",
    "ti_degree_hours_below_low": "sum",
}
SATURATED_HOURS = 1.0  # heater at its limit longer than this: the day says nothing about energy


# Aggregate of one metric over days: sum, pooled RMS (all days have the same length), mean or min
def aggregate(values: pd.Series, how: str) -> float:
    if how == "sum":
        return float(values.sum())
    if how == "mean":
        return float(values.mean())
    if how == "min":
        return float(values.min())
    return float(np.sqrt(np.mean(values ** 2)))


# Bootstrap 95 % interval of the mean of x (days resampled with replacement)
def bootstrap_ci(x: np.ndarray, n: int = 5000, seed: int = 0) -> tuple[float, float]:
    if len(x) < 2:
        return float("nan"), float("nan")
    rng = np.random.default_rng(seed)
    means = rng.choice(x, size=(n, len(x)), replace=True).mean(axis=1)
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))


# Per controller and day group: number of days and every metric aggregated
def summary_table(runs: pd.DataFrame) -> pd.DataFrame:
    rows = []
    main = runs[~runs["controller"].str.contains(r"_N\d+$|_latency$", regex=True)]
    for (ctrl, group), g in pd.concat([main.assign(group="all"), main]).groupby(["controller", "group"]):
        row = {"controller": ctrl, "group": group, "days": len(g)}
        row.update({m: aggregate(g[m], how) for m, how in METRICS.items()})
        row["heater_saturated_days"] = int((g["heater_saturated_hours"] > SATURATED_HOURS).sum())
        if "latency_mean_ms" in g and g["mqtt"].any():
            lat = g[g["mqtt"]]
            row["latency_mean_ms"] = float(lat["latency_mean_ms"].mean())
            row["latency_max_ms"] = float(lat["latency_max_ms"].max())
        rows.append(row)
    return pd.DataFrame(rows)


# Statistics of every pair, for all days and per day group
def pair_table(runs: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for name, pid, mpc in PAIRS:
        a = runs[runs["controller"] == pid].set_index("day")
        b = runs[runs["controller"] == mpc].set_index("day")
        days = a.index.intersection(b.index)
        if days.empty:
            continue
        saturated = (a.loc[days, "heater_saturated_hours"] > SATURATED_HOURS) | \
                    (b.loc[days, "heater_saturated_hours"] > SATURATED_HOURS)
        groups = {"all": days, **{g: days[a.loc[days, "group"] == g] for g in a.loc[days, "group"].unique()}}
        for group, gdays in groups.items():
            for metric, how in METRICS.items():
                use = gdays[~saturated.loc[gdays].to_numpy()] if metric.endswith("kwh") else gdays
                if use.empty:
                    continue
                x, y = a.loc[use, metric], b.loc[use, metric]
                diff = (y - x).to_numpy(float)
                lo, hi = bootstrap_ci(diff)
                tot_x, tot_y = aggregate(x, how), aggregate(y, how)
                rows.append({
                    "pair": name, "pid": pid, "nn_mpc": mpc, "group": group, "metric": metric,
                    "days": len(use), "pid_total": tot_x, "nn_mpc_total": tot_y,
                    "difference": tot_y - tot_x,
                    "difference_pct": 100 * (tot_y - tot_x) / tot_x if abs(tot_x) > 1e-9 else float("nan"),
                    "mean_daily_diff": float(diff.mean()), "ci95_low": lo, "ci95_high": hi,
                    "days_nn_mpc_lower": int((diff < -1e-9).sum()), "days_nn_mpc_higher": int((diff > 1e-9).sum()),
                    "excluded_saturated_days": int(saturated.loc[gdays].sum()) if metric.endswith("kwh") else 0,
                })
    return pd.DataFrame(rows)


# Horizon study: one row per horizon (totals over the standard days + compute time on the spring day)
def horizon_table(runs: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for n in HORIZONS:
        label = "nn_mpc" if n == 12 else f"nn_mpc_N{n}"
        g = runs[(runs["controller"] == label) & (runs["group"] == "standard")]
        lat = runs[runs["controller"] == f"nn_mpc_N{n}_latency"]
        if g.empty:
            continue
        rows.append({"horizon_steps": n, "horizon_hours": n * 5 / 60, "days": len(g),
                     **{m: aggregate(g[m], METRICS[m]) for m in
                        ["total_kwh", "temp_rmse_c", "temp_rmse_cold_c", "cold_degree_hours", "warm_degree_hours",
                         "heater_travel_pct"]},
                     "latency_mean_ms": float(lat["latency_mean_ms"].iloc[0]) if len(lat) else float("nan"),
                     "latency_p95_ms": float(lat["latency_p95_ms"].iloc[0]) if len(lat) else float("nan"),
                     "latency_max_ms": float(lat["latency_max_ms"].iloc[0]) if len(lat) else float("nan")})
    return pd.DataFrame(rows)


# All jobs of the comparison
def build_jobs(cfg: dict, quick: bool, mqtt: bool, log_dir: Path) -> list[dict]:
    days = evaluation_days(cfg)
    names = list(controller_specs(cfg))
    if quick:
        days = [d for d in days if d["id"] in QUICK_DAYS]
        names = ["pid_heat_vent", "nn_mpc", "pid_band", "nn_mpc_band"]
    jobs = []
    for day in days:
        for name in names:
            jobs.append({"controller": name, "day": day, "log_dir": str(log_dir),
                         "mqtt": mqtt and not quick and day["group"] == "standard" and name in MQTT_CONTROLLERS})
    if not quick:
        std = [d for d in days if d["group"] == "standard"]
        for n in HORIZONS:
            if n != 12:
                jobs += [{"controller": "nn_mpc", "label": f"nn_mpc_N{n}", "day": d, "overrides": {"horizon": n},
                          "log_dir": str(log_dir)} for d in std]
            spring = next(d for d in std if d["id"] == LATENCY_DAY)
            jobs.append({"controller": "nn_mpc", "label": f"nn_mpc_N{n}_latency", "day": spring,
                         "overrides": {"horizon": n}, "sequential": True})
    return jobs


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--quick", action="store_true", help="3 days, main controllers, offline")
    parser.add_argument("--offline", action="store_true", help="no MQTT runs (standard days run offline too)")
    parser.add_argument("--tables-only", action="store_true", help="recompute the tables from runs.csv")
    parser.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 2))
    args = parser.parse_args()

    cfg = load_config()
    out = ensure_dir("results/comparison_quick" if args.quick else "results/comparison")
    log_dir = out / "logs"
    log_dir.mkdir(exist_ok=True)
    if args.tables_only:
        runs = pd.read_csv(out / "runs.csv")
    else:
        jobs = build_jobs(cfg, args.quick, not args.offline, log_dir)
        print(f"{len(jobs)} runs ({sum(bool(j.get('mqtt')) for j in jobs)} over MQTT) on {args.workers} workers")
        t0 = time.time()
        runs = pd.DataFrame(run_jobs(jobs, args.workers))
        runs.to_csv(out / "runs.csv", index=False, float_format="%.5g")
        print(f"All runs done in {(time.time() - t0) / 60:.1f} min")

    summary = summary_table(runs)
    pairs = pair_table(runs)
    summary.to_csv(out / "summary.csv", index=False, float_format="%.5g")
    pairs.to_csv(out / "pairs.csv", index=False, float_format="%.5g")
    if not args.quick:
        horizon_table(runs).to_csv(out / "horizon.csv", index=False, float_format="%.5g")

    pd.set_option("display.width", 220)
    pd.set_option("display.max_columns", 30)
    show = ["total_kwh", "temp_rmse_c", "temp_rmse_cold_c", "cold_degree_hours", "warm_degree_hours",
            "hours_in_band", "heater_travel_pct"]
    print("\nAll days:")
    print(summary[summary["group"] == "all"][["controller", "days", *show]].round(2).to_string(index=False))
    key = pairs[(pairs["group"] == "all") & pairs["metric"].isin(["total_kwh", "temp_rmse_cold_c", "cold_degree_hours",
                                                                   "warm_degree_hours", "heater_travel_pct",
                                                                   "temp_mean_c", "ti_mean_shortfall_c",
                                                                   "ti_hours_outside_limits"])]
    print("\nPairs (NN-MPC minus PID, all days):")
    print(key[["pair", "metric", "days", "pid_total", "nn_mpc_total", "difference_pct", "mean_daily_diff",
               "ci95_low", "ci95_high", "days_nn_mpc_lower", "days_nn_mpc_higher"]].round(3).to_string(index=False))
    if not args.quick:
        print("\nHorizon:")
        print(pd.read_csv(out / "horizon.csv").round(3).to_string(index=False))
    print(f"\nSaved to {out}")


if __name__ == "__main__":
    main()
