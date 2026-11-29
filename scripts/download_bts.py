"""Download monthly BTS On-Time Performance zip files into data/raw/bts/.

Each zip holds one CSV with every US domestic flight for that month
(about 25 to 35 MB zipped, 250+ MB unzipped). We keep the zips as they are
and let clean_flights.py read the CSV straight out of the zip, so the large
unzipped files never sit on disk.

The script is safe to rerun. Months that are already downloaded are skipped.

Usage:
    python scripts/download_bts.py                 # Jan 2024 through Sep 2026
    python scripts/download_bts.py --only 2026-08  # a single month, for testing
    python scripts/download_bts.py --end 2026-10   # once October is released
"""

import argparse
import shutil
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

URL_PATTERN = (
    "https://transtats.bts.gov/PREZIP/"
    "On_Time_Reporting_Carrier_On_Time_Performance_1987_present_{year}_{month}.zip"
)
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "raw" / "bts"

# September 2026 was the latest month on the BTS site as of Nov 29, 2026.
DEFAULT_START = "2024-01"
DEFAULT_END = "2026-09"

MAX_ATTEMPTS = 3
RETRY_WAIT_SECONDS = 30


def months_between(start, end):
    """Yield (year, month) pairs from start to end inclusive. Both are 'YYYY-MM'."""
    year, month = map(int, start.split("-"))
    end_year, end_month = map(int, end.split("-"))
    while (year, month) <= (end_year, end_month):
        yield year, month
        month += 1
        if month == 13:
            year, month = year + 1, 1


def download_month(year, month):
    out_path = OUT_DIR / f"bts_{year}_{month:02d}.zip"
    if out_path.exists():
        print(f"{year}-{month:02d}: already downloaded, skipping")
        return

    url = URL_PATTERN.format(year=year, month=month)
    # Write to a temporary .part file first, so an interrupted download
    # never leaves a broken zip that a later run would mistake for a finished one.
    part_path = out_path.with_suffix(".zip.part")
    print(f"{year}-{month:02d}: downloading ...", end=" ", flush=True)
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            with urllib.request.urlopen(url, timeout=120) as response, open(part_path, "wb") as f:
                shutil.copyfileobj(response, f)
            break
        except urllib.error.HTTPError as err:
            part_path.unlink(missing_ok=True)
            # BTS returns 404 for months that have not been released yet.
            print(f"failed (HTTP {err.code})")
            return
        except OSError as err:
            # The BTS server sometimes drops the connection mid-download
            # ("connection reset by peer"). Wait a bit and try again.
            part_path.unlink(missing_ok=True)
            if attempt == MAX_ATTEMPTS:
                raise
            print(f"connection error ({err}), retrying in {RETRY_WAIT_SECONDS}s ...", end=" ", flush=True)
            time.sleep(RETRY_WAIT_SECONDS)

    # Check that the file is a real zip with one CSV inside before keeping it.
    with zipfile.ZipFile(part_path) as z:
        csv_names = [n for n in z.namelist() if n.lower().endswith(".csv")]
        if len(csv_names) != 1:
            raise RuntimeError(f"{url} has {len(csv_names)} CSV files, expected 1")
    part_path.rename(out_path)
    print(f"done ({out_path.stat().st_size / 1e6:.0f} MB)")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--start", default=DEFAULT_START, help="first month, YYYY-MM")
    parser.add_argument("--end", default=DEFAULT_END, help="last month, YYYY-MM")
    parser.add_argument("--only", help="download just this month, YYYY-MM")
    args = parser.parse_args()

    start, end = (args.only, args.only) if args.only else (args.start, args.end)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for year, month in months_between(start, end):
        download_month(year, month)


if __name__ == "__main__":
    main()
