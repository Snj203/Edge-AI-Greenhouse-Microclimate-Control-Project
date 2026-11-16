"""
Weather profiles — the outdoor conditions that drive the emulator.

    dataset              a real day of the Texcoco week (OpenMeteo, interpolated)
    summer_clear         synthetic: hot, dry, sunny
    winter_cloudy        synthetic: cold, humid, overcast
    spring_variable      synthetic: mild with passing clouds
    kg:<city>:<date>     a real day in Kyrgyzstan (OpenMeteo archive, CSV from scripts/fetch_weather.py)

Each profile is a table with one row per emulator step: time, outdoor_temp (°C), outdoor_rh (%),
solar_radiation (W/m²), wind_speed (km/h). `df.attrs` holds the profile name, an optional
ground temperature and, for the dataset profile, the measured indoor state at the start.
"""

import math

import numpy as np
import pandas as pd

from src.utils.config import load_config, resolve_path
from src.utils.dataset import greenhouse_data, interpolate_hourly, smooth_outdoor, to_seconds

WEATHER_COLUMNS = ["outdoor_temp", "outdoor_rh", "solar_radiation", "wind_speed"]
SYNTHETIC_PROFILES = ["summer_clear", "winter_cloudy", "spring_variable"]
ALL_PROFILES = ["dataset", *SYNTHETIC_PROFILES]
KG_PREFIX = "kg:"


# Weather table of a profile, one row per emulator step
def build_weather(cfg: dict | None = None, profile: str | None = None, hours: float | None = None,
                  seed: int = 0) -> pd.DataFrame:
    cfg = cfg or load_config()
    profile = profile or cfg["emulator"]["weather_profile"]
    hours = hours or cfg["emulator"]["simulation_hours"]
    dt = cfg["emulator"]["timestep_minutes"]
    if profile.startswith(KG_PREFIX):
        return _kyrgyz_weather(cfg, profile, hours, dt)
    if profile not in cfg["weather_profiles"]:
        raise KeyError(f"Unknown weather profile '{profile}'. Options: {list(cfg['weather_profiles'])}")
    settings = cfg["weather_profiles"][profile]
    if profile == "dataset":
        return _dataset_weather(cfg, settings, hours, dt)
    return _synthetic_weather(profile, settings, hours, dt, seed)


# A real day from the dataset, plus the measured indoor state at its start
def _dataset_weather(cfg, settings, hours, dt) -> pd.DataFrame:
    data = greenhouse_data(cfg)
    outdoor = smooth_outdoor(data)
    start = pd.Timestamp(settings["day"])
    times = pd.date_range(start, start + pd.Timedelta(hours=hours), freq=f"{dt}min", inclusive="left")
    if times[0] < data["time"].iloc[0] or times[-1] > data["time"].iloc[-1]:
        raise ValueError(f"The dataset covers {data['time'].iloc[0]} → {data['time'].iloc[-1]}; "
                         f"cannot replay {hours} h from {start}")

    df = pd.DataFrame({"time": times})
    for col in WEATHER_COLUMNS:
        df[col] = np.interp(to_seconds(times), to_seconds(outdoor["time"]), outdoor[col])

    first = data.iloc[(data["time"] - start).abs().argmin()]
    df.attrs = {
        "profile": "dataset",
        "ground_temp": None,
        "initial_state": {
            "temperature": float(first["temp_aire_media"]),
            "humidity": float(first["hum_aire_media"]),
            "soil_temperature": float(first["temp_suelo"]),
            "soil_moisture": float(first["hum_suelo"]),
        },
    }
    return df


# "kg:bishkek:2024-01-17" -> ("bishkek", Timestamp("2024-01-17"))
def parse_kg_profile(profile: str) -> tuple[str, pd.Timestamp]:
    try:
        _, city, day = profile.split(":")
        return city, pd.Timestamp(day)
    except ValueError as e:
        raise ValueError(f"Kyrgyz weather profile must look like 'kg:<city>:<yyyy-mm-dd>', got '{profile}'") from e


# Hourly CSV of one city and month, as written by scripts/fetch_weather.py
def kg_csv_path(cfg: dict, city: str, year: int, month: int):
    return resolve_path(cfg["kyrgyz_weather"]["dir"]) / f"{city}_{year:04d}-{month:02d}.csv"


def load_kg_month(cfg: dict, city: str, year: int, month: int) -> pd.DataFrame:
    path = kg_csv_path(cfg, city, year, month)
    if not path.exists():
        raise FileNotFoundError(f"{path} is missing; download it with: python scripts/fetch_weather.py")
    return pd.read_csv(path, parse_dates=["time"])


