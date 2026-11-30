// Shared colors, so every chart uses the same color for the same thing.
// Load this file before any chart script. The page colors (paper, ink,
// accent) live in style.css as CSS variables and match these values.

const COLORS = {
  ink: "#1d2a3a",
  inkSecondary: "#4a5566",
  muted: "#7d8592",
  paper: "#f3f1ec",
  surface: "#fbfaf7",
  empty: "#e6e3dc", // days with no data yet (Oct to Dec 2026)

  // One hue from light to dark for "how bad were delays". Light = few late arrivals.
  delayRamp: ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"],

  // One fixed color per policy period. Use these in every chart.
  // Checked with the dataviz palette validator: all pairs stay distinguishable
  // for colorblind readers. The lighter two are below 3:1 contrast on the page,
  // so they must always carry a text label.
  periods: {
    ban_closure: "#e0532d", // International Orange, like the Golden Gate Bridge
    staggered: "#eda100",
    reopened: "#1baf7a",
  },
  // Background events that are context, not part of the 2026 policy.
  context: "#9aa1ab",

  // In small comparison bars, 2026 is highlighted and earlier years recede.
  year2026: "#e0532d",
  priorYear: "#9aa1ab",
};
