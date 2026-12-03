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
//   onHandleDrag(which, md)  "start" or "end" and the month-day under that
//                         handle, sent while the reader drags a range handle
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
  const TOP = 30; // room above the first year for the range handle labels

  const fmtMD = d3.timeFormat("%m-%d");
  const fmtISO = d3.timeFormat("%Y-%m-%d");
  const parse = d3.timeParse("%Y-%m-%d");
  const dayOfWeek = (d) => (d.getDay() + 6) % 7; // Monday = 0
  const weekOfYear = (d) => d3.timeMonday.count(d3.timeYear(d), d);
  const cellX = (d) => LEFT + weekOfYear(d) * STEP;
  const cellY = (d) => MONTH_ROW + dayOfWeek(d) * STEP; // inside one year's group
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  let svg, hoverRing, handleLayer, callbacks, years;
  let dragging = false; // true while the reader drags a range handle

  // The range handles sit at one x position across all three years, so they
  // need one reference calendar to turn a date into an x position and back.
  // 2026 is used because it is the year the story is about. The squares of
  // other years can sit up to a few days off from the handle, but the dates
  // they highlight are always exact, and the handle label shows the date.
  const REF_YEAR = 2026;
  const refDays = d3.timeDays(new Date(REF_YEAR, 0, 1), new Date(REF_YEAR + 1, 0, 1));
  // A start handle sits at the left edge of its day, an end handle at the right
  // edge. Inside a week column, days are spread across the width in order.
  const edgeX = (d, which) =>
    cellX(d) + ((dayOfWeek(d) + (which === "end" ? 1 : 0)) / 7) * CELL;
  const refDate = (md) => new Date(REF_YEAR, +md.slice(0, 2) - 1, +md.slice(3, 5));
  const mdAtX = (x, which) =>
    fmtMD(d3.least(refDays, (d) => Math.abs(edgeX(d, which) - x)));

  // yearInfo: [{ year: 2024, note: "Runway 28L closed" }, ...]
  function init(container, yearInfo, cb) {
    years = yearInfo;
    callbacks = cb;
    svg = d3.select(container).append("svg")
      .attr("viewBox", `0 0 ${WIDTH} ${TOP + YEAR_H * years.length}`)
      .attr("class", "calendar-svg")
      .attr("role", "img")
      .attr("aria-label", "Calendars for 2024, 2025 and 2026 showing the share of late arrivals at SFO each day");

    const groups = svg.selectAll("g.year").data(years).join("g")
      .attr("class", "year")
      .attr("transform", (d, i) => `translate(0, ${TOP + i * YEAR_H})`);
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

    // Drawn last so the handles sit on top of the squares.
    handleLayer = svg.append("g").attr("class", "handles");

    // Hover. Listening on the whole svg (instead of each square) means the
    // tooltip doesn't flicker off when the pointer crosses the gaps.
    svg.on("pointermove", (event) => {
      if (dragging) return;
      const hit = dateAtPointer(event);
      if (hit) {
        hoverRing.attr("visibility", "visible")
          .attr("x", cellX(hit.date))
          .attr("y", TOP + hit.index * YEAR_H + cellY(hit.date));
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
    const index = Math.floor((py - TOP) / YEAR_H);
    if (index < 0 || index >= years.length) return null;
    const localY = py - TOP - index * YEAR_H - MONTH_ROW;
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
  // handles: the selection to show draggable handles for, or null for none.
  function render({ selection, colorScale, valueOf, events, handles }) {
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
    renderHandles(handles);
  }

  // Two vertical sticks across all three years that the reader drags to set
  // the start and end of their own range.
  function renderHandles(selection) {
    const data = selection
      ? [{ which: "start", md: selection.start }, { which: "end", md: selection.end }]
      : [];
    const lineTop = TOP - 8;
    const lineBottom = TOP + (years.length - 1) * YEAR_H + MONTH_ROW + GRID_H + 3;

    const drag = d3.drag()
      .on("start", () => { dragging = true; hideHover(); svg.classed("is-dragging", true); })
      .on("drag", (event, d) => {
        const [x] = d3.pointer(event.sourceEvent, svg.node());
        callbacks.onHandleDrag(d.which, mdAtX(x, d.which));
      })
      .on("end", () => { dragging = false; svg.classed("is-dragging", false); });

    const handles = handleLayer.selectAll("g.handle").data(data, (d) => d.which).join((enter) => {
      const h = enter.append("g").attr("class", (d) => `handle handle-${d.which}`);
      h.append("line").attr("class", "handle-line");
      h.append("rect").attr("class", "handle-grip");
      h.append("text").attr("class", "handle-label");
      // A wide invisible strip so the thin stick is easy to grab.
      h.append("rect").attr("class", "handle-hit");
      return h.call(drag);
    });

    handles.attr("transform", (d) => `translate(${edgeX(refDate(d.md), d.which)}, 0)`);
    handles.select(".handle-line")
      .attr("y1", lineTop).attr("y2", lineBottom);
    handles.select(".handle-grip")
      .attr("x", -5).attr("y", lineTop - 2).attr("width", 10).attr("height", 18).attr("rx", 3);
    // The start label sits left of its stick and the end label right of it,
    // so the two never overlap.
    handles.select(".handle-label")
      .attr("x", (d) => (d.which === "start" ? -9 : 9))
      .attr("y", 14)
      .attr("text-anchor", (d) => (d.which === "start" ? "end" : "start"))
      .text((d) => `${d.which === "start" ? "From" : "To"} ${d3.timeFormat("%b %-d")(refDate(d.md))}`);
    handles.select(".handle-hit")
      .attr("x", -12).attr("width", 24)
      .attr("y", 0).attr("height", lineBottom)
      .attr("fill", "transparent");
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
