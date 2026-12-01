# CLAUDE.md

## Project overview

This is my solo final project for CS 448B (Stanford Data Visualization, Fall 2026). The goal is an interactive, journalistic visual explainer in the style of The Pudding or the NYT Upshot.

**Working title:** Stuck Over the Bay: What SFO's 2026 Landing Rules Did to Your Flight

**Research question:** How much did SFO's 2026 capacity cuts increase flight delays, how much of that came from the new FAA rule rather than from normal Bay Area fog, and who bore the cost (which airlines, which origin cities, which times of day)?

## Background and policy timeline

These dates define the policy periods used throughout the analysis. Verify exact dates against news sources before finalizing the article.

| Period | Dates | What changed |
| --- | --- | --- |
| Baseline | Before late March 2026 | Side-by-side landings allowed in clear weather. Max arrival rate about 54 per hour. |
| Ban + runway closure | Late March 2026 (about Mar 30) to Aug 11, 2026 | FAA banned side-by-side landings on runways 28L/28R. Runway 1R/19L closed for repaving the same day. Max arrival rate cut to 36 per hour. |
| Staggered approaches | Aug 12, 2026 onward | FAA allowed staggered parallel approaches. Max arrival rate raised to 40 per hour (42 planned by end of August). |
| Runway reopened | Early October 2026 (target Oct 3) | Runway 1R/19L back in service. Side-by-side landings still banned. |

Comparison baselines:
- The same calendar months in 2024 and 2025 at SFO.
- Oakland (OAK) and San Jose (SJC), which share Bay Area weather but were not affected by the rule.

## Deliverables and deadlines

- **Design review:** week 10 (week of Nov 30, 2026). Need working, rough versions of the main charts and interactions.
- **Final due:** Thursday Dec 10, 2026, 8:00pm.
  - A running version of the site (GitHub Pages link).
  - The code (this GitHub repo).
  - A 2 minute video with voiceover demoing the interactions and main findings.
- The article must have **at least three substantially different interactive charts** with accompanying journalistic text. A tooltip alone does not count as enough interaction.

## Data sources

### 1. BTS Reporting Carrier On-Time Performance (main dataset)
- Source: Bureau of Transportation Statistics, TranStats. One CSV per month, one row per flight.
- Monthly zip files can likely be downloaded with this URL pattern (verify it works):
  `https://transtats.bts.gov/PREZIP/On_Time_Reporting_Carrier_On_Time_Performance_1987_present_{YYYY}_{M}.zip`
- Range: January 2024 through the latest available month (August 2026 was released Oct 19, 2026; September and October may be out by now).
- Filter to flights where `Origin` or `Dest` is in {SFO, OAK, SJC}.
- Columns to keep:
  - `FlightDate`, `Reporting_Airline`, `Tail_Number`, `Flight_Number_Reporting_Airline`
  - `Origin`, `Dest`
  - `CRSDepTime`, `DepTime`, `DepDelay`, `CRSArrTime`, `ArrTime`, `ArrDelay`, `ArrDel15`
  - `Cancelled`, `CancellationCode`, `Diverted`
  - `CarrierDelay`, `WeatherDelay`, `NASDelay`, `SecurityDelay`, `LateAircraftDelay`
- Note: delay cause columns are only filled for flights delayed 15+ minutes.

### 2. Hourly weather (Iowa Environmental Mesonet ASOS archive)
- Stations: SFO, OAK, SJC.
- Fields of interest: visibility (`vsby`), cloud ceiling (lowest broken or overcast layer), wind speed and direction.
- Use these to label each hour as "low ceiling / fog" or "clear." Clear-weather hours are where the side-by-side ban matters most, since those landings were never allowed in bad weather.

## Repo structure

```
/
├── CLAUDE.md
├── README.md
├── scripts/            # Python data pipeline
│   ├── download_bts.py
│   ├── download_weather.py
│   ├── clean_flights.py
│   └── build_chart_data.py
├── data/
│   ├── raw/            # Original downloads. Gitignored.
│   └── processed/      # Small aggregated JSON/CSV used by the site. Committed.
└── site/               # The article (deployed to GitHub Pages)
    ├── index.html
    ├── style.css
    ├── js/
    │   ├── main.js
    │   ├── calendar.js
    │   ├── map.js
    │   └── causes.js
    └── data/           # Copies of processed files the site loads
```

