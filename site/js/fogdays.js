// Visual 2: same weather, different year.
//
// Each dot is one day at SFO between Mar 30 and Aug 11. Days are grouped into
// four columns by how much of that day's arrivals landed in fog or low clouds.
// In each column, 2025 days sit on the left (gray) and 2026 days on the right
// (period color). A line joins each year's median day across the columns:
// in 2025 it rises with fog, in 2026 it is flat.
//
// This file only draws. visual2.js owns the data and which years are showing,
// and calls FogDays.render(...). It hears back through one callback:
//   onHover(day, event)   the day under the pointer, or null

const FogDays = (function () {
  const W = 900;
  const H = 430;
  const M = { top: 28, right: 24, bottom: 70, left: 70 };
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

  // years: which years are showing, e.g. [2025] or [2025, 2026].
  // color: the 2026 period color.
  function render({ years, color }) {
    const t = svg.transition().duration(600);
    const shown = (year) => years.includes(year);
    const both = years.length > 1;
    const fill = (year) => (year === 2026 ? color : COLORS.priorYear);

    svg.select("g.dots").selectAll("circle").data(nodes, (d) => d.date).join("circle")
      .attr("class", "day-dot")
      .attr("cx", (d) => d.x)
      .attr("cy", (d) => d.y)
      .attr("fill", (d) => fill(d.year))
      .on("pointermove", (event, d) => shown(d.year) && callbacks.onHover(d, event))
      .on("pointerleave", () => callbacks.onHover(null))
      .style("pointer-events", (d) => (shown(d.year) ? null : "none"))
      .transition(t)
      .attr("r", (d) => (shown(d.year) ? R : 0))
      // Once 2026 is in, 2025 steps back so the new dots stand out.
      .attr("opacity", (d) => (!shown(d.year) ? 0 : both && d.year === 2025 ? 0.45 : 0.8));

    const line = d3.line().x((p) => center(p)).y((p) => y(p.value));
    const g = svg.select("g.medians").selectAll("g.median").data(medians, (m) => m.year).join((enter) => {
      const m = enter.append("g").attr("class", "median");
      m.append("path").attr("class", "median-halo");
      m.append("path").attr("class", "median-line");
      return m;
    });
    g.select(".median-halo").attr("d", (m) => line(m.points));
    g.select(".median-line").attr("d", (m) => line(m.points))
      .attr("stroke", (m) => (m.year === 2026 ? color : "var(--ink-secondary)"));
    g.transition(t).attr("opacity", (m) => (shown(m.year) ? 1 : 0));

    // A short bar and a label at each median.
    g.selectAll("line.median-tick").data((m) => m.points).join("line")
      .attr("class", "median-tick")
      .attr("x1", (p) => center(p) - 16).attr("x2", (p) => center(p) + 16)
      .attr("y1", (p) => y(p.value)).attr("y2", (p) => y(p.value))
      .attr("stroke", (p) => (p.year === 2026 ? color : "var(--ink-secondary)"));
    g.selectAll("text.median-label").data((m) => m.points).join("text")
      .attr("class", "median-label")
      .attr("x", (p) => center(p) + (p.year === 2026 ? 20 : -20))
      .attr("y", (p) => y(p.value) + 4)
      .attr("text-anchor", (p) => (p.year === 2026 ? "start" : "end"))
      .text((p) => `${Math.round(p.value)}%`);
  }

  return { init, render };
})();
