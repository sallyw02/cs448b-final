"""Download hourly weather observations for SFO, OAK and SJC into data/raw/weather/.

Source: Iowa Environmental Mesonet (IEM) ASOS archive.
https://mesonet.agron.iastate.edu/request/download.phtml

We save one CSV per station per year. Fields:
    valid           observation time, in Pacific local time (to match BTS times)
    vsby            visibility in statute miles
    skyc1..skyc3    cloud cover code per layer (FEW, SCT, BKN, OVC, ...)
    skyl1..skyl3    height of each layer in feet above ground
    sknt, drct      wind speed in knots and wind direction in degrees

The cloud ceiling is the lowest layer coded BKN (broken) or OVC (overcast).
clean_flights.py computes it and labels each hour as fog/low ceiling or clear.

We request both routine hourly reports (METAR) and special reports (SPECI).
Specials are issued when conditions change quickly, which is exactly what
happens when fog rolls in or burns off, so keeping them matters here.

The script is safe to rerun. Files that already exist are skipped, except
the current year, which is always refreshed because it is still growing.

Usage:
    python scripts/download_weather.py
"""

import datetime as dt
import time
import urllib.parse
import urllib.request
from pathlib import Path

STATIONS = ["SFO", "OAK", "SJC"]
YEARS = [2024, 2025, 2026]
FIELDS = ["vsby", "skyc1", "skyl1", "skyc2", "skyl2", "skyc3", "skyl3", "sknt", "drct"]
BASE_URL = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py"
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "raw" / "weather"


def build_url(station, year):
    today = dt.date.today()
    end = min(dt.date(year + 1, 1, 1), today)
    params = [("station", station)]
    params += [("data", f) for f in FIELDS]
    params += [
        ("year1", year), ("month1", 1), ("day1", 1),
        ("year2", end.year), ("month2", end.month), ("day2", end.day),
        ("tz", "America/Los_Angeles"),
        ("format", "onlycomma"),
        ("latlon", "no"),
        ("missing", "empty"),
        ("trace", "empty"),
        ("report_type", 3),  # routine hourly METAR
        ("report_type", 4),  # special SPECI reports
    ]
    return BASE_URL + "?" + urllib.parse.urlencode(params)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    this_year = dt.date.today().year
    for station in STATIONS:
        for year in YEARS:
            out_path = OUT_DIR / f"{station}_{year}.csv"
            if out_path.exists() and year != this_year:
                print(f"{station} {year}: already downloaded, skipping")
                continue
            print(f"{station} {year}: downloading ...", end=" ", flush=True)
            with urllib.request.urlopen(build_url(station, year), timeout=300) as response:
                text = response.read().decode("utf-8")
            if not text.startswith("station,valid"):
                raise RuntimeError(f"Unexpected response for {station} {year}: {text[:200]}")
            out_path.write_text(text)
            print(f"done ({text.count(chr(10)) - 1} observations)")
            # IEM asks automated clients not to send requests back to back.
            time.sleep(5)


if __name__ == "__main__":
    main()
