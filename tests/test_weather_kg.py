"""Real Kyrgyz weather: Open-Meteo parsing (offline) and the kg:<city>:<date> profile from the saved CSV files."""

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from fetch_weather import VARIABLES, parse_response, representative_day  # noqa: E402
from src.emulator.weather import build_weather, kg_csv_path, parse_kg_profile  # noqa: E402
from src.utils.config import load_config  # noqa: E402

CFG = load_config()
DAY = "kg:bishkek:2024-04-08"
HAVE_FILES = kg_csv_path(CFG, "bishkek", 2024, 4).exists()


def test_parse_response_names_and_gaps():
    times = [f"2024-04-01T{h:02d}:00" for h in range(4)]
    hourly = {"time": times, **{v: [1.0, None, 3.0, 4.0] for v in VARIABLES}}
    df = parse_response({"hourly": hourly})
    assert list(df.columns) == ["time", *VARIABLES.values()]
    assert df.attrs["gaps"] == len(VARIABLES)
    assert df["outdoor_temp"].tolist() == [1.0, 2.0, 3.0, 4.0]  # the gap is interpolated


def test_representative_day_is_closest_to_median():
    times = pd.date_range("2024-01-01", periods=24 * 5, freq="h")
    temp = np.repeat([0.0, 10.0, 4.0, 5.0, 100.0], 24)  # median of the first four full days = 4.5
    day = representative_day(pd.DataFrame({"time": times, "outdoor_temp": temp}))
    assert day in (pd.Timestamp("2024-01-03"), pd.Timestamp("2024-01-04"))


def test_parse_kg_profile():
    assert parse_kg_profile(DAY) == ("bishkek", pd.Timestamp("2024-04-08"))
    with pytest.raises(ValueError):
        parse_kg_profile("kg:bishkek")


@pytest.mark.skipif(not HAVE_FILES, reason="run scripts/fetch_weather.py first")
def test_kg_profile_matches_hourly_file():
    w = build_weather(CFG, DAY, hours=24)
    assert len(w) == 24 * 60 // CFG["emulator"]["timestep_minutes"]
    assert w["time"].iloc[0] == pd.Timestamp("2024-04-08")
    assert not w.isna().any().any()
    hourly = pd.read_csv(kg_csv_path(CFG, "bishkek", 2024, 4), parse_dates=["time"]).set_index("time")
    # on the full hour the temperature equals the hourly value
    at_noon = w.loc[w["time"] == pd.Timestamp("2024-04-08 12:00"), "outdoor_temp"].iloc[0]
    assert at_noon == pytest.approx(hourly.loc["2024-04-08 12:00", "outdoor_temp"])
    assert (w["solar_radiation"] >= 0).all() and w["solar_radiation"].max() > 300
    assert w.attrs["ground_temp"] == pytest.approx(
        hourly.loc["2024-04-08", "soil_temp_100_255cm"].mean(), abs=0.5)


@pytest.mark.skipif(not HAVE_FILES, reason="run scripts/fetch_weather.py first")
def test_kg_unknown_city():
    with pytest.raises(KeyError):
        build_weather(CFG, "kg:tokyo:2024-04-08", hours=24)
