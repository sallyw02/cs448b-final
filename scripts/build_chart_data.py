"""Build the small, chart-specific JSON files the site loads.

Reads data/clean/flights.parquet (from clean_flights.py).
Writes each file to data/processed/ and copies it to site/data/.

Files so far:
    daily_sfo.json   one row per day and Bay Area airport, arrivals only.
                     Used by the calendar heatmap.
    fog_days.json    one row per SFO day in the ban window, 2025 and 2026, with
                     late and fog arrival counts. Used by visual 2.
    origin_delays.json  one row per city sending flights to SFO, with its
                     departure delay in 2025 and 2026. Used by the map, visual 3.

Usage:
    python scripts/build_chart_data.py
"""

import json
import shutil
from pathlib import Path

import pandas as pd

from airports import AIRPORTS, miles_to_sfo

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

# A city needs at least this many completed flights to SFO in each year to
# appear on the map. 300 keeps 48 cities. We tried 100 (69 cities) but small
# airports like Pasco and Bozeman then showed the largest jumps from only
# about 130 flights, which made the map noisy.
MIN_FLIGHTS = 300

# The Oakland and San Jose comparison only appears as one small line in the
# popup, so it uses a lower bar: 200 gives 20 comparison cities, 300 gives 17.
# We tried 100 (24 cities), but routes with about 100 flights swung wildly,
# e.g. Chicago O'Hare to OAK/SJC went from 46 to 30 minutes. The pooled
# result is about the same at every cutoff (SFO about +11 min, OAK/SJC +1.4).
MIN_COMPARISON_FLIGHTS = 200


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


def build_fog_days(flights):
    """One row per day at SFO, Mar 30 to Aug 11 of 2025 and 2026.

    Used by visual 2. The chart groups days by how foggy they were, so the
    reader can compare 2025 and 2026 days that had the same weather.

    For each day: completed arrivals, arrivals 15+ minutes late, and arrivals
    that landed in a fog or low-ceiling hour. The page computes
        late share = late15 / arrivals
        fog share  = fog_arrivals / arrivals

    The window is the same calendar dates in both years (calendar_window), so
    2025 is a like-for-like baseline. 2024 is left out on purpose: runway 28L
    was closed for most of that window (see context_events), so it is not normal.
    Arrivals in hours with no usable weather report are dropped (a few dozen).
    """
    arr = flights[
        (flights["direction"] == "arrival")
        & (flights["bay_airport"] == "SFO")
        & flights["year"].isin([2025, 2026])
        & (flights["calendar_window"] == "ban_closure_window")
        & (flights["weather_label"] != "unknown")
        # Only completed flights have an arrival delay (same rule as build_daily).
        & (flights["Cancelled"] == 0)
        & (flights["Diverted"] == 0)
    ].copy()
    arr["late15"] = arr["ArrDel15"] == 1
    arr["fog"] = arr["weather_label"] == "fog/low ceiling"

    days = (
        arr.groupby("sched_date")
        .agg(arrivals=("late15", "size"), late15=("late15", "sum"), fog_arrivals=("fog", "sum"))
        .reset_index()
        .rename(columns={"sched_date": "date"})
    )
    days["date"] = days["date"].dt.strftime("%Y-%m-%d")
    for col in ["arrivals", "late15", "fog_arrivals"]:
        days[col] = days[col].astype(int)
    return days


