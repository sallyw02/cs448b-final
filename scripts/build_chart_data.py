"""Build the small, chart-specific JSON files the site loads.

Reads data/clean/flights.parquet (from clean_flights.py).
Writes each file to data/processed/ and copies it to site/data/.

Files so far:
    daily_sfo.json   one row per day and Bay Area airport, arrivals only.
                     Used by the calendar heatmap.

Usage:
    python scripts/build_chart_data.py
"""

import json
import shutil
from pathlib import Path

import pandas as pd

# The policy dates and fog thresholds live in clean_flights.py, so every
# script and chart uses the same definitions.
from clean_flights import (
    MIN_CLEAR_CEILING_FT,
    MIN_CLEAR_VISIBILITY_MI,
    RUNWAY_CLOSED,
    RUNWAY_REOPENED,
    STAGGERED,
)

ROOT = Path(__file__).resolve().parent.parent
CLEAN = ROOT / "data" / "clean" / "flights.parquet"
PROCESSED_DIR = ROOT / "data" / "processed"
SITE_DATA_DIR = ROOT / "site" / "data"

# The last month of BTS data. Red-eyes that leave on the last evening land on
# the next day, so a handful of flights show up on Oct 1. That day is only a
# sliver of its real traffic, so we drop every date after the last full one.
LAST_FULL_DATE = pd.Timestamp("2026-09-30")


def build_daily(flights):
    """Daily arrival totals per Bay Area airport.

    We store sums and counts rather than averages, so the page can add up any
    date range the reader selects and get correct overall rates:
        on-time rate  = 1 - late15 / completed
        average delay = delay_min_sum / completed
    Averaging daily averages instead would weight a quiet day the same as a busy one.
    """
    arr = flights[flights["direction"] == "arrival"].copy()
    arr = arr[arr["sched_date"] <= LAST_FULL_DATE]

    # A flight "completed" if it was neither cancelled nor diverted. Only those
    # have an arrival delay. This matches how BTS computes on-time rates.
    arr["completed"] = (arr["Cancelled"] == 0) & (arr["Diverted"] == 0)
    arr["late15"] = arr["completed"] & (arr["ArrDel15"] == 1)
    # Early arrivals count as 0 delay minutes, so they do not cancel out late ones.
    arr["delay_min"] = arr["ArrDelay"].clip(lower=0).where(arr["completed"], 0)
    arr["fog"] = arr["weather_label"] == "fog/low ceiling"

    daily = (
        arr.groupby(["sched_date", "bay_airport"])
        .agg(
            flights=("Cancelled", "size"),
            cancelled=("Cancelled", "sum"),
            completed=("completed", "sum"),
            late15=("late15", "sum"),
            delay_min_sum=("delay_min", "sum"),
            fog_flights=("fog", "sum"),
        )
        .reset_index()
        .rename(columns={"sched_date": "date", "bay_airport": "airport"})
    )
    daily["date"] = daily["date"].dt.strftime("%Y-%m-%d")
    for col in ["flights", "cancelled", "completed", "late15", "delay_min_sum", "fog_flights"]:
        daily[col] = daily[col].round().astype(int)
    return daily


def policy_periods():
    """The 2026 periods, for drawing on the calendar. End dates are inclusive."""
    day = pd.Timedelta(days=1)
    return [
        {"id": "pre_ban", "label": "Before the ban",
         "start": "2026-01-01", "end": str((pd.Timestamp(RUNWAY_CLOSED) - day).date())},
        {"id": "ban_closure", "label": "Ban + runway closure",
         "start": str(RUNWAY_CLOSED), "end": str((pd.Timestamp(STAGGERED) - day).date())},
        {"id": "staggered", "label": "Staggered approaches",
         "start": str(STAGGERED), "end": str((pd.Timestamp(RUNWAY_REOPENED) - day).date())},
        {"id": "reopened", "label": "Runway reopened",
         "start": str(RUNWAY_REOPENED), "end": str(LAST_FULL_DATE.date())},
    ]


def context_events():
    """Other events that explain patterns in the baseline years. End dates are inclusive.

    Runway 10R/28L, one of SFO's two main landing runways, was closed for
    construction from Jan 15 to Jun 30, 2024 (FAA notice, Federal Register
    2024-10319). With it closed, SFO could not land planes side by side,
    which explains the rough spring of 2024 in our data.
    """
    return [
        {"id": "closure_2024", "label": "Runway 28L closed for construction",
         "start": "2024-01-15", "end": "2024-06-30"},
    ]


def write_json(name, payload):
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    SITE_DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path = PROCESSED_DIR / name
    # Compact separators keep the file small. The site never needs to read it by eye.
    out_path.write_text(json.dumps(payload, separators=(",", ":")))
    shutil.copy(out_path, SITE_DATA_DIR / name)
    print(f"Wrote {out_path.relative_to(ROOT)} ({out_path.stat().st_size / 1e3:.0f} KB), copied to site/data/")


def main():
    flights = pd.read_parquet(CLEAN)

    daily = build_daily(flights)
    write_json("daily_sfo.json", {
        "description": "Daily arrivals per Bay Area airport. delay_min_sum counts early arrivals as 0.",
        "first_date": daily["date"].min(),
        "last_date": daily["date"].max(),
        "fog_definition": f"ceiling below {MIN_CLEAR_CEILING_FT} ft or visibility below {MIN_CLEAR_VISIBILITY_MI} mi",
        "periods": policy_periods(),
        "context_events": context_events(),
        "columns": list(daily.columns),
        # Rows as plain lists, in the order of "columns". About half the size of
        # writing every key on every row.
        "rows": daily.values.tolist(),
    })


if __name__ == "__main__":
    main()
