// Visual 3: loads origin_delays.json and the U.S. map, keeps which city is
// selected, and connects the map, the color strip legend, the "find your
// city" menu, the zoom buttons and the details popup.
//
// The popup opens when the reader hovers a city (or taps it on a phone). It
// compares the city's SFO flights with its Oakland and San Jose flights,
// which share SFO's weather but not its new rule.
//
// Wrapped in a function so its names don't clash with the other chart files.
(function () {
  // Color bins for added delay, in minutes. Cities whose delay did not grow
  // are gray, so readers do not confuse "a bit better" with "a bit worse".
  const BINS = [0, 5, 10, 15, 20]; // lower edges of the blue bins
  const ramp = d3.interpolateRgbBasis(COLORS.delayRamp);
  const BLUES = BINS.map((_, i) => ramp((i + 0.5) / BINS.length));
  const NO_INCREASE = "#c9cdd3";
  const color = d3.scaleThreshold().domain(BINS).range([NO_INCREASE, ...BLUES]);

  // One entry per color step, for the legend strip.
  const STEPS = [
    { color: NO_INCREASE, label: "No increase", test: (v) => v < 0 },
    ...BLUES.map((c, i) => ({
      color: c,
      label: i < BINS.length - 1 ? `${BINS[i]} to ${BINS[i + 1]} min more` : `${BINS[i]}+ min more`,
      test: (v) => v >= BINS[i] && (i === BINS.length - 1 || v < BINS[i + 1]),
    })),
  ];

  // Cities named on the map. These are the ones the article text talks about.
  const LABELLED = ["BUR", "SLC", "SEA", "DEN", "HNL", "JFK"];

  // selected: the city whose popup is showing. pinned: true when it was
  // picked from the menu or clicked, so it stays open after the pointer leaves.
  // step: the color step under the pointer, previewed while hovering.
  // chosen: the color steps the reader clicked, kept after the pointer leaves.
  // oaksjcOnly: true to keep only cities that also fly to Oakland or San Jose.
  const state = { selected: null, pinned: false, step: null, chosen: new Set(), oaksjcOnly: false };
  let list, byCode;

  const fmt1 = d3.format(".1f");
  const fmtInt = d3.format(",");
  const signed = (v) => (v > 0 ? `+${fmt1(v)}` : v < 0 ? `−${fmt1(-v)}` : "0.0");

  Promise.all([
    d3.json("data/origin_delays.json"),
    d3.json("https://cdn.jsdelivr.net/npm/us-atlas@3/states-albers-10m.json"),
  ]).then(([raw, states]) => {
    list = raw.airports.map((a) => ({
      ...a,
      change: a.sfo_delay_2026 - a.sfo_delay_2025,
      hasComparison: a.oaksjc_delay_2025 !== null,
    }));
    byCode = new Map(list.map((c) => [c.code, c]));

    buildCityMenu();
    CityMap.init(document.getElementById("city-map"), states, list, {
      // Hovering a city opens its popup. Leaving closes it, unless it is pinned.
      onHover: (c) => {
        d3.select("#city-map").classed("is-over-city", Boolean(c));
        if (c && c.code !== state.selected) select(c.code, false);
        else if (!c && state.selected && !state.pinned) select(null, false);
      },
      // A click or tap pins the popup open (phones have no hover). Clicking
      // an empty spot closes it.
      onSelect: (c) => select(c ? c.code : null, Boolean(c)),
      onMove: placePopup,
    });
    buildLegend(); // after the map, because hovering the legend redraws it
    d3.select("#v3-oaksjc").on("click", () => {
      state.oaksjcOnly = !state.oaksjcOnly;
      update();
    });
    setUpTour();
    d3.select("#v3-zoom-in").on("click", () => CityMap.zoomBy(2, state.selected));
    d3.select("#v3-zoom-out").on("click", () => CityMap.zoomBy(0.5, state.selected));
    d3.select("#v3-zoom-reset").on("click", () => CityMap.resetZoom());
    d3.select(document).on("keydown.v3", (event) => {
      if (event.key === "Escape" && state.selected) select(null, false);
    });
    update();
  });

  function select(code, pinned) {
    state.selected = code;
    state.pinned = pinned;
    update();
  }

  // Which cities stay bright, or null when no filter is on and all are bright.
  // A hovered color step previews on its own. Otherwise a city must be in one
  // of the clicked steps (if any) and, with the button on, fly to OAK or SJC.
  function highlightTest() {
    const steps = state.step ? [state.step] : [...state.chosen];
    if (!steps.length && !state.oaksjcOnly) return null;
    return (c) => (!steps.length || steps.some((s) => s.test(c.change)))
      && (!state.oaksjcOnly || c.hasComparison);
  }

  function update() {
    const highlight = highlightTest();
    CityMap.render({
      colorOf: (c) => color(c.change),
      selected: state.selected,
      labelled: LABELLED,
      highlight,
    });
    syncLegend(highlight);
    d3.select("#v3-oaksjc")
      .classed("is-on", state.oaksjcOnly)
      .attr("aria-pressed", state.oaksjcOnly);
    d3.select("#v3-city-select").property("value", state.selected ?? "");
    renderPopup(state.selected ? byCode.get(state.selected) : null);
  }

  // ---------------------------------------------------------------------------
  // Legend: one strip of color steps, from least to most added delay.
  // Hovering a step previews its cities. Clicking keeps it selected, and
  // several steps can be selected at once. Clicking again clears it.
  // ---------------------------------------------------------------------------

  function buildLegend() {
    d3.select("#v3-strip").selectAll("button").data(STEPS).join("button")
      .attr("type", "button")
      .attr("class", "v3-strip-step")
      .attr("aria-label", (s) => s.label)
      .style("background", (s) => s.color)
      .on("pointerenter focus", (event, s) => { state.step = s; update(); })
      .on("pointerleave blur", () => { state.step = null; update(); })
      .on("click", (event, s) => {
        if (state.chosen.has(s)) state.chosen.delete(s);
        else state.chosen.add(s);
        update();
      });
  }

  function syncLegend(highlight) {
    d3.select("#v3-strip").selectAll("button")
      .classed("is-chosen", (s) => state.chosen.has(s))
      .attr("aria-pressed", (s) => state.chosen.has(s));
    const count = highlight ? list.filter(highlight).length : list.length;
    const n = state.chosen.size;
    d3.select("#v3-legend-readout").text(
      state.step ? `${state.step.label} · ${count} cities`
        : n ? `${n} ${n === 1 ? "range" : "ranges"} selected · ${count} cities`
          : state.oaksjcOnly ? `${count} cities`
            : "Hover or click the colors");
  }

  // ---------------------------------------------------------------------------
  // Guided tour of this chart (see js/tour.js).
  // ---------------------------------------------------------------------------

  function setUpTour() {
    Tour.attach({
      card: document.querySelector("#visual-3 .chart-card"),
      button: document.getElementById("v3-tour-button"),
      steps: [
        {
          target: document.getElementById("v3-key"),
          title: "How much later did flights leave?",
          text: "Each color is how many more minutes a city's SFO flights waited in 2026, from least to most. Hover a color to spot those cities, and click to keep it selected.",
        },
        {
          target: document.getElementById("city-map"),
          title: "Hover any city",
          text: "See its delay to SFO, and how its flights to Oakland and San Jose changed.",
        },
        {
          target: document.getElementById("v3-oaksjc"),
          title: "Compare with Oakland and San Jose",
          text: "Show only cities that also fly to Oakland or San Jose, where that comparison is possible.",
        },
        {
          target: document.getElementById("v3-city-select"),
          title: "Find your city",
          text: "Pick your city to zoom to it and see its numbers.",
        },
        {
          target: document.getElementById("v3-zoom"),
          title: "Move around the map",
          text: "Pinch, or hold Ctrl/⌘ and scroll, to zoom. Drag to move. Reset brings back the whole country.",
        },
      ],
    });
  }

  // ---------------------------------------------------------------------------
  // "Find your city" menu: picking a city zooms to it and opens its popup.
  // ---------------------------------------------------------------------------

  function buildCityMenu() {
    const sorted = [...list].sort((a, b) => d3.ascending(a.city, b.city));
    const menu = d3.select("#v3-city-select");
    menu.selectAll("option").data([null, ...sorted]).join("option")
      .attr("value", (c) => (c ? c.code : ""))
      .text((c) => (c ? `${c.city} (${c.code})` : "Find your city"));
    menu.on("change", function () {
      const code = this.value || null;
      if (!code) { select(null, false); return; }
      CityMap.zoomTo(code).then(() => select(code, true));
    });
  }

  // ---------------------------------------------------------------------------
  // Details popup, shown next to the clicked city.
  // ---------------------------------------------------------------------------

  // The popup leads with one number, the city's 2026 departure delay to SFO,
  // then the change from 2025. The Oakland and San Jose comparison sits
  // underneath in smaller type, or a note when there are too few flights.
  function renderPopup(c) {
    const popup = d3.select("#v3-popup");
    popup.property("hidden", !c);
    if (!c) return;

    popup.select(".v3-city").text(c.city);
    popup.select(".v3-meta").text(`${c.code} · ${fmtInt(c.miles)} miles from SFO`);
    popup.select(".v3-big-num").text(`${fmt1(c.sfo_delay_2026)} min`);
    showChange(popup.select(".v3-big-change"), c.change);
    popup.select(".v3-big-was").text(` from ${fmt1(c.sfo_delay_2025)} min in 2025`);

    // The Oakland and San Jose line repeats the same pattern in smaller type.
    popup.select(".v3-other-compare").property("hidden", !c.hasComparison);
    popup.select(".v3-other-none").property("hidden", c.hasComparison);
    if (c.hasComparison) {
      popup.select(".v3-other-value").text(`${fmt1(c.oaksjc_delay_2026)} min`);
      showChange(popup.select(".v3-other-change"), c.oaksjc_delay_2026 - c.oaksjc_delay_2025);
      popup.select(".v3-other-was").text(` from ${fmt1(c.oaksjc_delay_2025)} min in 2025`);
    }

    placePopup();
  }

  // Write a change like "+3.0 min", red when delays grew and green when they shrank.
  function showChange(sel, v) {
    sel.text(`${signed(v)} min`)
      .classed("is-up", v > 0)
      .classed("is-down", v < 0);
  }

  // Put the popup beside the selected circle, flipping to the left or up when
  // it would run off the map. Called again whenever the map zooms or pans.
  function placePopup() {
    const popup = document.getElementById("v3-popup");
    if (!state.selected || popup.hidden) return;
    const pos = CityMap.screenPosition(state.selected);
    // Hide the popup while its city is panned out of view.
    popup.style.visibility = pos.visible ? "visible" : "hidden";
    const box = document.getElementById("city-map").getBoundingClientRect();
    const { width, height } = popup.getBoundingClientRect();
    const gap = 8;
    let left = pos.x + pos.r + gap;
    if (left + width > box.width) left = pos.x - pos.r - gap - width;
    let top = pos.y - height / 2;
    top = Math.max(0, Math.min(top, box.height - height));
    popup.style.left = `${Math.max(0, left)}px`;
    popup.style.top = `${top}px`;
  }
})();
