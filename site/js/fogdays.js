// Visual 2: same weather, different year.
//
// Each dot is one day at SFO between Mar 30 and Aug 11. Days are grouped into
// four columns by how much of that day's arrivals landed in fog or low clouds.
// In each column, 2025 days sit on the left (gray) and 2026 days on the right
// (period color). A line joins each year's median day across the columns:
// in 2025 it rises with fog, in 2026 it is flat.
//
// All 2025 days always show. The reader adds 2026 one column at a time by
// clicking the column, and clicking again removes it.
//
// This file only draws. visual2.js owns the data and which columns show 2026,
// and calls FogDays.render(...). It hears back through two callbacks:
//   onHover(day, event)   the day under the pointer, or null
//   onColumnClick(binId)  the reader clicked somewhere in a column

const FogDays = (function () {
  const W = 900;
  const H = 430;
  const M = { top: 44, right: 24, bottom: 70, left: 70 };
  const COL_TOP = M.top - 36; // columns reach up to hold the click hint
  const R = 4.5; // dot radius
  const BINS = [
    { id: "none", label: "No fog", sub: "0% of arrivals" },
    { id: "low", label: "A little fog", sub: "under 25%" },
    { id: "mid", label: "Some fog", sub: "25 to 50%" },
    { id: "high", label: "Mostly fog", sub: "over 50%" },
  ];
  // Where each year sits inside its column, as a share of the column width.
  const OFFSET = { 2025: -0.22, 2026: 0.22 };

  let svg, x, y, nodes, medians, callbacks;
  let hovered = null; // the column under the pointer
  let lastRender = null; // the arguments of the last render, to redraw on hover

  // Which column a day belongs to, from the share of its arrivals in fog (0 to 100).
  // These cut points match the table in the article text.
  function binOf(fog) {
    if (fog === 0) return "none";
    if (fog <= 25) return "low";
    if (fog <= 50) return "mid";
    return "high";
  }

  // days: [{ date, year, late, fog, arrivals }], late and fog in percent.
  function init(container, days, cb) {
    callbacks = cb;
    days = days.map((d) => ({ ...d, bin: binOf(d.fog) }));

    x = d3.scaleBand().domain(BINS.map((b) => b.id)).range([M.left, W - M.right]).paddingInner(0.1);
    const yMax = Math.max(80, Math.ceil(d3.max(days, (d) => d.late) / 10) * 10);
    y = d3.scaleLinear().domain([0, yMax]).range([H - M.bottom, M.top]);

    svg = d3.select(container).append("svg").attr("class", "v2-svg").attr("viewBox", `0 0 ${W} ${H}`);

    // Y gridlines and labels.
    const tick = svg.append("g").attr("class", "grid").selectAll("g").data(y.ticks(5)).join("g");
    tick.append("line").attr("x1", M.left).attr("x2", W - M.right).attr("y1", y).attr("y2", y);
    tick.append("text").attr("class", "axis-label").attr("x", M.left - 10).attr("y", (v) => y(v) + 4)
      .attr("text-anchor", "end").text((v) => `${v}%`);
    svg.append("text").attr("class", "axis-title")
      .attr("transform", `translate(16,${(M.top + H - M.bottom) / 2}) rotate(-90)`)
      .attr("text-anchor", "middle").text("Share of the day's arrivals 15+ minutes late");

    // Column labels and the x-axis title.
    const col = svg.append("g").selectAll("g").data(BINS).join("g")
      .attr("transform", (b) => `translate(${x(b.id) + x.bandwidth() / 2},${H - M.bottom + 22})`);
    col.append("text").attr("class", "bin-label").attr("text-anchor", "middle").text((b) => b.label);
    col.append("text").attr("class", "axis-label").attr("y", 15).attr("text-anchor", "middle").text((b) => b.sub);
    svg.append("text").attr("class", "axis-title").attr("x", (M.left + W - M.right) / 2).attr("y", H - 6)
      .attr("text-anchor", "middle").text("Share of the day's arrivals that landed in fog or low clouds");

    // Clickable column backgrounds, drawn first so they sit behind the dots.
    // Dashed lines between columns show where one ends and the next begins.
    const cols = svg.insert("g", ":first-child").attr("class", "columns");
    cols.selectAll("rect").data(BINS).join("rect")
      .attr("class", "col-bg")
      .attr("x", (b) => x(b.id))
      .attr("width", x.bandwidth())
      .attr("y", COL_TOP)
      .attr("height", H - M.bottom - COL_TOP)
      .attr("rx", 6);
    cols.selectAll("text").data(BINS).join("text")
      .attr("class", "col-hint")
      .attr("x", (b) => x(b.id) + x.bandwidth() / 2)
      .attr("y", COL_TOP + 17)
      .attr("text-anchor", "middle");
    const step = x.step();
    const dividers = BINS.slice(1).map((b) => x(b.id) - (step - x.bandwidth()) / 2);
    svg.append("g").attr("class", "col-dividers").selectAll("line").data(dividers).join("line")
      .attr("x1", (v) => v).attr("x2", (v) => v)
      .attr("y1", COL_TOP).attr("y2", H - M.bottom + 44);

    // One listener for the whole chart. It works out the column from the
    // pointer's x position, so clicks on dots and on column labels count too.
    const binAt = (event) => {
      const [px, py] = d3.pointer(event, svg.node());
      if (py < COL_TOP || py > H - M.bottom + 44) return null;
      const i = Math.floor((px - x.range()[0] + (step - x.bandwidth()) / 2) / step);
      return BINS[i] ? BINS[i].id : null;
    };
    svg.on("click", (event) => {
      const bin = binAt(event);
      if (bin) callbacks.onColumnClick(bin);
    });
    svg.on("pointermove.column", (event) => setHovered(binAt(event)));
    svg.on("pointerleave.column", () => setHovered(null));

    nodes = layout(days);
    medians = [2025, 2026].map((year) => ({
      year,
      points: BINS.map((b) => {
        const inBin = days.filter((d) => d.year === year && d.bin === b.id);
        return { bin: b.id, year, value: d3.median(inBin, (d) => d.late), n: inBin.length };
      }),
    }));

    svg.append("g").attr("class", "dots");
    svg.append("g").attr("class", "medians");
  }

  const center = (d) => x(d.bin) + x.bandwidth() / 2 + OFFSET[d.year] * x.bandwidth();

  // A beeswarm: pull each dot to its exact height and its column, and let
  // collisions push dots sideways. Height is held firmly, so y stays honest.
  function layout(days) {
    const out = days.map((d) => ({ ...d, x: center(d), y: y(d.late) }));
    d3.forceSimulation(out)
      .force("x", d3.forceX(center).strength(0.08))
      .force("y", d3.forceY((d) => y(d.late)).strength(1))
      .force("collide", d3.forceCollide(R + 0.7))
      .stop()
      .tick(240);
    return out;
  }

  function setHovered(bin) {
    if (bin === hovered) return;
    hovered = bin;
    svg.classed("is-pointing", Boolean(bin));
    syncColumns();
  }

  // Column backgrounds: tinted when 2026 is showing and highlighted under the
  // pointer. The hint at the top says what a click will do.
  function syncColumns() {
    if (!lastRender) return;
    const { with2026 } = lastRender;
    svg.selectAll("rect.col-bg")
      .classed("is-shown", (b) => with2026[b.id])
      .classed("is-hover", (b) => b.id === hovered);
    svg.selectAll("text.col-hint")
      .classed("is-hover", (b) => b.id === hovered)
      .text((b) => (with2026[b.id] ? "Click to remove 2026" : "Click to add 2026"));
  }

  // with2026: { none: true, low: false, ... }, which columns show 2026.
  // color: the 2026 period color.
  function render({ with2026, color }) {
    lastRender = { with2026 };
    syncColumns();
    const t = svg.transition().duration(600);
    // 2025 always shows. 2026 shows in the columns the reader turned on.
    const shown = (p) => p.year === 2025 || with2026[p.bin];
    const fill = (year) => (year === 2026 ? color : COLORS.priorYear);

    svg.select("g.dots").selectAll("circle").data(nodes, (d) => d.date).join("circle")
      .attr("class", "day-dot")
      .attr("cx", (d) => d.x)
      .attr("cy", (d) => d.y)
      .attr("fill", (d) => fill(d.year))
      .on("pointermove", (event, d) => shown(d) && callbacks.onHover(d, event))
      .on("pointerleave", () => callbacks.onHover(null))
      .style("pointer-events", (d) => (shown(d) ? null : "none"))
      .transition(t)
      .attr("r", (d) => (shown(d) ? R : 0))
      // Once 2026 is in a column, its 2025 dots step back so the new dots stand out.
      .attr("opacity", (d) => (!shown(d) ? 0 : with2026[d.bin] && d.year === 2025 ? 0.45 : 0.8));

    // The median line only joins columns that are showing side by side, so it
    // never jumps across a hidden column.
    const line = d3.line()
      .defined((p) => shown(p) && p.value != null)
      .x((p) => center(p)).y((p) => y(p.value));
    const g = svg.select("g.medians").selectAll("g.median").data(medians, (m) => m.year).join((enter) => {
      const m = enter.append("g").attr("class", "median");
      m.append("path").attr("class", "median-halo");
      m.append("path").attr("class", "median-line");
      return m;
    });
    g.select(".median-halo").attr("d", (m) => line(m.points));
    g.select(".median-line").attr("d", (m) => line(m.points))
      .attr("stroke", (m) => (m.year === 2026 ? color : "var(--ink-secondary)"));

    // A short bar and a label at each median.
    g.selectAll("line.median-tick").data((m) => m.points).join("line")
      .attr("class", "median-tick")
      .attr("x1", (p) => center(p) - 16).attr("x2", (p) => center(p) + 16)
      .attr("y1", (p) => y(p.value)).attr("y2", (p) => y(p.value))
      .attr("stroke", (p) => (p.year === 2026 ? color : "var(--ink-secondary)"))
      .transition(t).attr("opacity", (p) => (shown(p) ? 1 : 0));
    g.selectAll("text.median-label").data((m) => m.points).join("text")
      .attr("class", "median-label")
      .attr("x", (p) => center(p) + (p.year === 2026 ? 20 : -20))
      .attr("y", (p) => y(p.value) + 4)
      .attr("text-anchor", (p) => (p.year === 2026 ? "start" : "end"))
      .text((p) => `${Math.round(p.value)}%`)
      .transition(t).attr("opacity", (p) => (shown(p) ? 1 : 0));
  }

  // The background of one column, for the guided tour to spotlight.
  function columnNode(bin) {
    return svg.selectAll("rect.col-bg").filter((b) => b.id === bin).node();
  }

  return { init, render, columnNode };
})();
