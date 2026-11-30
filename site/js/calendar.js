// Calendar heatmap: 2024, 2025 and 2026 stacked, one square per day.
// In each year, columns are weeks (January on the left) and rows are days of
// the week (Monday on top). Stacking the years lines up the same months, so
// the reader can compare years without toggling.
//
// main.js owns the state and calls Calendar.render(...) when it changes.
// The calendar reports what the reader does through two callbacks:
//   onHover(date, event)  the day under the pointer, or null
//   onSelect(selection)   a month-day range like { start: "03-30", end: "08-11" },
//                         sent when the reader clicks a period bar
//
// A selection has no year on purpose. The same dates light up in all three
// years, which is what makes the comparison work.

const Calendar = (function () {
  const CELL = 13;
  const GAP = 2;
  const STEP = CELL + GAP;
  const LEFT = 118; // room for the year label
  const RIGHT = 8;
  const WEEKS = 54; // a year can touch 54 week columns
  const WIDTH = LEFT + WEEKS * STEP + RIGHT;
  const MONTH_ROW = 18; // month labels above each year
  const GRID_H = 7 * STEP;
  const EVENT_ROW = 44; // period bars and their labels below each year
  const YEAR_H = MONTH_ROW + GRID_H + EVENT_ROW;

  const fmtMD = d3.timeFormat("%m-%d");
  const fmtISO = d3.timeFormat("%Y-%m-%d");
  const parse = d3.timeParse("%Y-%m-%d");
  const dayOfWeek = (d) => (d.getDay() + 6) % 7; // Monday = 0
  const weekOfYear = (d) => d3.timeMonday.count(d3.timeYear(d), d);
  const cellX = (d) => LEFT + weekOfYear(d) * STEP;
  const cellY = (d) => MONTH_ROW + dayOfWeek(d) * STEP; // inside one year's group
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  let svg, hoverRing, callbacks, years;

  // yearInfo: [{ year: 2024, note: "Runway 28L closed" }, ...]
  function init(container, yearInfo, cb) {
    years = yearInfo;
    callbacks = cb;
    svg = d3.select(container).append("svg")
      .attr("viewBox", `0 0 ${WIDTH} ${YEAR_H * years.length}`)
      .attr("class", "calendar-svg")
      .attr("role", "img")
      .attr("aria-label", "Calendars for 2024, 2025 and 2026 showing the share of late arrivals at SFO each day");

    const groups = svg.selectAll("g.year").data(years).join("g")
      .attr("class", "year")
      .attr("transform", (d, i) => `translate(0, ${i * YEAR_H})`);
    groups.append("text").attr("class", "year-title")
      .attr("x", 0).attr("y", MONTH_ROW + 30)
      .text((d) => d.year);
    groups.append("text").attr("class", "year-note")
      .attr("x", 0).attr("y", MONTH_ROW + 50)
      .text((d) => d.note);
    groups.append("g").attr("class", "months");
    groups.append("g").attr("class", "cells");
    groups.append("g").attr("class", "events");

    hoverRing = svg.append("rect").attr("class", "hover-ring")
      .attr("width", CELL).attr("height", CELL).attr("rx", 2)
      .attr("visibility", "hidden");

    // Hover. Listening on the whole svg (instead of each square) means the
    // tooltip doesn't flicker off when the pointer crosses the gaps.
    svg.on("pointermove", (event) => {
      const hit = dateAtPointer(event);
      if (hit) {
        hoverRing.attr("visibility", "visible")
          .attr("x", cellX(hit.date))
          .attr("y", hit.index * YEAR_H + cellY(hit.date));
        callbacks.onHover(hit.date, event);
      } else {
        hideHover();
      }
    });
    svg.on("pointerleave", hideHover);
  }

  function hideHover() {
    hoverRing.attr("visibility", "hidden");
    callbacks.onHover(null);
  }

  // Turn a pointer position into { date, index } for the square under it,
  // or null when the pointer is outside the grid or on a day of another year.
  function dateAtPointer(event) {
    const [px, py] = d3.pointer(event, svg.node());
    const index = Math.floor(py / YEAR_H);
    if (index < 0 || index >= years.length) return null;
    const localY = py - index * YEAR_H - MONTH_ROW;
    const insideGrid = localY >= 0 && localY < GRID_H && px >= LEFT && px < LEFT + WEEKS * STEP;
    if (!insideGrid) return null;

    const col = clamp(Math.floor((px - LEFT) / STEP), 0, WEEKS - 1);
    const row = clamp(Math.floor(localY / STEP), 0, 6);
    const year = years[index].year;
    const firstMonday = d3.timeMonday.floor(new Date(year, 0, 1));
    const date = d3.timeDay.offset(firstMonday, col * 7 + row);
    if (date.getFullYear() !== year) return null;
    return { date, index };
  }

  function inSelection(d, selection) {
    if (!selection) return true;
    const md = fmtMD(d);
    return md >= selection.start && md <= selection.end;
  }

  // valueOf(date) returns the number to color by, or null when there is no data.
  // events: [{ id, label, start: "YYYY-MM-DD", end, color }], drawn under their year.
  function render({ selection, colorScale, valueOf, events }) {
    svg.selectAll("g.year").each(function (info) {
      const g = d3.select(this);
      const year = info.year;
      const days = d3.timeDays(new Date(year, 0, 1), new Date(year + 1, 0, 1));

      g.select("g.months").selectAll("text")
        .data(d3.timeMonths(new Date(year, 0, 1), new Date(year + 1, 0, 1)))
        .join("text")
        .attr("class", "axis-label")
        // Label the first column that is fully inside the month.
        .attr("x", (d) => cellX(dayOfWeek(d) === 0 ? d : d3.timeMonday.ceil(d)))
        .attr("y", MONTH_ROW - 6)
        .text(d3.timeFormat("%b"));

      g.select("g.cells").selectAll("rect").data(days, fmtISO).join("rect")
        .attr("class", "day")
        .attr("x", cellX)
        .attr("y", cellY)
        .attr("width", CELL)
        .attr("height", CELL)
        .attr("rx", 2)
        .attr("fill", (d) => {
          const v = valueOf(d);
          return v == null ? COLORS.empty : colorScale(v);
        })
        .classed("dimmed", (d) => !inSelection(d, selection));

      renderEvents(g.select("g.events"), events.filter((e) => e.start.startsWith(String(year))));
    });
  }

  // Colored bars under a year's calendar, each with a text label.
  // Clicking a bar selects its dates.
  function renderEvents(g, events) {
    const barY = MONTH_ROW + GRID_H + 6;
    const xStart = (e) => cellX(parse(e.start)) + (dayOfWeek(parse(e.start)) / 7) * CELL;
    const xEnd = (e) => cellX(parse(e.end)) + ((dayOfWeek(parse(e.end)) + 1) / 7) * CELL;
    // Short periods at the end of the calendar get their label on a second
    // line, aligned to the bar's right edge, so labels never overlap.
    const secondLine = (e) => e.id === "reopened";

    const groups = g.selectAll("g.event").data(events, (e) => e.id).join((enter) => {
      const eg = enter.append("g").attr("class", "event");
      eg.append("rect").attr("class", "event-bar");
      eg.append("rect").attr("class", "event-hit");
      eg.append("text").attr("class", "event-label");
      return eg;
    });
    groups.on("click", (event, e) => callbacks.onSelect({ start: e.start.slice(5), end: e.end.slice(5) }));
    groups.select(".event-bar")
      .attr("x", xStart)
      .attr("width", (e) => Math.max(3, xEnd(e) - xStart(e)))
      .attr("y", barY)
      .attr("height", 6)
      .attr("rx", 2)
      .attr("fill", (e) => e.color);
    // A taller invisible rectangle so the thin bar is easy to click.
    groups.select(".event-hit")
      .attr("x", (e) => xStart(e) - 4)
      .attr("width", (e) => Math.max(16, xEnd(e) - xStart(e) + 8))
      .attr("y", barY - 6)
      .attr("height", 38)
      .attr("fill", "transparent");
    groups.select(".event-label")
      .attr("x", (e) => (secondLine(e) ? xEnd(e) : xStart(e)))
      .attr("y", (e) => barY + 20 + (secondLine(e) ? 14 : 0))
      .attr("text-anchor", (e) => (secondLine(e) ? "end" : "start"))
      .text((e) => e.label);
  }

  return { init, render };
})();
