"""
Figures of the editorial presentation (reports/final/greenhouse_editorial.pptx), from saved results only.

    python scripts/plot_editorial.py   # -> results/final/editorial/*.png

Palette of the deck: PID terracotta, NN-MPC deep forest green, references and limits muted sage, ink charcoal,
background warm off-white (the figures sit on the slide without a frame). Needs results/comparison/logs and
results/winter_capacity (scripts/winter_capacity.py).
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
from src.utils.dataset import greenhouse_data

PAPER, FOREST, SAGE, TERRA, INK = "#F3F1E8", "#233B32", "#78917A", "#D77A45", "#343A38"
TERRA_LIGHT, SAND, GRID = "#E9B796", "#E2DCC8", "#DEDAD0"
OUT = Path("results/final/editorial")
COMP = Path("results/comparison/logs")
WINTER = Path("results/winter_capacity/logs")

plt.rcParams.update({
    "font.family": ["Segoe UI", "DejaVu Sans"], "font.size": 11, "text.color": INK,
    "axes.edgecolor": "#B9B5A9", "axes.labelcolor": INK, "axes.facecolor": PAPER, "figure.facecolor": PAPER,
    "axes.grid": True, "axes.grid.axis": "y", "grid.color": GRID, "grid.linewidth": 0.8,
    "axes.spines.top": False, "axes.spines.right": False, "axes.axisbelow": True,
    "xtick.color": INK, "ytick.color": INK, "legend.frameon": False, "lines.linewidth": 2.0,
    "savefig.dpi": 200, "savefig.facecolor": PAPER,
})


def save(fig, name: str):
    fig.savefig(OUT / name, bbox_inches="tight", pad_inches=0.05)
    plt.close(fig)
    print(f"  {OUT / name}")


def log_of(path: Path, cfg: dict, heater_w: float | None = None) -> pd.DataFrame:
    phys, emu = cfg["emulator"]["physics"], cfg["emulator"]
    dt_h = emu["timestep_minutes"] / 60
    log = pd.read_csv(path, parse_dates=["time"])
    log["hour"] = np.arange(len(log)) * dt_h
    p = heater_w or phys["heater_max_power"]
    log["heater_w_m2"] = log["heater_power"].clip(0, 100) / 100 * p
    kw = (log["heater_w_m2"] + log["ventilation_rate"].clip(0, 100) / 100 * phys["vent_fan_power"]) \
        * emu["floor_area_m2"] / 1000
    log["kwh_so_far"] = (kw * dt_h).cumsum()
    return log


def hours_axis(ax, end=24):
    ax.set_xticks(range(0, end + 1, 3))
    ax.set_xticklabels([f"{h:02d}:00" for h in range(0, end + 1, 3)])
    ax.set_xlim(0, end)


# Real measured week (Texcoco, no climate control): indoor vs outdoor, comfort band 20–24 °C
def fig_real_week():
    d = greenhouse_data()
    t = d["temp_aire_media"]
    below, above = (t < 20).mean() * 100, (t > 24).mean() * 100
    print(f"  real week: below 20 °C {below:.1f} %, above 24 °C {above:.1f} % of {len(d)} samples")
    fig, ax = plt.subplots(figsize=(7.6, 4.3))
    ax.axhspan(20, 24, color=SAND, lw=0, zorder=0, label="20–24 °C")
    ax.plot(d["time"], d["outside_openmeteo_temperature_2m"], color=SAGE, lw=1.4, label="outdoor (Open-Meteo)")
    ax.plot(d["time"], t, color=INK, lw=1.6, label="indoor air (measured)")
    ax.set_ylabel("Temperature, °C")
    ax.xaxis.set_major_formatter(matplotlib.dates.DateFormatter("%d %b"))
    ax.legend(loc="upper left", ncol=3, fontsize=10, bbox_to_anchor=(0, 1.1))
    save(fig, "real_week.png")


# Holding 22 °C on a real Kyrgyz winter day: temperature and heater of PID and NN-MPC
def fig_hold_day(cfg: dict, day="kg_bishkek_2024-01-01"):
    fig, axes = plt.subplots(2, 1, figsize=(11.8, 4.6), sharex=True, gridspec_kw={"height_ratios": [1.6, 1]})
    for ctrl, color, label, lw in (("nn_mpc", FOREST, "NN-MPC", 2.6), ("pid_heat_vent", TERRA, "PID", 1.5)):
        log = log_of(COMP / f"{ctrl}__{day}.csv", cfg)
        axes[0].plot(log["hour"], log["temperature"], color=color, lw=lw,
                     label=f"{label}   {log['kwh_so_far'].iloc[-1]:.2f} kWh")
        axes[1].plot(log["hour"], log["heater_w_m2"], color=color, lw=lw * 0.8)
    axes[0].axhline(22, color=SAGE, lw=1, ls="--")
    axes[0].set_ylim(21.0, 23.0)
    axes[0].set_ylabel("Air, °C")
    axes[0].legend(loc="upper right", ncol=2, fontsize=10.5)
    axes[1].set_ylim(0, 520)
    axes[1].set_ylabel("Heater, W/m²")
    hours_axis(axes[1])
    save(fig, "hold_day.png")


# Temperature integration on a real April day in Bishkek: sun, temperature with limits, energy so far
def fig_ti_day(cfg: dict, day="kg_bishkek_2024-04-08"):
    ti = cfg["mpc"]["ti"]
    fig, axes = plt.subplots(3, 1, figsize=(11.8, 5.4), sharex=True, gridspec_kw={"height_ratios": [0.7, 2.0, 1.1]})
    sun = log_of(COMP / f"nn_mpc_ti__{day}.csv", cfg)
    axes[0].fill_between(sun["hour"], sun["solar_radiation"], color=SAND, lw=0)
    axes[0].plot(sun["hour"], sun["solar_radiation"], color=SAGE, lw=1.2)
    axes[0].set_ylabel("Sun, W/m²")
    axes[0].set_ylim(0, None)
    ends = []
    for ctrl, color, label, lw in (("pid_heat_vent", TERRA_LIGHT, "PID 22 °C", 1.5),
                                   ("pid_ti", TERRA, "PID day/night schedule", 1.8),
                                   ("nn_mpc_ti", FOREST, "NN-MPC with forecast", 2.6)):
        log = log_of(COMP / f"{ctrl}__{day}.csv", cfg)
        axes[1].plot(log["hour"], log["temperature"], color=color, lw=lw,
                     label=f"{label} (mean {log['temperature'].mean():.1f} °C)")
        axes[2].plot(log["hour"], log["kwh_so_far"], color=color, lw=lw)
        ends.append((log["kwh_so_far"].iloc[-1], color))
    for lim in (ti["low"], ti["high"]):
        axes[1].axhline(lim, color=SAGE, lw=1, ls="--")
    axes[1].text(12.5, ti["low"] + 0.3, f"limits {ti['low']:g}–{ti['high']:g} °C · daily mean ≥ {ti['mean_target']:g} °C",
                 ha="center", fontsize=9.5, color=SAGE)
    axes[1].set_ylabel("Air, °C")
    axes[1].legend(loc="upper left", fontsize=10, ncol=3, bbox_to_anchor=(0, 1.13))
    ends.sort()
    pos = [ends[0][0]]
    for e, _ in ends[1:]:
        pos.append(max(e, pos[-1] + 0.17 * ends[-1][0]))
    for (e, color), y in zip(ends, pos):
        axes[2].annotate(f"{e:.0f} kWh", (24, e), xytext=(24.25, y), va="center", fontsize=10, color=INK,
                         annotation_clip=False)
    axes[2].set_ylabel("kWh so far")
    hours_axis(axes[2])
    save(fig, "ti_day.png")


# The winter limit: power needed to hold 22 °C vs the heater, and what a 300 W/m² heater achieves
def fig_winter_gap(cfg: dict, day="kg_naryn_2024-01-09"):
    need = log_of(WINTER / f"pid_heat_vent_500W__{day}.csv", cfg, 500.0)
    over = need["heater_w_m2"] > 300
    gap_kwh = ((need["heater_w_m2"] - 300).clip(lower=0) * cfg["emulator"]["floor_area_m2"] / 1000 * 5 / 60).sum()
    print(f"  winter: 500 W run above 300 W/m² for {over.sum() * 5 / 60:.1f} h, {gap_kwh:.0f} kWh above 300 W/m²")
    fig, axes = plt.subplots(2, 1, figsize=(7.9, 5.6), sharex=True, gridspec_kw={"height_ratios": [1.15, 1]})
    ax = axes[0]
    ax.fill_between(need["hour"], 300, need["heater_w_m2"], where=over, color=TERRA, alpha=0.28, lw=0,
                    interpolate=True)
    ax.plot(need["hour"], need["heater_w_m2"], color=INK, lw=1.6)
    ax.axhline(500, color=FOREST, lw=1.4)
    ax.axhline(300, color=TERRA, lw=1.4, ls="--")
    ax.text(0.2, 510, "final heater 500 W/m²", fontsize=9.5, color=FOREST, va="bottom")
    ax.text(23.8, 290, "midterm heater 300 W/m²", fontsize=9.5, color=TERRA, va="top", ha="right")
    ax.set_ylim(0, 600)
    ax.set_ylabel("Heat needed, W/m²")
    ax = axes[1]
    ax.axhline(22, color=SAGE, lw=1.2, ls="--")
    ax.text(23.8, 22.25, "target 22 °C", fontsize=9.5, color=SAGE, ha="right")
    for ctrl, color, label, lw in (("nn_mpc", FOREST, "NN-MPC", 3.4), ("pid_heat_vent", TERRA, "PID", 1.5)):
        log = log_of(WINTER / f"{ctrl}_300W__{day}.csv", cfg, 300.0)
        ax.plot(log["hour"], log["temperature"], color=color, lw=lw, label=f"{label}, 300 W/m² heater")
    ax.set_ylim(10, 24)
    ax.set_ylabel("Air, °C")
    ax.legend(loc="lower left", fontsize=9.5, ncol=2)
    hours_axis(ax)
    save(fig, "winter_gap.png")


def main():
    cfg = load_config()
    ensure_dir(OUT)
    fig_real_week()
    fig_hold_day(cfg)
    fig_ti_day(cfg)
    fig_winter_gap(cfg)


if __name__ == "__main__":
    main()
