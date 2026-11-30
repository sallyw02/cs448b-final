"""Sanity checks on data/clean/flights.parquet. Run after clean_flights.py.

Prints a short report. Each check says what it expects, so a surprising
number stands out. Nothing here changes the data.

Usage:
    python scripts/check_clean_data.py
"""

from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
flights = pd.read_parquet(ROOT / "data" / "clean" / "flights.parquet")
weather = pd.read_parquet(ROOT / "data" / "clean" / "weather_hourly.parquet")


def section(title):
    print(f"\n=== {title} ===")


section("Row counts")
print(f"total flights: {len(flights):,}")
dupes = flights.duplicated(["FlightDate", "Reporting_Airline", "Flight_Number_Reporting_Airline", "Origin", "Dest"]).sum()
print(f"duplicate flights (expect 0): {dupes:,}")
bay_to_bay = (flights["Origin"].isin(["SFO", "OAK", "SJC"]) & flights["Dest"].isin(["SFO", "OAK", "SJC"])).sum()
print(f"flights between two Bay Area airports (expect about 0): {bay_to_bay:,}")
print(f"missing scheduled hour (expect 0): {flights['sched_hour'].isna().sum():,}")
next_day = (flights["sched_date"] != flights["FlightDate"]).mean()
print(f"arrivals moved to next day as red-eyes (expect a few %): {next_day:.1%}")

section("Data consistency")
cancelled = flights["Cancelled"] == 1
print(f"cancelled flights with an arrival delay (expect 0): {(cancelled & flights['ArrDelay'].notna()).sum():,}")
late = flights["ArrDel15"] == 1
cause_cols = ["CarrierDelay", "WeatherDelay", "NASDelay", "SecurityDelay", "LateAircraftDelay"]
cause_sum = flights.loc[late, cause_cols].sum(axis=1)
mismatch = (cause_sum - flights.loc[late, "ArrDelay"]).abs() > 1
print(f"15+ min late arrivals: {late.sum():,}")
print(f"  with delay causes filled in (expect ~100%): {flights.loc[late, cause_cols].notna().all(axis=1).mean():.1%}")
print(f"  where causes do not add up to ArrDelay (expect ~0%): {mismatch.mean():.2%}")
print(f"delay causes filled for on-time flights (expect 0): {flights.loc[~late, cause_cols].notna().any(axis=1).sum():,}")

section("Weather labels")
print(f"hours with unknown weather, per airport (expect under 2%):")
print(weather.groupby("airport")["weather_label"].apply(lambda s: f"{(s == 'unknown').mean():.1%}").to_string())
print("\nflights by weather label:")
print(flights["weather_label"].value_counts(normalize=True).map("{:.1%}".format).to_string())
print("\nSFO share of hours that are fog/low ceiling, by month (expect summer and winter peaks):")
sfo = weather[weather["airport"] == "SFO"]
fog_by_month = (sfo.assign(year=sfo["date"].dt.year, month=sfo["date"].dt.month)
                .groupby(["year", "month"])["weather_label"]
                .apply(lambda s: (s == "fog/low ceiling").mean())
                .unstack("year"))
print(fog_by_month.map("{:.0%}".format).to_string())

section("Policy periods (2026 only)")
print(flights[flights["year"] == 2026].groupby("policy_period")["sched_date"].agg(["min", "max", "count"]).to_string())

section("SFO arrivals by month")
arr = flights[(flights["direction"] == "arrival") & (flights["bay_airport"] == "SFO")]
completed = arr[(arr["Cancelled"] == 0) & (arr["Diverted"] == 0)]
monthly = pd.DataFrame({
    "scheduled": arr.groupby(["year", "month"]).size(),
    "cancelled %": arr.groupby(["year", "month"])["Cancelled"].mean() * 100,
    "on-time %": (1 - completed.groupby(["year", "month"])["ArrDel15"].mean()) * 100,
    "avg delay (min, early=0)": completed.groupby(["year", "month"])["ArrDelay"].apply(lambda s: s.clip(lower=0).mean()),
})
print(monthly.round(1).to_string())
