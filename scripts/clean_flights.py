"""Combine raw BTS flights and IEM weather into one cleaned flight table.

Reads:
    data/raw/bts/bts_YYYY_MM.zip      (from download_bts.py)
    data/raw/weather/{STATION}_{YEAR}.csv   (from download_weather.py)

Writes (gitignored, rebuild any time by rerunning this script):
    data/clean/flights.parquet         one row per flight touching SFO, OAK or SJC
    data/clean/weather_hourly.parquet  one row per airport and local hour

Added columns on each flight:
    direction        "arrival" if the flight lands at a Bay Area airport, else "departure"
    bay_airport      the Bay Area airport this row is about (Dest for arrivals, Origin for departures)
    sched_date       local date of the scheduled arrival (arrivals) or departure (departures)
    sched_hour       local hour 0 to 23 of that scheduled time
    year, month, day_of_week (0 = Monday)
    policy_period    which SFO landing rule was in effect on sched_date
    calendar_window  the same date windows applied to every year, for year-over-year comparisons
    weather_label    "fog/low ceiling", "clear", or "unknown" at bay_airport in sched_hour

Usage:
    python scripts/clean_flights.py
"""

import datetime as dt
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
BTS_DIR = ROOT / "data" / "raw" / "bts"
WEATHER_DIR = ROOT / "data" / "raw" / "weather"
OUT_DIR = ROOT / "data" / "clean"

BAY_AIRPORTS = ["SFO", "OAK", "SJC"]

COLUMNS = [
    "FlightDate", "Reporting_Airline", "Tail_Number", "Flight_Number_Reporting_Airline",
    "Origin", "Dest",
    "CRSDepTime", "DepTime", "DepDelay", "CRSArrTime", "ArrTime", "ArrDelay", "ArrDel15",
    "Cancelled", "CancellationCode", "Diverted",
    "CarrierDelay", "WeatherDelay", "NASDelay", "SecurityDelay", "LateAircraftDelay",
]
STRING_COLUMNS = ["Reporting_Airline", "Tail_Number", "Origin", "Dest", "CancellationCode"]

# ---------------------------------------------------------------------------
# Policy timeline. Every chart reads its period boundaries from these dates,
# so if news sources settle on different dates, change them here and rerun.
#
# RUNWAY_CLOSED: Runway 1R/19L closed for repaving on Mar 30, 2026. The
#   side-by-side ban took effect the next day, Mar 31. Both cut capacity, so
#   we start the combined period on Mar 30.
# STAGGERED: FAA allowed staggered parallel approaches from Aug 12, 2026.
# RUNWAY_REOPENED: the target was Oct 2 or 3, but news reports say the runway
#   reopened early. One blog gives Sep 29. NOT YET VERIFIED against an FAA or
#   SFO source. Our data ends Sep 30, so this only affects the last two days.
# ---------------------------------------------------------------------------
RUNWAY_CLOSED = dt.date(2026, 3, 30)
STAGGERED = dt.date(2026, 8, 12)
RUNWAY_REOPENED = dt.date(2026, 9, 29)

# ---------------------------------------------------------------------------
# Fog / low ceiling definition. FAA visual approach charts for SFO runways
# 28L/28R (Quiet Bridge, Tipp Toe) need roughly a 2,100 to 2,500 ft ceiling
# and 5 miles of visibility. Below that, side-by-side landings were never
# allowed, even before 2026. So "clear" hours are where the 2026 ban bites.
# ---------------------------------------------------------------------------
MIN_CLEAR_CEILING_FT = 2500
MIN_CLEAR_VISIBILITY_MI = 5


# ---------------------------------------------------------------------------
# Flights
# ---------------------------------------------------------------------------

def read_month(zip_path):
    """Read one monthly BTS zip and keep only flights touching a Bay Area airport."""
    # pandas can read a CSV straight out of a zip that holds a single CSV.
    # The zip also holds a readme.html, so we name the CSV explicitly.
    with zipfile.ZipFile(zip_path) as z:
        csv_name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        with z.open(csv_name) as f:
            df = pd.read_csv(
                f,
                usecols=COLUMNS,
                dtype={c: "string" for c in STRING_COLUMNS},
                low_memory=False,
            )
    touches_bay = df["Origin"].isin(BAY_AIRPORTS) | df["Dest"].isin(BAY_AIRPORTS)
    return df[touches_bay]


def hhmm_to_hour(hhmm):
    """Turn BTS hhmm times (e.g. 1345) into an hour 0 to 23.

    BTS writes midnight as 2400 at the end of a day. We map 2400 to hour 23 so
    the flight stays on the same date, instead of moving it to the next day.
    Missing times (NaN) stay missing.
    """
    hour = np.floor(hhmm / 100)
    return hour.where(hour < 24, 23)


def add_derived_columns(df):
    df["FlightDate"] = pd.to_datetime(df["FlightDate"])

    # Each row is about one Bay Area airport. Flights between two Bay Area
    # airports are very rare. We count them as arrivals at the destination.
    is_arrival = df["Dest"].isin(BAY_AIRPORTS)
    df["direction"] = np.where(is_arrival, "arrival", "departure")
    df["bay_airport"] = df["Dest"].where(is_arrival, df["Origin"])

    # Scheduled local time at the Bay Area end of the flight.
    sched_hhmm = df["CRSArrTime"].where(is_arrival, df["CRSDepTime"])
    df["sched_hour"] = hhmm_to_hour(sched_hhmm).astype("Int8")

    # FlightDate is the departure date. A red-eye that leaves New York at
    # 10pm lands at SFO after midnight, on the next calendar day. BTS times are
    # local at each end, so "scheduled arrival clock time is earlier than
    # scheduled departure clock time" means the arrival is on the next day.
    arrives_next_day = is_arrival & (df["CRSArrTime"] < df["CRSDepTime"])
    df["sched_date"] = df["FlightDate"] + pd.to_timedelta(arrives_next_day.astype(int), unit="D")

    df["year"] = df["sched_date"].dt.year.astype("Int16")
    df["month"] = df["sched_date"].dt.month.astype("Int8")
    df["day_of_week"] = df["sched_date"].dt.dayofweek.astype("Int8")

    df["policy_period"] = policy_period(df["sched_date"])
    df["calendar_window"] = calendar_window(df["sched_date"])
    return df


