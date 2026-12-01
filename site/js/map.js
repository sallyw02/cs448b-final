// Visual 3: who paid for SFO's lost landings.
//
// A U.S. map with one circle per city that sends flights to SFO. Color is how
// many more minutes its SFO-bound flights waited before departing in 2026
// than on the same dates in 2025. Rings around SFO mark 500, 1,000 and 2,000
// miles, so the reader can see that nearby cities took the biggest hit.
//
// The reader can zoom (buttons, pinch, or Ctrl/Cmd + scroll) and drag to pan.
// Plain scrolling is left alone so the article still scrolls. Circles keep the
// same size on screen while zooming, so zooming in pulls crowded spots like
// Los Angeles apart.
//
// This file only draws. visual3.js owns the data and which city is selected,
// and calls CityMap.render(...). It hears back through callbacks:
//   onHover(city, event)   the city under the pointer, or null
//   onSelect(city)         the city the reader clicked, or null for empty map
//   onMove()               the map was zoomed or panned (to move the popup)

const CityMap = (function () {
  // us-atlas ships the states already projected to this size with
  // d3.geoAlbersUsa().scale(1300).translate([487.5, 305]). We project the
  // airports with the same settings so they land in the right place.
  const W = 975;
  const H = 610;
  const projection = d3.geoAlbersUsa().scale(1300).translate([W / 2, H / 2]);
  // geoAlbersUsa is three projections in one (lower 48, Alaska, Hawaii insets).
  // The rings only make sense on the lower 48, so they use that piece alone,
  // which is a plain Albers projection with the same scale and center.
  const lower48 = d3.geoAlbers().scale(1300).translate([W / 2, H / 2]);

  const SFO = [-122.379, 37.6213]; // [lon, lat]
  const RINGS_MI = [500, 1000, 2000];
  const MILES_PER_DEGREE = 69.09; // along a great circle
  const R = 9; // circle radius in screen-sized map units, the same at every zoom
  const HOVER_RADIUS = 16; // how close the pointer must be to pick a city
  const MAX_ZOOM = 6;

  let svg, gZoom, gCities, gLabels, sfoMark, cities, delaunay, callbacks, zoom;
  let transform = d3.zoomIdentity;
  let last = { selected: null, labelled: [], colorOf: () => null, highlight: null };

  // states: TopoJSON from us-atlas (states-albers-10m.json)
  // list: [{ code, city, lat, lon, change, hasComparison, ... }]
  function init(container, states, list, cb) {
    callbacks = cb;
    const statesGeo = topojson.feature(states, states.objects.states);
    const path = d3.geoPath(); // the atlas is already projected, so no projection here

    svg = d3.select(container).append("svg")
      .attr("class", "map-svg")
      .attr("viewBox", `0 0 ${W} ${H}`)
      .attr("role", "img")
      .attr("aria-label", "Map of U.S. cities that send flights to SFO, colored by added departure delay in 2026");

    // Everything in gZoom scales with the zoom. Cities and labels are drawn
    // outside it and only moved, so they stay the same size.
    gZoom = svg.append("g");
    gZoom.append("g").attr("class", "states").selectAll("path")
      .data(statesGeo.features).join("path").attr("d", path);
    gZoom.append("path").attr("class", "state-borders")
      .attr("d", path(topojson.mesh(states, states.objects.states, (a, b) => a !== b)));
    drawRings(statesGeo, path);

    const [sx, sy] = projection(SFO);

    cities = list.map((c) => {
      const [x, y] = projection([c.lon, c.lat]);
      return { ...c, x, y };
    });

    gCities = svg.append("g").attr("class", "cities");
    const g = gCities.selectAll("g.city").data(cities, (c) => c.code).join("g").attr("class", "city");
    // An outer ring marks cities we can also compare with Oakland and San Jose.
    g.filter((c) => c.hasComparison).append("circle").attr("class", "compare-ring").attr("r", R + 3);
    g.append("circle").attr("class", "city-dot").attr("r", R);
    g.append("circle").attr("class", "select-ring").attr("r", R + 6);

    // SFO's own marker, also kept at screen size.
    sfoMark = svg.append("g").attr("class", "sfo-mark").datum({ x: sx, y: sy });
    sfoMark.append("rect").attr("x", -6).attr("y", -6).attr("width", 12).attr("height", 12)
      .attr("transform", "rotate(45)");
    // Label above the marker, since SFO sits close to the map's left edge.
    sfoMark.append("text").attr("x", 0).attr("y", -12).attr("text-anchor", "middle").text("SFO");

    gLabels = svg.append("g").attr("class", "city-labels");

    delaunay = d3.Delaunay.from(cities, (c) => c.x, (c) => c.y);

    zoom = d3.zoom()
      .scaleExtent([1, MAX_ZOOM])
      .translateExtent([[0, 0], [W, H]])
      // Wheel zooms only with Ctrl/Cmd held (a trackpad pinch also sends this),
      // so ordinary scrolling still moves down the article.
      .filter((event) => (event.type === "wheel" ? event.ctrlKey || event.metaKey : !event.button))
      .on("zoom", (event) => {
        transform = event.transform;
        place();
        callbacks.onMove();
      });
    svg.call(zoom).on("dblclick.zoom", null);

    svg.on("pointermove", (event) => callbacks.onHover(nearest(event), event))
      .on("pointerleave", () => callbacks.onHover(null))
      .on("click", (event) => callbacks.onSelect(nearest(event)));

    place();
  }

  // Move the zoomable layer and re-place the screen-sized marks.
  function place() {
    gZoom.attr("transform", transform);
    const at = (d) => `translate(${transform.applyX(d.x)},${transform.applyY(d.y)})`;
    gCities.selectAll("g.city").attr("transform", at);
    sfoMark.attr("transform", at);
    // Ring labels live in the zoomed layer, so shrink their text as we zoom
    // in to keep it the same size on screen.
    gZoom.selectAll(".ring-label").style("font-size", `${12 / transform.k}px`)
      .attr("dy", -4 / transform.k);
    gLabels.selectAll("text")
      .attr("x", (c) => transform.applyX(c.x) + R + 6)
      .attr("y", (c) => transform.applyY(c.y) + 5);
  }

  // The city nearest the pointer, if it is close enough on screen.
  function nearest(event) {
    const [px, py] = transform.invert(d3.pointer(event, svg.node()));
    const c = cities[delaunay.find(px, py)];
    return c && transform.k * Math.hypot(c.x - px, c.y - py) <= HOVER_RADIUS ? c : null;
  }

  // Circles of equal distance from SFO, clipped to the lower 48 so they do not
  // spill over the ocean or the Alaska and Hawaii insets.
  function drawRings(statesGeo, path) {
    const lower48States = {
      type: "FeatureCollection",
      features: statesGeo.features.filter((f) => f.id !== "02" && f.id !== "15"),
    };
    gZoom.append("clipPath").attr("id", "lower48-clip")
      .append("path").attr("d", path(lower48States));

    const ringPath = d3.geoPath(lower48);
    const g = gZoom.append("g").attr("class", "rings");
    g.append("g").attr("clip-path", "url(#lower48-clip)").selectAll("path")
      .data(RINGS_MI).join("path")
      .attr("d", (mi) => ringPath(d3.geoCircle().center(SFO).radius(mi / MILES_PER_DEGREE)()));

    // Labels sit where each ring crosses a line heading northeast from SFO,
    // which keeps them clear of the crowded West Coast and of Salt Lake City.
    g.selectAll("text").data(RINGS_MI).join("text")
      .attr("class", "ring-label")
      .attr("transform", (mi) => {
        const [x, y] = lower48(destination(SFO, 55, mi));
        return `translate(${x},${y})`;
      })
      .attr("dy", -4)
      .attr("text-anchor", "middle")
      .text((mi) => `${d3.format(",")(mi)} mi`);
  }

  // The point `miles` away from `start` along compass bearing `deg`.
  function destination([lon, lat], deg, miles) {
    const rad = Math.PI / 180;
    const d = miles / 3958.8; // angular distance on a sphere with Earth's radius in miles
    const b = deg * rad;
    const p1 = lat * rad;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
    const l2 = lon * rad + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1),
      Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [l2 / rad, p2 / rad];
  }

  // colorOf(city): fill. selected: a city code or null. labelled: codes that
  // get a name. highlight(city): true to keep a city bright while the reader
  // hovers the legend, or null when nothing is highlighted.
  function render(opts) {
    last = { ...last, ...opts };
    const { colorOf, selected, labelled, highlight } = last;
    gCities.selectAll("g.city")
      .classed("is-selected", (c) => c.code === selected)
      .classed("is-dimmed", (c) => highlight !== null && !highlight(c))
      .select(".city-dot").attr("fill", colorOf);
    gCities.selectAll("g.city").filter((c) => c.code === selected).raise();

    const shown = cities.filter((c) => labelled.includes(c.code) || c.code === selected);
    gLabels.selectAll("text").data(shown, (c) => c.code).join("text")
      .attr("class", (c) => (c.code === selected ? "city-label is-selected" : "city-label"))
      .classed("is-dimmed", (c) => highlight !== null && !highlight(c))
      .text((c) => c.city);
    place();
  }

  // Where a city sits on screen, in pixels from the map's top-left corner.
  // visual3.js uses this to put the details popup next to the circle.
  function screenPosition(code) {
    const c = cities.find((d) => d.code === code);
    if (!c) return null;
    const scale = svg.node().getBoundingClientRect().width / W;
    const x = transform.applyX(c.x);
    const y = transform.applyY(c.y);
    return { x: x * scale, y: y * scale, r: (R + 6) * scale,
      visible: x >= 0 && x <= W && y >= 0 && y <= H };
  }

  // Zoom in or out. With a city code, zoom around that city so it stays in
  // view, otherwise around the middle of the map.
  function zoomBy(factor, code) {
    const c = code && cities.find((d) => d.code === code);
    const point = c ? [transform.applyX(c.x), transform.applyY(c.y)] : null;
    svg.transition().duration(300).call(zoom.scaleBy, factor, point);
  }

  function resetZoom() {
    svg.transition().duration(400).call(zoom.transform, d3.zoomIdentity);
  }

  // Zoom in on one city, for the "find your city" menu.
  function zoomTo(code, k = 3) {
    const c = cities.find((d) => d.code === code);
    if (!c) return Promise.resolve();
    const t = d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-c.x, -c.y);
    return svg.transition().duration(600).call(zoom.transform, t).end().catch(() => {});
  }

  return { init, render, screenPosition, zoomBy, resetZoom, zoomTo };
})();
