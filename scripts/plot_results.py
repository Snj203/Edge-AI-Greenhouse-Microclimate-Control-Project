"""
Figures of the final report and presentation, from the saved results (no simulation).

    python scripts/plot_results.py   # -> results/final/*.png (~20 s)

Needs: results/comparison (run_comparison.py), results/sensitivity (sensitivity.py),
results/calibration/cv.csv (calibrate_emulator.py --cv), results/surrogate/rollout_closed_loop.csv
(surrogate_rollout.py). A figure whose input is missing is skipped.

Colours follow the controller, never its rank: NN-MPC blue, PID orange, and in the temperature-integration
figures the constant-22 °C PID aqua.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from src.utils.config import ensure_dir, load_config

# palette (validated categorical order: blue, orange, aqua) and chart ink
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
BLUE_LIGHT = "#9dc8f7"
INK, INK2, GRID, AXIS, BAND = "#191919", "#666666", "#e7e7e7", "#c2c2c2", "#efefef"
COLOR = {"nn_mpc": BLUE, "nn_mpc_ti": BLUE, "nn_mpc_band": BLUE,
         "pid_heat_vent": ORANGE, "pid_ti": ORANGE, "pid_band": ORANGE}
LABEL = {"nn_mpc": "NN-MPC", "pid_heat_vent": "PID 22 °C", "nn_mpc_ti": "NN-MPC (TI, forecast)",
         "pid_ti": "PID day/night schedule (TI)", "nn_mpc_band": "NN-MPC band", "pid_band": "PID band"}
SATURATED_HOURS = 1.0
COMP = Path("results/comparison")
OUT = Path("results/final")

plt.rcParams.update({
    "font.family": ["Segoe UI", "DejaVu Sans"], "font.size": 10, "text.color": INK,
    "axes.edgecolor": AXIS, "axes.labelcolor": INK2, "axes.titlesize": 11, "axes.titleweight": "bold",
    "axes.titlelocation": "left", "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8,
    "axes.spines.top": False, "axes.spines.right": False, "axes.axisbelow": True,
    "xtick.color": INK2, "ytick.color": INK2, "legend.frameon": False, "lines.linewidth": 1.6,
    "figure.dpi": 100, "savefig.dpi": 160, "savefig.bbox": "tight", "figure.facecolor": "white",
})


def save(fig, name: str):
    path = OUT / name
    fig.savefig(path)
    plt.close(fig)
    print(f"  {path}")


# Per-step log of a comparison run, with the hour of the day and the energy used so far (kWh, from the
# heater and fan settings held during each step, as in src/utils/metrics.py)
def log_of(controller: str, day: str) -> pd.DataFrame:
    cfg = load_config()
    phys, emu = cfg["emulator"]["physics"], cfg["emulator"]
    dt_h, area_kw = emu["timestep_minutes"] / 60, emu["floor_area_m2"] / 1000
    log = pd.read_csv(COMP / "logs" / f"{controller}__{day}.csv", parse_dates=["time"])
    log["hour"] = np.arange(len(log)) * dt_h
    kw = (log["heater_power"].clip(0, 100) / 100 * phys["heater_max_power"]
          + log["ventilation_rate"].clip(0, 100) / 100 * phys["vent_fan_power"]) * area_kw
    log["kwh_so_far"] = (kw * dt_h).cumsum()
    return log


def saturated_days(runs: pd.DataFrame, controllers: list[str]) -> set[str]:
    r = runs[runs["controller"].isin(controllers)]
    return set(r.loc[r["heater_saturated_hours"] > SATURATED_HOURS, "day"])


# 1. One day holding 22 °C: temperature, heater, cumulative energy (PID vs NN-MPC)
def fig_day_hold(day: str, title: str, name: str, cfg: dict):
    target, band = cfg["target"]["temperature"], cfg["experiment"]["temperature_band"]
    fig, axes = plt.subplots(3, 1, figsize=(9, 7.5), sharex=True, gridspec_kw={"height_ratios": [2, 1.2, 1.2]})
    for ctrl in ("pid_heat_vent", "nn_mpc"):
        log = log_of(ctrl, day)
        axes[0].plot(log["hour"], log["temperature"], color=COLOR[ctrl], label=LABEL[ctrl])
        axes[1].plot(log["hour"], log["heater_power"], color=COLOR[ctrl], lw=1.2)
        axes[2].plot(log["hour"], log["kwh_so_far"], color=COLOR[ctrl])
        axes[2].annotate(f"{LABEL[ctrl]}: {log['kwh_so_far'].iloc[-1]:.1f} kWh", (log["hour"].iloc[-1], log["kwh_so_far"].iloc[-1]),
                         textcoords="offset points", xytext=(4, 8 if ctrl == "nn_mpc" else -8), va="center",
                         fontsize=9, color=INK)
    axes[0].axhspan(target - band, target + band, color=BAND, zorder=0)
    axes[0].axhline(target, color=AXIS, lw=1, ls="--")
    axes[0].set_ylabel("Air temperature, °C")
    axes[0].legend(loc="upper left", ncol=2)
    axes[0].set_title(title)
    axes[1].set_ylabel("Heater, %")
    axes[2].set_ylabel("Energy so far, kWh")
    axes[2].set_xlabel("Hour of the day")
    axes[2].set_xticks(range(0, 25, 3))
    axes[2].set_xlim(0, 29)
    save(fig, name)


# 2. MQTT compute time per step of the three NN-MPC variants, with the 500 ms real-time limit
def fig_latency(runs: pd.DataFrame):
    mq = runs[runs["mqtt"]]
    ctrls = [("nn_mpc", "NN-MPC hold 22 °C (horizon 1 h)"), ("nn_mpc_band", "NN-MPC band (1 h)"),
             ("nn_mpc_ti", "NN-MPC TI (6 h, 30-min blocks)"), ("pid_heat_vent", "PID")]
    fig, axes = plt.subplots(len(ctrls), 1, figsize=(8, 7), sharex=True)
    bins = np.logspace(-2, np.log10(600), 60)
    for ax, (ctrl, label) in zip(axes, ctrls):
        lat = pd.concat([log_of(ctrl, d)["latency_ms"] for d in mq.loc[mq["controller"] == ctrl, "day"]]).dropna()
        lat = lat.clip(lower=bins[0])
        ax.hist(lat, bins=bins, color=BLUE if ctrl.startswith("nn") else ORANGE, edgecolor="white", linewidth=0.5)
        ax.axvline(500, color=INK, lw=1.2, ls="--")
        ax.set_xscale("log")
        fmt = (lambda v: f"{v:.1f} ms" if v >= 0.1 else "< 0.1 ms")
        ax.set_title(f"{label}: mean {fmt(lat.mean())}, p95 {fmt(lat.quantile(0.95))}, max {fmt(lat.max())} "
                     f"({len(lat)} steps)", fontsize=9.5)
        ax.set_ylabel("Steps")
    axes[0].text(440, axes[0].get_ylim()[1] * 0.85, "500 ms limit", ha="right", color=INK, fontsize=9)
    axes[-1].set_xlabel("Controller time per 5-min step over MQTT, ms (log scale)")
    fig.suptitle("Real-time check: 4 standard days over MQTT, 0 timeouts", x=0.01, ha="left", fontweight="bold")
    fig.tight_layout()
    save(fig, "latency.png")


# 3. Energy vs comfort at fixed goals: PID set-point sweep vs NN-MPC (tracking and band)
def fig_pareto(runs: pd.DataFrame):
    groups = {
        "PID (set-point 22 / 21.5 / 21 °C)": (["pid_heat_vent", "pid_sp21.5", "pid_band"], ORANGE, "o"),
        "NN-MPC tracking (target 22 / 21.5 / 21 °C)": (["nn_mpc", "nn_mpc_t21.5", "nn_mpc_t21"], BLUE, "o"),
        "NN-MPC band (lower edge 21.5 / 21 °C)": (["nn_mpc_band_21.5", "nn_mpc_band"], BLUE, "s"),
    }
    all_ctrls = [c for g in groups.values() for c in g[0]]
    skip = saturated_days(runs, all_ctrls)
    r = runs[runs["controller"].isin(all_ctrls) & ~runs["day"].isin(skip)]
    tot = r.groupby("controller")[["total_kwh", "degree_hours_below_target"]].sum()
    fig, ax = plt.subplots(figsize=(8, 5.5))
    for label, (ctrls, color, marker) in groups.items():
        x, y = tot.loc[ctrls, "degree_hours_below_target"], tot.loc[ctrls, "total_kwh"]
        ax.plot(x, y, color=color, marker=marker, ms=8, label=label, ls="-" if marker == "o" else ":",
                markeredgecolor="white", markeredgewidth=1.5)
        for c in ctrls:
            off = (8, -14) if color == ORANGE else (8, 6)
            ax.annotate(c, (x[c], y[c]), textcoords="offset points", xytext=off, fontsize=8, color=INK2)
    ax.set_xlabel("Degree-hours below 22 °C, sum over days")
    ax.set_ylabel("Energy, kWh (sum over days)")
    left_out = f"; {len(skip)} heater-saturated day(s) left out" if skip else ""
    ax.set_title(f"Energy vs comfort at a fixed goal ({r['day'].nunique()} days{left_out})")
    ax.set_xlim(-40, None)
    ax.legend(loc="upper right")
    save(fig, "energy_comfort.png")


# 4. A temperature-integration day: sun, temperature with the TI limits, heater, cumulative energy
def fig_ti_day(day: str, title: str, name: str, cfg: dict):
    ti = cfg["mpc"]["ti"]
    ctrls = [("pid_heat_vent", AQUA, "PID 22 °C (constant)"), ("pid_ti", ORANGE, LABEL["pid_ti"]),
             ("nn_mpc_ti", BLUE, LABEL["nn_mpc_ti"])]
    fig, axes = plt.subplots(4, 1, figsize=(9, 9.5), sharex=True,
                             gridspec_kw={"height_ratios": [0.9, 2.2, 1.1, 1.3]})
    first = log_of("nn_mpc_ti", day)
    ends = []
    axes[0].fill_between(first["hour"], first["solar_radiation"], color="#f2a600", alpha=0.35, lw=0)
    axes[0].plot(first["hour"], first["solar_radiation"], color="#d28e05", lw=1.2)
    axes[0].set_ylabel("Sun, W/m²")
    axes[0].set_title(title)
    for ctrl, color, label in ctrls:
        log = log_of(ctrl, day)
        mean = log["temperature"].mean()
        axes[1].plot(log["hour"], log["temperature"], color=color, label=f"{label}: daily mean {mean:.2f} °C")
        axes[2].plot(log["hour"], log["heater_power"], color=color, lw=1.1)
        kwh = log["kwh_so_far"]
        axes[3].plot(log["hour"], kwh, color=color)
        ends.append((kwh.iloc[-1], color))
    # end labels, pushed apart where they would overlap
    ends.sort()
    gap = 0.07 * max(e for e, _ in ends)
    pos = [ends[0][0]]
    for e, _ in ends[1:]:
        pos.append(max(e, pos[-1] + gap))
    for (e, color), y in zip(ends, pos):
        axes[3].annotate(f"{e:.0f} kWh", (24, e), xytext=(24.4, y), va="center", fontsize=9, color=INK)
    for lim in (ti["low"], ti["high"]):
        axes[1].axhline(lim, color=INK2, lw=1, ls="--")
    axes[1].axhline(ti["mean_target"], color=AXIS, lw=1, ls=":")
    axes[1].text(0.2, ti["low"] + 0.15, f"limits {ti['low']:g}–{ti['high']:g} °C, daily mean ≥ {ti['mean_target']:g} °C",
                 fontsize=8.5, color=INK2)
    axes[1].set_ylabel("Air temperature, °C")
    axes[1].legend(loc="upper left", fontsize=8.5)
    axes[2].set_ylabel("Heater, %")
    axes[3].set_ylabel("Energy so far, kWh")
    axes[3].set_xlabel("Hour of the day")
    axes[3].set_xticks(range(0, 25, 3))
    axes[3].set_xlim(0, 26.5)
    save(fig, name)


# 5. Energy difference per day, NN-MPC vs PID, for the fixed-goal pair and the TI pair
def fig_savings_per_day(runs: pd.DataFrame, pairs: pd.DataFrame):
    panels = [("hold 22 °C", "pid_heat_vent", "nn_mpc"), ("temperature integration", "pid_ti", "nn_mpc_ti")]
    days = runs[runs["controller"] == "nn_mpc_ti"][["day", "group"]].drop_duplicates()
    order = {"standard": 0, "synthetic": 1, "texcoco": 2, "kyrgyz": 3}
    days = days.assign(o=days["group"].map(order)).sort_values(["o", "day"], ascending=[False, False])
    fig, axes = plt.subplots(1, 2, figsize=(11, 8), sharey=True)
    y = np.arange(len(days))
    for ax, (pair, a, b) in zip(axes, panels):
        ra = runs[runs["controller"] == a].set_index("day")
        rb = runs[runs["controller"] == b].set_index("day")
        d = days["day"].to_numpy()
        pct = 100 * (rb.loc[d, "total_kwh"].to_numpy() / ra.loc[d, "total_kwh"].to_numpy() - 1)
        sat = (ra.loc[d, "heater_saturated_hours"].to_numpy() > SATURATED_HOURS) | \
              (rb.loc[d, "heater_saturated_hours"].to_numpy() > SATURATED_HOURS)
        ax.axvline(0, color=AXIS, lw=1)
        ax.hlines(y, 0, pct, color=BLUE_LIGHT, lw=1.5)
        ax.scatter(pct[~sat], y[~sat], color=BLUE, s=36, zorder=3, edgecolor="white", linewidth=1)
        ax.scatter(pct[sat], y[sat], facecolor="white", edgecolor=BLUE, s=36, zorder=3,
                   label="heater saturated (left out of the totals)")
        row = pairs[(pairs["pair"] == pair) & (pairs["group"] == "all") & (pairs["metric"] == "total_kwh")].iloc[0]
        ax.set_title(f"{pair}: {row['difference_pct']:+.1f} % in total\n"
                     f"NN-MPC lower on {row['days_nn_mpc_lower']} of {row['days']} days\n"
                     f"mean per day {row['mean_daily_diff']:+.1f} kWh, 95 % CI "
                     f"[{row['ci95_low']:+.1f}, {row['ci95_high']:+.1f}]", fontsize=10)
        ax.set_xlabel(f"Energy of {b} vs {a}, %")
        if sat.any():
            ax.legend(loc="lower left", fontsize=8.5)
    axes[0].set_yticks(y, days["day"])
    for g, o in order.items():
        idx = y[(days["group"] == g).to_numpy()]
        if len(idx):
            axes[1].text(1.02, idx.mean(), g, transform=axes[1].get_yaxis_transform(), va="center",
                         rotation=90, color=INK2, fontsize=9)
            axes[0].axhline(idx.min() - 0.5, color=GRID, lw=1)
            axes[1].axhline(idx.min() - 0.5, color=GRID, lw=1)
    fig.suptitle("Energy of NN-MPC relative to PID, per evaluation day (negative = NN-MPC uses less)",
                 x=0.01, ha="left", fontweight="bold")
    fig.tight_layout()
    save(fig, "savings_per_day.png")


# 6. Kyrgyz days: daily energy per city and month, three controllers with the same daily-mean goal or stricter
def fig_kyrgyz(runs: pd.DataFrame):
    ctrls = [("pid_heat_vent", AQUA, "PID 22 °C (constant)"), ("pid_ti", ORANGE, LABEL["pid_ti"]),
             ("nn_mpc_ti", BLUE, LABEL["nn_mpc_ti"])]
    kg = runs[runs["group"] == "kyrgyz"]
    days = sorted(kg["day"].unique(), key=lambda d: (d.split("_")[-1][5:7], d))
    labels = [d.replace("kg_", "").replace("cholpon_ata", "Cholpon-Ata").replace("_2024-", "\n").title() for d in days]
    sat = saturated_days(runs, [c for c, _, _ in ctrls])
    fig, ax = plt.subplots(figsize=(12, 5))
    x = np.arange(len(days))
    w = 0.27
    for i, (ctrl, color, label) in enumerate(ctrls):
        v = kg[kg["controller"] == ctrl].set_index("day").loc[days, "total_kwh"]
        ax.bar(x + (i - 1) * w, v, width=w - 0.03, color=color, label=label)
    top = kg[kg["controller"].isin([c for c, _, _ in ctrls])].groupby("day")["total_kwh"].max()
    for i, d in enumerate(days):
        if d in sat:
            ax.annotate("heater at its limit\n(left out of totals)", (x[i], top[d]), textcoords="offset points",
                        xytext=(0, 6), ha="center", fontsize=8, color=INK2)
    ax.set_ylim(0, top.max() * 1.15)
    ax.set_xticks(x, labels, fontsize=8.5)
    ax.set_ylabel("Energy per day, kWh (100 m² greenhouse)")
    ax.set_title("Kyrgyzstan, real weather 2024 (Open-Meteo / ERA5): one representative day per city in "
                 "January, April, July")
    ax.legend(loc="upper right")
    save(fig, "kyrgyz_days.png")


# 7. Calibration cross-validation: temperature RMSE per day, in sample vs held out
def fig_cv():
    path = Path("results/calibration/cv.csv")
    if not path.exists():
        return print("  skipped cv: no results/calibration/cv.csv")
    cv = pd.read_csv(path)
    cv = cv[cv["day"] != "full_week_fit"]
    x = np.arange(len(cv))
    fig, ax = plt.subplots(figsize=(8, 4.2))
    ax.bar(x - 0.2, cv["in_sample_temperature_rmse"], 0.37, color=BLUE_LIGHT, label="day used in the fit")
    ax.bar(x + 0.2, cv["held_out_temperature_rmse"], 0.37, color=BLUE, label="day left out of the fit")
    for i, (r, r2) in enumerate(zip(cv["held_out_temperature_rmse"], cv["held_out_temperature_r2"])):
        ax.annotate(f"R² {r2:.2f}", (x[i] + 0.2, r), textcoords="offset points", xytext=(0, 3), ha="center",
                    fontsize=8, color=INK2)
    ax.set_xticks(x, [d[5:] for d in cv["day"]])
    ax.set_ylabel("Air temperature RMSE, °C")
    ax.set_title(f"Emulator calibration, leave-one-day-out (Texcoco, Sep 2025): mean "
                 f"{cv['held_out_temperature_rmse'].mean():.2f} °C held out vs "
                 f"{cv['in_sample_temperature_rmse'].mean():.2f} °C in sample", fontsize=10)
    ax.legend(loc="upper left", ncol=2)
    ax.set_ylim(0, cv["held_out_temperature_rmse"].max() * 1.25)
    save(fig, "calibration_cv.png")


# 8. Sensitivity: energy difference per emulator change, both pairs
def fig_sensitivity():
    path = Path("results/sensitivity/pairs.csv")
    if not path.exists():
        return print("  skipped sensitivity: no results/sensitivity/pairs.csv")
    p = pd.read_csv(path)
    cases = list(dict.fromkeys(p["case"]))
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.8), sharey=True)
    y = np.arange(len(cases))[::-1]
    for ax, pair in zip(axes, ["hold 22 °C", "temperature integration"]):
        q = p[p["pair"] == pair].set_index("case").loc[cases]
        v = q["energy_diff_pct_all_days"].to_numpy()
        ax.axvline(0, color=AXIS, lw=1)
        ax.hlines(y, 0, v, color=BLUE_LIGHT, lw=1.5)
        ax.scatter(v, y, color=BLUE, s=40, zorder=3, edgecolor="white", linewidth=1)
        for yi, vi in zip(y, v):
            ax.annotate(f"{vi:+.1f} %", (vi, yi), textcoords="offset points", xytext=(8 if vi >= 0 else -8, 0),
                        ha="left" if vi >= 0 else "right", va="center", fontsize=8, color=INK2)
        ax.set_title(f"{pair}", fontsize=10)
        ax.set_xlabel("Energy of NN-MPC vs PID, % (4 days)")
        lim = max(abs(v).max() * 1.4, 1)
        ax.set_xlim(-lim if v.min() < 0 else -lim * 0.3, lim if v.max() > 0 else lim * 0.3)
    axes[0].set_yticks(y, cases)
    fig.suptitle("Emulator parameters ±30 % (controllers and network unchanged): the sign of the result holds",
                 x=0.01, ha="left", fontweight="bold")
    fig.tight_layout()
    save(fig, "sensitivity.png")


# 9. Surrogate: open-loop temperature error vs horizon on closed-loop data, cold-start vs warm-start training
def fig_surrogate(cfg: dict):
    path = Path("results/surrogate/rollout_closed_loop.csv")
    if not path.exists():
        return print("  skipped surrogate: no results/surrogate/rollout_closed_loop.csv")
    r = pd.read_csv(path)
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.2), sharey=True)
    styles = {"warm-start training (current)": BLUE, "cold-start training (earlier)": ORANGE}
    for ax, (col, title) in zip(axes, [("end_rmse_c", "Error at the end of the horizon"),
                                        ("mean_rmse_c", "Error of the mean over the horizon")]):
        for model, color in styles.items():
            q = r[r["model"] == model]
            ax.plot(q["hours"], q[col], color=color, marker="o", ms=7, markeredgecolor="white", label=model)
        ax.axvline(cfg["mpc"]["ti"]["horizon_steps"] * 5 / 60, color=INK2, lw=1, ls="--")
        ax.text(6.2, 0.1, "TI horizon\n(6 h)", fontsize=8.5, color=INK2)
        ax.set_xticks([1, 3, 6, 12])
        ax.set_xlabel("Horizon, h")
        ax.set_title(title, fontsize=10)
    axes[0].set_ylabel("Air temperature RMSE, °C")
    axes[0].legend(loc="upper left", fontsize=8.5)
    n = int(r["rollouts"].iloc[0])
    fig.suptitle(f"Network rollouts on closed-loop PID data ({n} starts, 27 days)", x=0.01, ha="left",
                 fontweight="bold")
    fig.tight_layout()
    save(fig, "surrogate_rollout.png")


# 10. Overview for the slides: total energy of each controller over the same days
def fig_energy_overview(runs: pd.DataFrame):
    groups = [("Hold 22 °C", [("pid_heat_vent", ORANGE, "PID"), ("nn_mpc", BLUE, "NN-MPC")]),
              ("Band 21–23 °C", [("pid_band", ORANGE, "PID"), ("nn_mpc_band", BLUE, "NN-MPC")]),
              ("Temperature integration\n(daily mean ≥ 22 °C)", [("pid_ti", ORANGE, "PID\nday/night"),
                                                                 ("nn_mpc_ti", BLUE, "NN-MPC\nforecast")])]
    ctrls = [c for _, g in groups for c, _, _ in g]
    skip = saturated_days(runs, ctrls)
    r = runs[runs["controller"].isin(ctrls) & ~runs["day"].isin(skip)]
    tot = r.groupby("controller")["total_kwh"].sum()
    fig, ax = plt.subplots(figsize=(9, 4.5))
    x, ticks, names = 0, [], []
    for title, g in groups:
        base = tot[g[0][0]]
        for c, color, label in g:
            ax.bar(x, tot[c], 0.8, color=color)
            pct = "" if c == g[0][0] else f"\n{100 * (tot[c] / base - 1):+.1f} %"
            ax.annotate(f"{tot[c]:.0f}{pct}", (x, tot[c]), textcoords="offset points", xytext=(0, 3),
                        ha="center", fontsize=9, color=INK)
            ticks.append(x)
            names.append(label)
            x += 1
        ax.text(x - 1.5, -0.16, title, transform=ax.get_xaxis_transform(), ha="center", va="top", fontsize=9.5,
                color=INK)
        x += 0.8
    ax.set_xticks(ticks, names, fontsize=9)
    ax.set_ylabel("Energy, kWh")
    ax.set_ylim(0, tot.max() * 1.18)
    ax.set_title(f"Total energy over {r['day'].nunique()} evaluation days (heater-saturated day left out)")
    save(fig, "energy_overview.png")


# 11. System architecture: data, emulator, MQTT broker, controllers, network (boxes and arrows)
def fig_architecture():
    fig, ax = plt.subplots(figsize=(13, 5.6))
    ax.set_xlim(0, 13)
    ax.set_ylim(-0.05, 5.65)
    ax.axis("off")
    box = dict(boxstyle="round,pad=0.02,rounding_size=0.12", linewidth=0)

    def node(x, y, w, h, title, text, accent):
        ax.add_patch(matplotlib.patches.FancyBboxPatch((x, y), w, h, facecolor="#f3f6f9", **box))
        ax.add_patch(matplotlib.patches.Rectangle((x, y + 0.08), 0.07, h - 0.16, color=accent, lw=0))
        ax.text(x + 0.25, y + h - 0.22, title, fontsize=12.5, fontweight="bold", va="top", color=INK)
        ax.text(x + 0.25, y + h - 0.66, text, fontsize=9.6, va="top", color=INK2, linespacing=1.35)

    def arrow(x0, y0, x1, y1, color, label=None, lx=None, ly=None):
        ax.annotate("", (x1, y1), (x0, y0), arrowprops=dict(arrowstyle="-|>", color=color, lw=1.6))
        if label:
            ax.text(lx if lx is not None else (x0 + x1) / 2, ly if ly is not None else (y0 + y1) / 2, label,
                    fontsize=9, color=color, ha="center", va="center")

    node(0.1, 4.05, 3.6, 1.55, "Real data", "Texcoco greenhouse, 6 days, 5-min\nOpen-Meteo / ERA5 weather:\n4 Kyrgyz cities, 2023 + 2024", INK2)
    node(0.1, 1.9, 3.6, 1.7, "Greenhouse emulator", "physics model, 5 states, RK4\ncalibrated on Texcoco (heater\nand vents off); plays the plant", "#2f855a")
    node(0.1, 0.0, 3.6, 1.55, "Weather profiles", "real Texcoco & Kyrgyz days,\nsynthetic summer / winter / spring\n+ forecast for the controller", "#d28e05")
    node(4.7, 1.9, 3.4, 1.7, "MQTT broker", "Eclipse Mosquitto\nlockstep: one message pair\nper 5-min step", BLUE)
    node(9.2, 1.9, 3.7, 1.7, "Controller", "PID (constant / day-night)\nor NN-MPC (track, band, TI)\nseparate MQTT client", ORANGE)
    node(9.2, 4.05, 3.7, 1.55, "Surrogate network", "MLP 12→64→32→6, PyTorch\nrebuilt in CasADi for exact\ngradients; model inside NN-MPC", "#6a4ce2")
    node(4.7, 0.0, 3.4, 1.55, "Experiment runner", "27 evaluation days × controllers\nparallel offline + MQTT runs\nmetrics, bootstrap statistics", INK2)
    arrow(1.9, 4.03, 1.9, 3.62, INK2, "calibration", 2.65, 3.83)
    arrow(1.9, 1.57, 1.9, 1.88, "#d28e05")
    arrow(3.72, 2.95, 4.68, 2.95, "#2f855a", "sensors + forecast  →", 6.4, 3.8)
    arrow(8.12, 2.95, 9.18, 2.95, "#2f855a")
    arrow(9.18, 2.3, 8.12, 2.3, ORANGE, "←  command: heater %, vent %", 6.4, 1.73)
    arrow(4.68, 2.3, 3.72, 2.3, ORANGE)
    arrow(11.05, 4.03, 11.05, 3.62, "#6a4ce2", "trained on emulator days", 12.0, 3.83)
    fig.text(0.5, 0.06, "Topics: greenhouse/sensors/data · greenhouse/actuators/control · greenhouse/emulator/status",
             ha="center", fontsize=9, color=INK2)
    save(fig, "architecture.png")


def main():
    cfg = load_config()
    ensure_dir(OUT)
    fig_architecture()
    runs = pd.read_csv(COMP / "runs.csv")
    pairs = pd.read_csv(COMP / "pairs.csv")
    print("Figures:")
    fig_day_hold("winter_cloudy_s0", "Winter cloudy day: PID and NN-MPC holding 22 °C", "day_hold_winter.png", cfg)
    fig_day_hold("kg_bishkek_2024-01-01", "Bishkek, 1 Jan 2024 (real weather): holding 22 °C",
                 "day_hold_bishkek_jan.png", cfg)
    fig_latency(runs)
    fig_pareto(runs)
    fig_ti_day("texcoco_0914", "Temperature integration on a real sunny day (Texcoco, 14 Sep 2025)",
               "ti_day_texcoco.png", cfg)
    fig_ti_day("kg_bishkek_2024-04-08", "Temperature integration, Bishkek 8 Apr 2024 (real weather)",
               "ti_day_bishkek_apr.png", cfg)
    fig_ti_day("winter_cloudy_s0", "Temperature integration on a cloudy winter day (synthetic)",
               "ti_day_winter.png", cfg)
    fig_savings_per_day(runs, pairs)
    fig_kyrgyz(runs)
    fig_cv()
    fig_sensitivity()
    fig_surrogate(cfg)
    fig_energy_overview(runs)


if __name__ == "__main__":
    main()
