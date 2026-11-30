// Loads the data, keeps the page state, and connects the period buttons,
// the calendar and the comparison panel for visual 1.

const YEARS = [
  { year: 2024, note: "Runway 28L closed" },
  { year: 2025, note: "A normal year" },
  { year: 2026, note: "Landing ban" },
];

// The calendar colors each day by the share of arrivals 15+ minutes late.
// Values above 60% get the darkest color.
const LATE_MAX = 60;

// A "bad day" is one where most arrivals were late.
const BAD_DAY_SHARE = 0.5;

const fmtISO = d3.timeFormat("%Y-%m-%d");
const fmtMD = d3.timeFormat("%m-%d");
const fmtNice = d3.timeFormat("%b %-d");
const fmtLong = d3.timeFormat("%a, %b %-d, %Y");
const parse = d3.timeParse("%Y-%m-%d");

const state = {
  // Start on the ban + closure period, the heart of the story.
  // null would mean "whole year, no dates highlighted".
  selection: { start: "03-30", end: "08-11" },
};

let data; // daily_sfo.json
let byDate; // Map from "2026-04-15" to that day's SFO arrival totals
let events; // bars drawn under the calendars

d3.json("data/daily_sfo.json").then((raw) => {
  data = raw;
  // Turn each row (a plain list) into an object with named fields, keeping SFO only.
  byDate = new Map();
  for (const r of raw.rows) {
    const row = Object.fromEntries(raw.columns.map((c, i) => [c, r[i]]));
    if (row.airport === "SFO") byDate.set(row.date, row);
  }

  events = [
    ...raw.context_events.map((e) => ({ ...e, color: COLORS.context })),
    ...raw.periods
      .filter((p) => p.id !== "pre_ban")
      .map((p) => ({ ...p, color: COLORS.periods[p.id] })),
  ];

  Calendar.init(document.getElementById("calendar"), YEARS, {
    onHover: showTooltip,
    onSelect: (selection) => { state.selection = selection; update(); },
  });
  buildPeriodButtons();
  renderSummaryTable(); // fixed numbers, drawn once
  update();
});

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

function lateShare(t) {
  return t.completed ? t.late15 / t.completed : null;
}