## Tech stack

- **Data pipeline:** Python 3 with pandas. Scripts should be rerunnable from scratch.
- **Site:** plain HTML, CSS, and JavaScript with D3 v7 loaded from a CDN. No build step or framework unless clearly needed.
- **Map:** D3 with a US TopoJSON (us-atlas) and an Albers USA projection.
- **Scrollytelling (optional):** Scrollama, only if time allows.
- **Hosting:** GitHub Pages serving the `site/` folder (or a `docs/` folder if simpler).

## Data pipeline steps

1. Download monthly BTS zips into `data/raw/bts/` and weather CSVs into `data/raw/weather/`.
2. Filter to SFO, OAK, SJC flights and keep only the columns listed above. Save one combined cleaned file.
3. Add derived fields: policy period, scheduled hour of day, day of week, year, and a weather label joined by airport and scheduled hour.
4. Build small, chart-specific files in `data/processed/` (target under about 2 MB each so the site loads fast):
   - `daily_sfo.json`: per day and airport, average arrival delay, share of arrivals delayed 15+ minutes, cancellations, flight count.
   - `origin_delays.json`: per origin airport sending flights to SFO, per week or day, average departure delay and flight count, plus lat/lon.
   - `causes.json`: delay minutes by cause, split by airline, policy period, and weather label.

## Planned charts

1. **Calendar heatmap of daily SFO arrival delays.** Toggle between 2024, 2025, and 2026. Policy periods marked on the calendar. Brushing a date range updates a summary panel (on-time rate, average delay, cancellations).
2. **Map of airports sending flights to SFO.** Shows how SFO ground delays appear as departure delays in other cities. Time slider to animate over the period. Clicking an airport shows delays on its SFO-bound flights.
3. **Linked chart of delay causes.** Stacked or grouped bars by cause (airline, weather, air traffic system, late aircraft). Filters for airline, policy period, and fog versus clear. This chart carries the main finding: how much of the 2026 delay came from the rule rather than from weather.
4. **Stretch goal:** a "your flight" tool where readers pick a route and time of day and see their chance of a 30+ minute delay in each period.

## Article structure

1. **Intro.** Set the context and draw the reader in. Why should they care?
2. **Methodology and origin of interest.** How we became interested, where the data comes from, and how we cleaned it.
3. **Visual 1.** A short intro that poses the chart's question as its title (for example "Which players get an outsized share of Fox News' attention?"), then the visual, then key takeaways.
4. **Visual 2.** Same pattern.
5. **Visual 3.** Same pattern.
6. **Conclusion.**

Every toggle, filter, and highlighted statistic must serve that chart's question. Leave out features that do not add to the story.

## Working agreement

- Before implementing each visualization, we decide its focus and core message or takeaway together. Claude proposes options and waits for a decision before writing the chart code.

## Priorities

1. Data pipeline working end to end, with numbers sanity checked against BTS monthly summaries.
2. Calendar heatmap (simplest chart, shows the overall story). Needed for the design review.
3. Delay causes chart (main finding).
4. Map.
5. Article text, layout polish, and mobile check.
6. Stretch goal tool.

## Conventions

- Times in the BTS data are local times in hhmm format. Handle times like `2400` and missing values for cancelled flights.
- Use arrival delay (`ArrDelay`) for SFO arrivals and departure delay (`DepDelay`) for flights leaving other airports toward SFO.
- Treat negative delays (early flights) as 0 when averaging "delay minutes," but keep the raw values in the cleaned data.
- Label every chart axis with units and keep a consistent color for each policy period across all charts.
- Keep code simple and readable. Comment any non-obvious data decisions, since I need to explain them in the article and video.
- Before running a long download, tell me roughly how many files and how much data it will pull.
