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
  // Which button is active: a 2026 period id, or "custom" for the reader's own dates.
  // Start on the ban + closure period, the heart of the story.
  mode: "ban_closure",
  // The dates highlighted on the calendar, as month-days, the same in every year.
  selection: { start: "03-30", end: "08-11" },
  // The reader's own range, remembered when they switch to a preset and back.
  custom: null,
};

let data; // daily_sfo.json
let byDate; // Map from "2026-04-15" to that day's SFO arrival totals
let events; // bars drawn under the calendars
let presets; // the period buttons
let lastDataDay; // last day of 2026 with flight data, as a month-day

d3.json("data/daily_sfo.json").then((raw) => {
  data = raw;
  // Turn each row (a plain list) into an object with named fields, keeping SFO only.
  byDate = new Map();
  for (const r of raw.rows) {
    const row = Object.fromEntries(raw.columns.map((c, i) => [c, r[i]]));
    if (row.airport === "SFO") byDate.set(row.date, row);
  }
  lastDataDay = d3.max([...byDate.keys()].filter((k) => k.startsWith("2026"))).slice(5);

  events = [
    ...raw.context_events.map((e) => ({ ...e, color: COLORS.context })),
    ...raw.periods
      .filter((p) => p.id !== "pre_ban")
      .map((p) => ({ ...p, color: COLORS.periods[p.id] })),
  ];

  Calendar.init(document.getElementById("calendar"), YEARS, {
    onHover: showTooltip,
    onSelect: selectRange,
    onHandleDrag: moveHandle,
  });
  buildPeriodButtons();
  buildComparison();
  update();
  setUpTour();
});

// The guided tour of this chart. It starts on its own the first time most of
// the chart is on screen, and the "How to use this chart" button replays it.
function setUpTour() {
  const steps = [
    {
      target: document.getElementById("period-buttons"),
      title: "Pick a date range",
      text: "Choose one of the two 2026 periods, or click \"Pick your own dates\" and drag the two handles on the calendar. The same dates light up in all three years.",
    },
    {
      target: document.getElementById("calendar"),
      title: "Hover any square",
      text: "Each square is one day, and darker means more late arrivals. Hover over a square to see that day's numbers.",
    },
    {
      target: document.getElementById("comparison-toggle"),
      title: "Compare your selection",
      text: "Open the details to compare the dates you picked in 2026, 2025 and 2024.",
    },
  ];
  document.getElementById("v1-tour-button").addEventListener("click", () => Tour.start(steps));

  const card = document.querySelector("#visual-1 .chart-card");
  const observer = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      observer.disconnect(); // only once per visit
      Tour.start(steps);
    }
    // Fire when the top of the chart reaches the middle of the window. (The
    // card can be taller than the window, so "half visible" may never happen.)
  }, { rootMargin: "0px 0px -50% 0px" });
  observer.observe(card);
}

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
// State changes
// ---------------------------------------------------------------------------

function choosePreset(p) {
  state.mode = p.id;
  if (p.id === "custom") {
    // Start the reader's own range from whatever was highlighted before,
    // so they can widen or narrow it from there.
    state.custom = state.custom || { ...state.selection };
    state.selection = state.custom;
  } else {
    state.selection = p.selection;
  }
  update();
}

// A click on a bar under the calendar. If its dates match a button, act like
// that button. Otherwise (for example the 2024 runway closure) treat the dates
// as the reader's own range.
function selectRange(selection) {
  const match = presets.find((p) => sameSelection(p.selection, selection));
  if (match) return choosePreset(match);
  state.custom = { ...selection };
  choosePreset(presets.find((p) => p.id === "custom"));
}

// A range handle moved. The start can't pass the end, and the end can't pass the start.
function moveHandle(which, md) {
  const s = { ...state.selection };
  if (which === "start") s.start = md < s.end ? md : s.end;
  else s.end = md > s.start ? md : s.start;
  state.custom = s;
  state.selection = s;
  update();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

// "03-30" to "Mar 30". 2024 is used because it is a leap year, so "02-29" works.
const niceMD = (md) => fmtNice(parse(`2024-${md}`));
const rangeText = (s) => `${niceMD(s.start)} to ${niceMD(s.end)}`;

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
    handles: state.mode === "custom" ? state.selection : null,
  });
  renderLegend(colorScale);
  syncPeriodButtons();
  renderComparison();
}

function buildPeriodButtons() {
  presets = [
    ...raw2026Periods().map((p) => ({
      id: p.id,
      label: p.label,
      color: COLORS.periods[p.id],
      selection: { start: p.start.slice(5), end: p.end.slice(5) },
    })),
    // The reader's own dates, set by dragging the handles on the calendar.
    { id: "custom", label: "Pick your own dates", color: null, selection: null },
  ];
  d3.select("#period-buttons").selectAll("button").data(presets).join((enter) => {
    const b = enter.append("button").attr("type", "button");
    b.append("span").attr("class", "chip-swatch");
    b.append("span").attr("class", "chip-label");
    b.append("span").attr("class", "chip-dates");
    return b;
  })
    .on("click", (event, p) => choosePreset(p))
    .call((b) => b.select(".chip-swatch")
      .style("background", (p) => p.color || "transparent")
      .style("display", (p) => (p.color ? null : "none")))
    .call((b) => b.select(".chip-label").text((p) => p.label));
}

// The two 2026 periods worth comparing. "Runway reopened" is only two days of data.
function raw2026Periods() {
  return data.periods.filter((p) => p.id === "ban_closure" || p.id === "staggered");
}

function sameSelection(a, b) {
  return Boolean(a && b && a.start === b.start && a.end === b.end);
}

