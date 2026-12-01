// Visual 2: loads fog_days.json, keeps which years are showing, and connects
// the chart to the "Add 2026" button.
//
// Wrapped in a function so its names (state, ...) don't clash with main.js.
// In plain browser scripts, top-level names are shared by every file.
(function () {
  const STEPS = {
    2025: {
      years: [2025],
      text: "In 2025, the more fog, the more delays. Clear days were SFO's easy days.",
      button: "Add 2026",
    },
    2026: {
      years: [2025, 2026],
      text: "In 2026, the line is mostly flat. Fog or no fog, about half of arrivals were late.",
      button: "Show 2025 only",
    },
  };

  const state = { step: 2025 };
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

    FogDays.init(document.getElementById("fog-days"), days, { onHover: showDayTip });
    d3.select("#v2-step").on("click", () => {
      state.step = state.step === 2025 ? 2026 : 2025;
      update();
    });
    update();
  });

  function update() {
    const step = STEPS[state.step];
    FogDays.render({ years: step.years, color: COLORS.periods.ban_closure });
    d3.select("#v2-step").text(step.button).attr("aria-pressed", state.step === 2026);
    d3.select("#v2-step-text").text(step.text);
    d3.select("#v2-key-2025").style("background", COLORS.priorYear);
    d3.select("#v2-key-2026").style("background", COLORS.periods.ban_closure);
    d3.select("#v2-key-2026-item").classed("faded", state.step === 2025);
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
