// Visual 2: loads fog_days.json, keeps which columns show 2026, and connects
// the chart to the "Show all 2026" and "Reset to 2025 only" buttons.
//
// Wrapped in a function so its names (state, ...) don't clash with main.js.
// In plain browser scripts, top-level names are shared by every file.
(function () {
  const BIN_IDS = ["none", "low", "mid", "high"];
  // All 2025 days always show. These are the columns where the reader has
  // added 2026. The chart opens with none.
  const state = { with2026: Object.fromEntries(BIN_IDS.map((id) => [id, false])) };
  const parse = d3.timeParse("%Y-%m-%d");

  d3.json("data/fog_days.json").then((raw) => {
    const days = raw.rows.map((r) => {
      const d = Object.fromEntries(raw.columns.map((c, i) => [c, r[i]]));
      return {
        date: d.date,
        year: +d.date.slice(0, 4),
        arrivals: d.arrivals,
        late: (100 * d.late15) / d.arrivals,
        fog: (100 * d.fog_arrivals) / d.arrivals,
      };
    });

    FogDays.init(document.getElementById("fog-days"), days, {
      onHover: showDayTip,
      // Clicking a column adds its 2026 days, and clicking again removes them.
      onColumnClick: (bin) => {
        state.with2026[bin] = !state.with2026[bin];
        update();
      },
    });
    d3.select("#v2-show-all").on("click", () => setAll(true));
    d3.select("#v2-reset").on("click", () => setAll(false));
    setUpTour();
    update();
  });

  function setAll(on) {
    for (const id of BIN_IDS) state.with2026[id] = on;
    update();
  }

  function update() {
    FogDays.render({ with2026: state.with2026, color: COLORS.periods.ban_closure });
    const count = BIN_IDS.filter((id) => state.with2026[id]).length;
    // Each button is greyed out when clicking it would change nothing.
    d3.select("#v2-show-all").property("disabled", count === BIN_IDS.length);
    d3.select("#v2-reset").property("disabled", count === 0);

    d3.select("#v2-key-2025").style("background", COLORS.priorYear);
    d3.select("#v2-key-2026").style("background", COLORS.periods.ban_closure);
    d3.select("#v2-key-2026-item").classed("faded", count === 0);
  }

  // The guided tour of this chart (see js/tour.js).
  function setUpTour() {
    Tour.attach({
      card: document.querySelector("#visual-2 .chart-card"),
      button: document.getElementById("v2-tour-button"),
      steps: [
        {
          target: document.getElementById("fog-days"),
          title: "Every 2025 day",
          text: "Each dot is one day in 2025, grouped by how much of it was foggy. The line joins the typical day in each column. Hover over any dot to see that day.",
        },
        {
          target: FogDays.columnNode("none"),
          title: "Add 2026 to a column",
          text: "Click a column to add the 2026 days with the same weather. Click it again to remove them. Try \"No fog\" first.",
        },
        {
          target: document.getElementById("v2-buttons"),
          title: "Compare everything",
          text: "Show all of 2026 at once, or reset to 2025 only.",
        },
      ],
    });
  }

  // ---------------------------------------------------------------------------
  // Tooltip (same #tooltip element and look as visual 1)
  // ---------------------------------------------------------------------------

  const fmtLong = d3.timeFormat("%a, %b %-d, %Y");

  function showDayTip(d, event) {
    const tip = document.getElementById("tooltip");
    if (!d) { tip.hidden = true; return; }
    tip.replaceChildren();
    // textContent, never innerHTML, so data can't inject markup.
    const add = (cls, text) => {
      const div = document.createElement("div");
      div.className = cls;
      div.textContent = text;
      tip.appendChild(div);
    };
    add("tip-date", fmtLong(parse(d.date)));
    add("tip-value", `${Math.round(d.late)}%`);
    add("tip-label", "of arrivals 15+ min late");
    add("tip-row", `${Math.round(d.fog)}% of arrivals landed in fog or low clouds`);
    add("tip-row", `${d3.format(",")(d.arrivals)} arrivals`);

    tip.hidden = false;
    const pad = 14;
    const { width, height } = tip.getBoundingClientRect();
    let left = event.clientX + pad;
    let top = event.clientY + pad;
    if (left + width > window.innerWidth - 8) left = event.clientX - width - pad;
    if (top + height > window.innerHeight - 8) top = event.clientY - height - pad;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }
})();