function syncPeriodButtons() {
  d3.select("#period-buttons").selectAll("button")
    .classed("active", (p) => p.id === state.mode)
    .attr("aria-pressed", (p) => p.id === state.mode)
    .select(".chip-dates")
    .text((p) => {
      if (p.id !== "custom") return rangeText(p.selection);
      return state.custom ? rangeText(state.custom) : "Drag the handles";
    });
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

// The details panel under the calendar, closed by default. It compares the
// selected dates in 2026 with the same dates in 2025 and 2024, as small bars.
// It follows whatever is selected above: either 2026 period, or the reader's
// own dates. The button names the selection so the reader knows what opens.
const COMPARE_MEASURES = [
  { id: "late", label: "Arrivals 15+ minutes late",
    value: (s) => s.late, fmt: (s) => (s.late == null ? "No data" : `${Math.round(s.late)}%`) },
  { id: "delay", label: "Average delay per arrival",
    value: (s) => s.avgDelay, fmt: (s) => (s.avgDelay == null ? "No data" : `${Math.round(s.avgDelay)} min`) },
  { id: "bad", label: "Days when most arrivals were late",
    value: (s) => s.badDays, fmt: (s) => `${s.badDays} of ${s.days}` },
];

// 2024 is lighter than 2025 because it was not a normal year (runway 28L
// closed), which the note under the panel says.
const COMPARE_YEAR_COLOR = { 2025: COLORS.priorYear, 2024: "#c9cdd3" };
const COMPARE_YEARS = [2026, 2025, 2024];

// What is selected, for the panel title and the button.
function currentLabel() {
  const p = presets.find((x) => x.id === state.mode);
  return {
    title: state.mode === "custom" ? "Your dates" : p.label,
    dates: rangeText(state.selection),
    // The reader's own range has no policy color, so 2026 uses ink.
    color: p.color || COLORS.ink,
    swatch: p.color,
  };
}

// Build the empty structure once: a header and three measures with three bars each.
function buildComparison() {
  const col = d3.select("#comparison-grid").append("div").attr("class", "compare-col is-current");
  const head = col.append("div").attr("class", "compare-head");
  head.append("span").attr("class", "chip-swatch");
  head.append("span").attr("class", "compare-title");
  head.append("span").attr("class", "compare-dates");

  const measure = col.selectAll("div.compare-measure").data(COMPARE_MEASURES)
    .join("div").attr("class", "compare-measure");
  measure.append("div").attr("class", "compare-label").text((m) => m.label);
  const row = measure.selectAll("div.bar-row").data(COMPARE_YEARS)
    .join("div").attr("class", "bar-row")
    .classed("is-2026", (y) => y === 2026);
  row.append("span").attr("class", "bar-year").text((y) => y);
  row.append("div").attr("class", "bar-track")
    .append("div").attr("class", "bar-fill").style("width", "0%");
  row.append("span").attr("class", "bar-value");

  d3.select("#comparison-toggle").on("click", function () {
    setComparisonOpen(this.getAttribute("aria-expanded") !== "true");
  });
}

// Fill the panel and the button for the current selection.
function renderComparison() {
  const label = currentLabel();
  const stats = new Map(COMPARE_YEARS.map((y) => [y, rangeStats(y, state.selection)]));

  d3.select("#comparison-toggle-period").text(`${label.title}, ${label.dates}`);
  d3.select("#comparison-toggle-swatch")
    .style("background", label.swatch || "transparent")
    .style("display", label.swatch ? null : "none");

  const head = d3.select("#comparison-grid .compare-head");
  head.select(".chip-swatch")
    .style("background", label.swatch || "transparent")
    .style("display", label.swatch ? null : "none");
  head.select(".compare-title").text(label.title);
  head.select(".compare-dates").text(label.dates);

  const open = d3.select("#comparison-toggle").attr("aria-expanded") === "true";
  d3.selectAll("#comparison-grid .compare-measure").each(function (m) {
    // One scale per measure, shared by the three years, so bar lengths compare fairly.
    const max = d3.max(COMPARE_YEARS, (y) => m.value(stats.get(y))) || 1;
    const rows = d3.select(this).selectAll("div.bar-row");
    rows.select(".bar-value").text((y) => m.fmt(stats.get(y)));
    rows.select(".bar-fill")
      .style("background", (y) => (y === 2026 ? label.color : COMPARE_YEAR_COLOR[y]))
      .datum((y) => (100 * (m.value(stats.get(y)) || 0)) / max)
      .interrupt()
      .transition()
      .duration(open ? 200 : 0)
      .style("width", (w) => (open ? `${w}%` : "0%"));
  });

  // Flight data for 2026 stops partway through the year. Say so when the
  // selection runs past it, since 2026 then covers fewer days than other years.
  d3.select("#comparison-data-note")
    .property("hidden", state.selection.end <= lastDataDay)
    .text(`The flight data for 2026 runs through ${niceMD(lastDataDay)}, so 2026 covers fewer days here.`);
}

function setComparisonOpen(open) {
  d3.select("#comparison-toggle").attr("aria-expanded", open);
  d3.select("#comparison-toggle-text").text(open
    ? "Hide the details for"
    : "See the changes in detail for");
  d3.select("#comparison-panel").property("hidden", !open);
  // Grow the bars from zero each time the panel opens, a few at a time.
  d3.selectAll("#comparison-grid .bar-fill")
    .interrupt()
    .style("width", "0%")
    .transition()
    .delay((d, i) => (open ? 120 + i * 25 : 0))
    .duration(open ? 600 : 0)
    .ease(d3.easeCubicOut)
    .style("width", (w) => (open ? `${w}%` : "0%"));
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
