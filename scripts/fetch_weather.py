"""
Real historical weather of Kyrgyzstan from the Open-Meteo archive (ERA5 reanalysis, free, no key).

    python scripts/fetch_weather.py            -> data/weather/kg/<city>_<yyyy-mm>.csv (hourly, local time)
    python scripts/fetch_weather.py --force    download again even if the file exists

Cities, months and years come from `kyrgyz_weather` in configs/default.yaml: train_year is used for the
surrogate's training data, eval_year for the controller comparison. Only coordinates and dates are sent.

After the download the script prints, for every city and month of eval_year, a representative day (daily mean
temperature closest to the month's median) and whether the heater can hold the target on it (steady-state
estimate without the floor heat store, so on the cautious side). Those days go into
`kyrgyz_weather.eval_days` of the config.
"""

import argparse
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd

from src.emulator.greenhouse_emulator import RHO_CP, PhysicsParams
from src.emulator.weather import kg_csv_path, load_kg_month
from src.utils.config import ensure_dir, load_config

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"

# Open-Meteo variable -> our column name
VARIABLES = {
    "temperature_2m": "outdoor_temp",               # °C
    "relative_humidity_2m": "outdoor_rh",           # %
    "shortwave_radiation": "solar_radiation",       # W/m², mean of the preceding hour
    "wind_speed_10m": "wind_speed",                 # km/h (Open-Meteo default unit)
    "soil_temperature_28_to_100cm": "soil_temp_28_100cm",    # °C
    "soil_temperature_100_to_255cm": "soil_temp_100_255cm",  # °C
}


# Download one city and month; returns the hourly table
def download_month(city_cfg: dict, year: int, month: int, timezone: str) -> pd.DataFrame:
    start = pd.Timestamp(year=year, month=month, day=1)
    end = start + pd.offsets.MonthEnd(0)
    query = urllib.parse.urlencode({
        "latitude": city_cfg["lat"], "longitude": city_cfg["lon"],
        "start_date": start.strftime("%Y-%m-%d"), "end_date": end.strftime("%Y-%m-%d"),
        "hourly": ",".join(VARIABLES), "timezone": timezone,
    })
    for attempt in range(3):
        try:
            with urllib.request.urlopen(f"{ARCHIVE_URL}?{query}", timeout=60) as resp:
                return parse_response(json.load(resp))
        except OSError as e:
            if attempt == 2:
                raise
            print(f"    retry after error: {e}")
            time.sleep(5)


# Open-Meteo JSON -> table with our column names; short gaps are interpolated
def parse_response(payload: dict) -> pd.DataFrame:
    hourly = payload["hourly"]
    df = pd.DataFrame({"time": pd.to_datetime(hourly["time"])})
    for var, name in VARIABLES.items():
        df[name] = pd.to_numeric(pd.Series(hourly[var]), errors="coerce")
    gaps = int(df[list(VARIABLES.values())].isna().sum().sum())
    df[list(VARIABLES.values())] = df[list(VARIABLES.values())].interpolate(limit_direction="both")
    df.attrs["gaps"] = gaps
    return df


# Highest indoor temperature the heater can hold at each hour (steady state, floor at equilibrium)
def max_holdable_temp(hourly: pd.DataFrame, p: PhysicsParams) -> pd.Series:
    floor_to_ground = 1 / (1 / p.floor_coupling + 1 / p.floor_ground_coupling)  # series coupling, W/(m²·K)
    ground = hourly["soil_temp_100_255cm"].mean()
    out = []
    for _, h in hourly.iterrows():
        t_out, gain = h["outdoor_temp"], p.heater_max_power + p.solar_gain_factor * h["solar_radiation"]
        t = t_out + 20.0
        for _ in range(30):  # fixed point: the stack-effect leakage depends on the temperature difference
            ach = p.leak_ach + p.wind_ach * h["wind_speed"] + p.stack_ach * math.sqrt(max(t - t_out, 0.0))
            u_out = p.heat_loss_coeff + RHO_CP * p.greenhouse_height * ach / 3600.0
            t = (gain + u_out * t_out + floor_to_ground * ground) / (u_out + floor_to_ground)
        out.append(t)
    return pd.Series(out, index=hourly.index)


# Representative day of a month: complete day whose mean temperature is closest to the month's median
def representative_day(hourly: pd.DataFrame) -> pd.Timestamp:
    day = hourly["time"].dt.floor("D")
    counts = hourly.groupby(day)["outdoor_temp"].count()
    means = hourly.groupby(day)["outdoor_temp"].mean()
    full = counts[counts == 24].index[:-1]  # the last day has no 24:00 value to interpolate to
    means = means.loc[full]
    return (means - means.median()).abs().idxmin()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--force", action="store_true", help="download again even if the file exists")
    args = parser.parse_args()

    cfg = load_config()
    kg = cfg["kyrgyz_weather"]
    ensure_dir(kg["dir"])
    years = [kg["train_year"], kg["eval_year"]]

    for city, city_cfg in kg["cities"].items():
        for year in years:
            for month in kg["months"]:
                path = kg_csv_path(cfg, city, year, month)
                if path.exists() and not args.force:
                    continue
                print(f"  {city} {year}-{month:02d} ...", end=" ", flush=True)
                df = download_month(city_cfg, year, month, kg["timezone"])
                df.to_csv(path, index=False, float_format="%.2f")
                print(f"{len(df)} h, {df.attrs['gaps']} missing values filled")
                time.sleep(1)  # be gentle with the free API

    p = PhysicsParams.from_config(cfg)
    target = cfg["target"]["temperature"]
    rows = []
    for city in kg["cities"]:
        for month in kg["months"]:
            hourly = load_kg_month(cfg, city, kg["eval_year"], month)
            day = representative_day(hourly)
            d = hourly[hourly["time"].dt.floor("D") == day]
            holdable = max_holdable_temp(d, p)
            rows.append({
                "profile": f"kg:{city}:{day:%Y-%m-%d}",
                "t_out_min": d["outdoor_temp"].min(), "t_out_mean": d["outdoor_temp"].mean(),
                "t_out_max": d["outdoor_temp"].max(), "solar_max": d["solar_radiation"].max(),
                "ground_temp": d["soil_temp_100_255cm"].mean(),
                "month_temp_min": hourly["outdoor_temp"].min(),
                "min_holdable_temp": holdable.min(),
                "heater_enough": bool(holdable.min() >= target),
            })
    table = pd.DataFrame(rows)
    pd.set_option("display.width", 200)
    print(f"\nRepresentative days of {kg['eval_year']} (steady-state check of the {p.heater_max_power:.0f} W/m² heater):")
    print(table.round(1).to_string(index=False))


if __name__ == "__main__":
    main()