def build_origin_delays(flights):
    """One row per city sending flights to SFO, for the map (visual 3).

    The question is who absorbed SFO's lost landing slots. When SFO cannot
    take enough arrivals, flights wait on the ground at their origin, so we
    measure departure delay at the origin (DepDelay), as CLAUDE.md says.

    Window: Mar 30 to Aug 11 of 2025 and 2026, the same dates as visual 2.
    Cancelled flights have no departure delay and are dropped. Early
    departures count as 0 minutes so they do not cancel out late ones.

    For each city we also pool its flights to Oakland and San Jose. Those
    share SFO's weather but not its landing rule, so if a city's SFO flights
    got later and its OAK/SJC flights did not, the cause is SFO's rule, not
    something at the origin. Many cities only fly to SFO, so this comparison
    is null for them.

    A city needs MIN_FLIGHTS completed flights to SFO in each year, otherwise
    its average is too noisy to show. The OAK/SJC comparison needs
    MIN_COMPARISON_FLIGHTS in each year.
    """
    arr = flights[
        (flights["direction"] == "arrival")
        & (flights["calendar_window"] == "ban_closure_window")
        & flights["year"].isin([2025, 2026])
        & (flights["Cancelled"] == 0)
    ].copy()
    arr["dep_delay"] = arr["DepDelay"].clip(lower=0)
    arr["dest_group"] = arr["bay_airport"].where(arr["bay_airport"] == "SFO", "OAK_SJC")

    stats = (
        arr.groupby(["dest_group", "Origin", "year"])
        .agg(flights=("dep_delay", "size"), delay_sum=("dep_delay", "sum"))
    )

    def summarize(group, cutoff):
        """Flights and average delay per city and year, cities under the cutoff dropped."""
        s = stats.loc[group]
        n = s["flights"].unstack("year")
        total = s["delay_sum"].unstack("year")
        keep = (n[2025] >= cutoff) & (n[2026] >= cutoff)
        return n[keep], total[keep]

    sfo_n, sfo_sum = summarize("SFO", MIN_FLIGHTS)
    ctl_n, ctl_sum = summarize("OAK_SJC", MIN_COMPARISON_FLIGHTS)

    rows = []
    for code in sorted(sfo_n.index):
        city, lat, lon = AIRPORTS[code]
        row = {
            "code": code, "city": city, "lat": lat, "lon": lon,
            "miles": round(miles_to_sfo(code)),
            "sfo_flights_2025": int(sfo_n.loc[code, 2025]),
            "sfo_flights_2026": int(sfo_n.loc[code, 2026]),
            "sfo_delay_2025": round(sfo_sum.loc[code, 2025] / sfo_n.loc[code, 2025], 1),
            "sfo_delay_2026": round(sfo_sum.loc[code, 2026] / sfo_n.loc[code, 2026], 1),
            "oaksjc_flights_2025": None, "oaksjc_flights_2026": None,
            "oaksjc_delay_2025": None, "oaksjc_delay_2026": None,
        }
        if code in ctl_n.index:
            for y in (2025, 2026):
                row[f"oaksjc_flights_{y}"] = int(ctl_n.loc[code, y])
                row[f"oaksjc_delay_{y}"] = round(ctl_sum.loc[code, y] / ctl_n.loc[code, y], 1)
        rows.append(row)

    # Headline numbers for the line above the map. Pooled over flights, not
    # averaged over cities, so a busy route counts more than a small one.
    def pooled_change(n, total, codes):
        return round(total.loc[codes, 2026].sum() / n.loc[codes, 2026].sum()
                     - total.loc[codes, 2025].sum() / n.loc[codes, 2025].sum(), 1)

    paired = sorted(set(sfo_n.index) & set(ctl_n.index))
    summary = {
        "cities_mapped": len(rows),
        "cities_with_comparison": len(paired),
        "sfo_change_all_cities": pooled_change(sfo_n, sfo_sum, sorted(sfo_n.index)),
        "sfo_change_paired_cities": pooled_change(sfo_n, sfo_sum, paired),
        "oaksjc_change_paired_cities": pooled_change(ctl_n, ctl_sum, paired),
    }
    return rows, summary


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

    fog_days = build_fog_days(flights)
    write_json("fog_days.json", {
        "description": "SFO completed arrivals per day, Mar 30 to Aug 11 of 2025 and 2026: "
                       "arrivals, arrivals 15+ minutes late, and arrivals in fog or low clouds.",
        "fog_definition": f"ceiling below {MIN_CLEAR_CEILING_FT} ft or visibility below {MIN_CLEAR_VISIBILITY_MI} mi",
        "columns": list(fog_days.columns),
        "rows": fog_days.values.tolist(),
    })

    origins, summary = build_origin_delays(flights)
    write_json("origin_delays.json", {
        "description": "Average departure delay (minutes, early departures as 0) at each origin "
                       "for flights to SFO, and pooled to OAK and SJC, Mar 30 to Aug 11 of 2025 and 2026. "
                       "oaksjc fields are null where the city has under the minimum flights to OAK/SJC.",
        "min_flights_per_year": MIN_FLIGHTS,
        "min_comparison_flights_per_year": MIN_COMPARISON_FLIGHTS,
        "summary": summary,
        "airports": origins,
    })


if __name__ == "__main__":
    main()