# Hourly weather of a city covering [start, end] (joins neighbouring months if a run crosses one)
def load_kg_hourly(cfg: dict, city: str, start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    if city not in cfg["kyrgyz_weather"]["cities"]:
        raise KeyError(f"Unknown city '{city}'. Options: {list(cfg['kyrgyz_weather']['cities'])}")
    months = pd.period_range(start.to_period("M"), end.to_period("M"), freq="M")
    parts = []
    for i, m in enumerate(months):
        path = kg_csv_path(cfg, city, m.year, m.month)
        if i > 0 and not path.exists():
            break  # only the last hour(s) of the run spill into a month we do not have: values are held
        parts.append(load_kg_month(cfg, city, m.year, m.month))
    hourly = pd.concat(parts, ignore_index=True).drop_duplicates("time").sort_values("time")
    return hourly.reset_index(drop=True)


# A real day in Kyrgyzstan; the deep ground temperature is the day's mean of the deep soil layer
def _kyrgyz_weather(cfg, profile, hours, dt) -> pd.DataFrame:
    city, start = parse_kg_profile(profile)
    times = pd.date_range(start, start + pd.Timedelta(hours=hours), freq=f"{dt}min", inclusive="left")
    hourly = load_kg_hourly(cfg, city, start, times[-1] + pd.Timedelta(hours=1))
    if hourly["time"].iloc[0] > start or hourly["time"].iloc[-1] < times[-1] - pd.Timedelta(hours=1):
        raise ValueError(f"The weather file of {city} does not cover {hours} h from {start}")

    df = interpolate_hourly(hourly["time"], hourly, times)
    in_run = (hourly["time"] >= start) & (hourly["time"] <= times[-1])
    ground = float(hourly.loc[in_run, cfg["kyrgyz_weather"]["deep_soil_column"]].mean())
    df.attrs = {"profile": profile, "ground_temp": ground, "initial_state": None}
    return df


# Slowly varying random noise (AR(1)) with standard deviation `sigma`
def _ar1(rng, n, phi, sigma):
    x = np.zeros(n)
    e = rng.normal(0, sigma * math.sqrt(1 - phi ** 2), n)
    x[0] = rng.normal(0, sigma)
    for i in range(1, n):
        x[i] = phi * x[i - 1] + e[i]
    return x


# Synthetic day: daily temperature cycle, sun arc, random clouds and wind
def _synthetic_weather(profile, s, hours, dt, seed) -> pd.DataFrame:
    rng = np.random.default_rng(seed + SYNTHETIC_PROFILES.index(profile) * 1000)
    start = pd.Timestamp(s["start_date"])
    times = pd.date_range(start, start + pd.Timedelta(hours=hours), freq=f"{dt}min", inclusive="left")
    n = len(times)
    h = ((times - start) / pd.Timedelta(hours=1)).to_numpy() % 24  # hour of the day

    cloud = np.clip(s["cloud_mean"] + _ar1(rng, n, 0.97, s["cloud_variability"]), 0, 1)

    # sun: half-sine between sunrise and sunset, dimmed by clouds
    sunrise = 12 - s["day_length_hours"] / 2
    phase = np.clip((h - sunrise) / s["day_length_hours"], 0, 1)
    clear_sky = s["solar_peak"] * np.sin(np.pi * phase) ** 1.2
    solar = clear_sky * (1 - 0.75 * cloud)

    # warmest at 15:00, cooler under clouds by day; humidity is lowest in the afternoon
    daily = np.cos(2 * np.pi * (h - 15) / 24)
    temp = (s["temp_mean"] + s["temp_amplitude"] * daily
            - 2.0 * (cloud - s["cloud_mean"]) * (clear_sky > 0) + _ar1(rng, n, 0.98, 0.5))
    rh = np.clip(s["rh_mean"] - s["rh_amplitude"] * daily + 10 * (cloud - s["cloud_mean"])
                 + _ar1(rng, n, 0.95, 2.0), 15, 100)
    wind = np.clip(s["wind_mean"] * (1 + 0.3 * np.cos(2 * np.pi * (h - 14) / 24))
                   + _ar1(rng, n, 0.9, 0.25 * s["wind_mean"]), 0, None)

    df = pd.DataFrame({"time": times, "outdoor_temp": temp, "outdoor_rh": rh,
                       "solar_radiation": solar, "wind_speed": wind})
    df.attrs = {"profile": profile, "ground_temp": s.get("ground_temp"), "initial_state": None}
    return df
