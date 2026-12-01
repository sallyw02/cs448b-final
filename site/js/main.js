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
  buildComparison(); // fixed numbers, drawn once, hidden until the reader opens them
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
  syncComparison();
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

// Two selections match if both are "whole year" (null) or have the same dates.
function sameSelection(a, b) {
  return (a === null && b === null) || Boolean(a && b && a.start === b.start && a.end === b.end);
}

function syncPeriodButtons() {
  d3.select("#period-buttons").selectAll("button")
    .classed("active", (p) => sameSelection(p.selection, state.selection))
    .attr("aria-pressed", (p) => sameSelection(p.selection, state.selection));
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

// The comparison panel under the calendar, closed by default. It compares the
// two 2026 periods with the same dates in 2025 and 2024, as small bars.
// The numbers are fixed. Only two things move: the bars grow in when the
// reader opens the panel, and the column for the period selected on the
// calendar is highlighted (see syncComparison).
const COMPARE_MEASURES = [
  { id: "late", label: "Arrivals 15+ minutes late",
    value: (s) => s.late, fmt: (s) => `${Math.round(s.late)}%` },
  { id: "delay", label: "Average delay per arrival",
    value: (s) => s.avgDelay, fmt: (s) => `${Math.round(s.avgDelay)} min` },
  { id: "bad", label: "Days when most arrivals were late",
    value: (s) => s.badDays, fmt: (s) => `${s.badDays} of ${s.days}` },
];

// 2026 bars use the period color. 2024 is lighter than 2025 because it was
// not a normal year (runway 28L closed), which the note under the panel says.
const COMPARE_YEAR_COLOR = { 2025: COLORS.priorYear, 2024: "#c9cdd3" };

function buildComparison() {
  const years = YEARS.map((y) => y.year).reverse(); // 2026, 2025, 2024
  const periods = raw2026Periods().map((p) => {
    const selection = { start: p.start.slice(5), end: p.end.slice(5) };
    return { ...p, selection, stats: new Map(years.map((y) => [y, rangeStats(y, selection)])) };
  });

  // One scale per measure, shared by both columns, so bar lengths compare fairly.
  const maxOf = new Map(COMPARE_MEASURES.map((m) => [
    m.id, d3.max(periods.flatMap((p) => years.map((y) => m.value(p.stats.get(y))))),
  ]));

  const col = d3.select("#comparison-grid").selectAll("div.compare-col").data(periods).join("div")
    .attr("class", "compare-col");

  const head = col.append("div").attr("class", "compare-head");
  head.append("span").attr("class", "chip-swatch").style("background", (p) => COLORS.periods[p.id]);
  head.append("span").attr("class", "compare-title").text((p) => p.label);
  head.append("span").attr("class", "compare-dates")
    .text((p) => `${fmtNice(parse(p.start))} to ${fmtNice(parse(p.end))}`);

  const measure = col.selectAll("div.compare-measure")
    .data((p) => COMPARE_MEASURES.map((m) => ({ p, m })))
    .join("div").attr("class", "compare-measure");
  measure.append("div").attr("class", "compare-label").text(({ m }) => m.label);

  const row = measure.selectAll("div.bar-row")
    .data(({ p, m }) => years.map((year) => {
      const s = p.stats.get(year);
      return {
        year,
        text: m.fmt(s),
        width: (100 * m.value(s)) / maxOf.get(m.id),
        color: year === 2026 ? COLORS.periods[p.id] : COMPARE_YEAR_COLOR[year],
      };
    }))
    .join("div").attr("class", "bar-row")
    .classed("is-2026", (d) => d.year === 2026);
  row.append("span").attr("class", "bar-year").text((d) => d.year);
  row.append("div").attr("class", "bar-track")
    .append("div").attr("class", "bar-fill")
    .style("background", (d) => d.color)
    .style("width", "0%");
  row.append("span").attr("class", "bar-value").text((d) => d.text);

  d3.select("#comparison-toggle").on("click", function () {
    setComparisonOpen(this.getAttribute("aria-expanded") !== "true");
  });
}

function setComparisonOpen(open) {
  d3.select("#comparison-toggle").attr("aria-expanded", open);
  d3.select("#comparison-toggle-text").text(open
    ? "Hide the details"
    : "Show the details: 2026 vs. the same dates in 2025 and 2024");
  d3.select("#comparison-panel").property("hidden", !open);
  // Grow the bars from zero each time the panel opens, a few at a time.
  d3.selectAll("#comparison-grid .bar-fill")
    .interrupt()
    .style("width", "0%")
    .transition()
    .delay((d, i) => (open ? 120 + i * 25 : 0))
    .duration(open ? 600 : 0)
    .ease(d3.easeCubicOut)
    .style("width", (d) => (open ? `${d.width}%` : "0%"));
}

// Highlight the column for whichever 2026 period is selected on the calendar.
// With "Whole year" or a 2024 bar selected, neither column is highlighted.
function syncComparison() {
  const current = (p) => sameSelection(p.selection, state.selection);
  const any = raw2026Periods().some((p) => sameSelection(
    { start: p.start.slice(5), end: p.end.slice(5) }, state.selection));
  d3.select("#comparison-grid").selectAll("div.compare-col")
    .classed("is-current", current)
    .classed("is-dimmed", (p) => any && !current(p));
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