def policy_period(dates):
    """Which SFO landing rule was in effect on each date.

    2024 and 2025 are labeled "prior_year". Use calendar_window to compare a
    2026 period with the same dates in earlier years.
    """
    d = dates.dt.date
    is_2026 = dates.dt.year == 2026
    conditions = [
        ~is_2026,
        d < RUNWAY_CLOSED,
        d < STAGGERED,
        d < RUNWAY_REOPENED,
    ]
    choices = ["prior_year", "pre_ban", "ban_closure", "staggered"]
    return pd.Series(np.select(conditions, choices, default="reopened"), index=dates.index)


def calendar_window(dates):
    """The 2026 policy windows applied to every year by month and day.

    For example, Apr 15, 2025 is in "ban_closure_window" because Apr 15, 2026
    was in the ban + closure period. This gives like-for-like comparisons.
    """
    month_day = dates.dt.month * 100 + dates.dt.day

    def md(date):
        return date.month * 100 + date.day

    conditions = [
        month_day < md(RUNWAY_CLOSED),
        month_day < md(STAGGERED),
        month_day < md(RUNWAY_REOPENED),
    ]
    choices = ["pre_ban_window", "ban_closure_window", "staggered_window"]
    return pd.Series(np.select(conditions, choices, default="reopened_window"), index=dates.index)


# ---------------------------------------------------------------------------
# Weather
# ---------------------------------------------------------------------------

def load_hourly_weather():
    """Turn raw weather reports into one row per airport and local hour."""
    files = sorted(WEATHER_DIR.glob("*.csv"))
    raw = pd.concat([pd.read_csv(f) for f in files], ignore_index=True)
    raw["valid"] = pd.to_datetime(raw["valid"])

    # Ceiling = height of the lowest layer that is broken (BKN), overcast (OVC)
    # or an obscured sky (VV, "vertical visibility", reported in thick fog).
    # FEW and SCT layers do not count as a ceiling. No ceiling = unlimited.
    ceiling = pd.Series(np.inf, index=raw.index)
    for i in (1, 2, 3):
        is_ceiling_layer = raw[f"skyc{i}"].isin(["BKN", "OVC", "VV"])
        layer_height = raw[f"skyl{i}"].where(is_ceiling_layer, np.inf).fillna(np.inf)
        ceiling = np.minimum(ceiling, layer_height)
    raw["ceiling_ft"] = ceiling

    raw["airport"] = raw["station"]
    raw["date"] = raw["valid"].dt.normalize()
    raw["hour"] = raw["valid"].dt.hour

    # Several reports can fall in one hour (the routine report plus specials
    # when fog moves in). We keep the worst conditions seen in that hour.
    hourly = (
        raw.groupby(["airport", "date", "hour"])
        .agg(ceiling_ft=("ceiling_ft", "min"), visibility_mi=("vsby", "min"))
        .reset_index()
    )

    # Fill in every hour, then carry the last report forward up to 2 hours to
    # cover short gaps. Longer gaps stay "unknown".
    full_index = pd.MultiIndex.from_product(
        [BAY_AIRPORTS,
         pd.date_range(hourly["date"].min(), hourly["date"].max(), freq="D"),
         range(24)],
        names=["airport", "date", "hour"],
    )
    hourly = hourly.set_index(["airport", "date", "hour"]).reindex(full_index)
    hourly = hourly.groupby(level="airport").ffill(limit=2).reset_index()

    is_low = (hourly["ceiling_ft"] < MIN_CLEAR_CEILING_FT) | (hourly["visibility_mi"] < MIN_CLEAR_VISIBILITY_MI)
    is_known = hourly["ceiling_ft"].notna() & hourly["visibility_mi"].notna()
    hourly["weather_label"] = np.select(
        [is_known & is_low, is_known], ["fog/low ceiling", "clear"], default="unknown"
    )
    return hourly


# ---------------------------------------------------------------------------

def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    zips = sorted(BTS_DIR.glob("bts_*.zip"))
    print(f"Reading {len(zips)} monthly BTS files ...")
    months = []
    for zip_path in zips:
        month_df = read_month(zip_path)
        print(f"  {zip_path.name}: {len(month_df):,} Bay Area flights")
        months.append(month_df)
    flights = pd.concat(months, ignore_index=True)

    flights = add_derived_columns(flights)

    print("Building hourly weather labels ...")
    weather = load_hourly_weather()
    weather.to_parquet(OUT_DIR / "weather_hourly.parquet", index=False)

    flights = flights.merge(
        weather[["airport", "date", "hour", "weather_label"]],
        left_on=["bay_airport", "sched_date", "sched_hour"],
        right_on=["airport", "date", "hour"],
        how="left",
    ).drop(columns=["airport", "date", "hour"])
    # Flights with a missing scheduled hour cannot be matched to weather.
    flights["weather_label"] = flights["weather_label"].fillna("unknown")

    out_path = OUT_DIR / "flights.parquet"
    flights.to_parquet(out_path, index=False)
    print(f"Wrote {len(flights):,} flights to {out_path.relative_to(ROOT)} "
          f"({out_path.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