// Add up every day of `year` whose month-day falls inside the selection.
// We add totals first and divide at the end, so busy days count more than quiet ones.
function rangeStats(year, selection) {
  let completed = 0, late15 = 0, delaySum = 0, days = 0, badDays = 0;
  for (const d of d3.timeDays(new Date(year, 0, 1), new Date(year + 1, 0, 1))) {
    const md = fmtMD(d);
    if (selection && (md < selection.start || md > selection.end)) continue;
    const t = byDate.get(fmtISO(d));
    if (!t || !t.completed) continue;
    completed += t.completed;
    late15 += t.late15;
    delaySum += t.delay_min_sum;
    days += 1;
    if (lateShare(t) > BAD_DAY_SHARE) badDays += 1;
  }
  return {
    year,
    days,
    late: completed ? (100 * late15) / completed : null,
    avgDelay: completed ? delaySum / completed : null,
    badDays,
  };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function update() {
  const colorScale = d3.scaleSequential(d3.interpolateRgbBasis(COLORS.delayRamp))
    .domain([0, LATE_MAX])
    .clamp(true);

  Calendar.render({
    selection: state.selection,
    colorScale,
    events,
    valueOf: (d) => {
      const t = byDate.get(fmtISO(d));
      return t && t.completed ? 100 * lateShare(t) : null;
    },
  });
  renderLegend(colorScale);
  syncPeriodButtons();
}

function buildPeriodButtons() {
  const presets = [
    ...raw2026Periods().map((p) => ({
      label: p.label,
      dates: `${fmtNice(parse(p.start))} to ${fmtNice(parse(p.end))}`,
      color: COLORS.periods[p.id],
      selection: { start: p.start.slice(5), end: p.end.slice(5) },
    })),
    { label: "Whole year", dates: "Jan 1 to Dec 31", color: null, selection: null },
  ];
  d3.select("#period-buttons").selectAll("button").data(presets).join((enter) => {
    const b = enter.append("button").attr("type", "button");
    b.append("span").attr("class", "chip-swatch");
    b.append("span").attr("class", "chip-label");
    b.append("span").attr("class", "chip-dates");
    return b;
  })
    .on("click", (event, p) => { state.selection = p.selection; update(); })
    .call((b) => b.select(".chip-swatch")
      .style("background", (p) => p.color || "transparent")
      .style("display", (p) => (p.color ? null : "none")))
    .call((b) => b.select(".chip-label").text((p) => p.label))
    .call((b) => b.select(".chip-dates").text((p) => p.dates));
}

// The two 2026 periods worth comparing. "Runway reopened" is only two days of data.
function raw2026Periods() {
  return data.periods.filter((p) => p.id === "ban_closure" || p.id === "staggered");
}

function syncPeriodButtons() {
  const same = (a, b) => (a === null && b === null) || (a && b && a.start === b.start && a.end === b.end);
  d3.select("#period-buttons").selectAll("button")
    .classed("active", (p) => same(p.selection, state.selection))
    .attr("aria-pressed", (p) => same(p.selection, state.selection));
}

function renderLegend(colorScale) {
  const width = 260;
  const svg = d3.select("#legend").selectAll("svg").data([null]).join("svg")
    .attr("viewBox", `0 0 ${width + 34} 34`)
    .attr("width", width + 34)
    .attr("height", 34);

  const gradient = svg.selectAll("defs").data([null]).join("defs")
    .selectAll("linearGradient").data([null]).join("linearGradient")
    .attr("id", "legend-gradient");
  gradient.selectAll("stop").data(d3.range(0, 1.001, 0.1)).join("stop")
    .attr("offset", (t) => `${t * 100}%`)
    .attr("stop-color", (t) => colorScale(t * LATE_MAX));

  svg.selectAll("rect.bar").data([null]).join("rect")
    .attr("class", "bar")
    .attr("x", 10).attr("y", 2).attr("width", width).attr("height", 10).attr("rx", 2)
    .attr("fill", "url(#legend-gradient)");

  const x = d3.scaleLinear().domain([0, LATE_MAX]).range([10, 10 + width]);
  svg.selectAll("text.tick").data([0, 20, 40, 60]).join("text")
    .attr("class", "tick axis-label")
    .attr("x", x)
    .attr("y", 28)
    .attr("text-anchor", "middle")
    .text((v) => (v === LATE_MAX ? "60%+" : `${v}%`));
}

// The summary table under the calendar. It compares the two 2026 periods with
// the same dates in 2025 and 2024. It is drawn once and does not react to the
// calendar, so the headline numbers stay put while the reader explores.
function renderSummaryTable() {
  const pct = (v) => `${Math.round(v)}%`;
  const measures = [
    { label: "Arrivals 15+ minutes late", fmt: (s) => pct(s.late) },
    { label: "Average delay per arrival", fmt: (s) => `${Math.round(s.avgDelay)} min` },
    { label: "Days when most arrivals were late", fmt: (s) => `${s.badDays} of ${s.days}` },
  ];
  const yearsNewestFirst = YEARS.map((y) => y.year).reverse(); // 2026, 2025, 2024

  const table = d3.select("#summary-table");
  const headRow = table.select("thead").selectAll("tr").data([null]).join("tr");
  headRow.selectAll("th").data(["", ...yearsNewestFirst]).join("th")
    .attr("scope", "col")
    .classed("highlight", (y) => y === 2026)
    .text((y) => y);

  // One group of rows per 2026 period: a heading row, then one row per measure.
  const groups = table.selectAll("tbody").data(raw2026Periods()).join("tbody");
  groups.each(function (p) {
    const sel = { start: p.start.slice(5), end: p.end.slice(5) };
    const stats = new Map(yearsNewestFirst.map((y) => [y, rangeStats(y, sel)]));
    const tbody = d3.select(this);
    tbody.selectAll("*").remove();

    const head = tbody.append("tr").attr("class", "period-row")
      .append("th").attr("scope", "colgroup").attr("colspan", yearsNewestFirst.length + 1);
    head.append("span").attr("class", "chip-swatch").style("background", COLORS.periods[p.id]);
    head.append("span").text(p.label);
    head.append("span").attr("class", "period-dates")
      .text(`${fmtNice(parse(p.start))} to ${fmtNice(parse(p.end))}`);

    for (const m of measures) {
      const row = tbody.append("tr");
      row.append("th").attr("scope", "row").text(m.label);
      for (const y of yearsNewestFirst) {
        row.append("td").classed("highlight", y === 2026).text(m.fmt(stats.get(y)));
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

function eventOn(date) {
  const iso = fmtISO(date);
  return events.find((e) => iso >= e.start && iso <= e.end);
}

function showTooltip(date, event) {
  const tip = document.getElementById("tooltip");
  if (!date) { tip.hidden = true; return; }
  const t = byDate.get(fmtISO(date));

  // Build the tooltip with textContent, never innerHTML, so data can't inject markup.
  tip.replaceChildren();
  const add = (cls, text) => {
    const div = document.createElement("div");
    div.className = cls;
    div.textContent = text;
    tip.appendChild(div);
  };
  add("tip-date", fmtLong(date));
  if (!t || !t.completed) {
    add("tip-value", "No data yet");
  } else {
    add("tip-value", `${Math.round(100 * lateShare(t))}%`);
    add("tip-label", "of arrivals 15+ min late");
    add("tip-row", `Average delay ${Math.round(t.delay_min_sum / t.completed)} min`);
    add("tip-row", `${d3.format(",")(t.flights)} scheduled arrivals`);
    const e = eventOn(date);
    if (e) add("tip-event", e.label);
  }

  tip.hidden = false;
  // Keep the tooltip inside the window.
  const pad = 14;
  const { width, height } = tip.getBoundingClientRect();
  let left = event.clientX + pad;
  let top = event.clientY + pad;
  if (left + width > window.innerWidth - 8) left = event.clientX - width - pad;
  if (top + height > window.innerHeight - 8) top = event.clientY - height - pad;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}
