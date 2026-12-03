// A short guided tour, like the onboarding in an app. It dims the page,
// puts a spotlight on one part of a chart at a time, and explains it in a
// small pop-up with Back, Next and Skip buttons.
//
// Usage:
//   Tour.attach({ card, button, steps })  start the tour once, the first time
//                                         the chart card scrolls into view, and
//                                         replay it when the button is clicked
//   Tour.start([
//     { target: element, title: "Pick a date range", text: "..." },
//     ...
//   ]);
//
// The spotlighted part stays clickable, so the reader can try it while the
// pop-up explains it. Escape or Skip ends the tour.

const Tour = (function () {
  const PAD = 8; // space between the feature and the edge of the spotlight
  const GAP = 14; // space between the spotlight and the pop-up

  let steps = [];
  let index = 0;
  let spot, pop, frame;

  // Build the spotlight and pop-up once, the first time a tour starts.
  function build() {
    // The spotlight is a transparent box with a huge dark shadow around it,
    // which dims everything except the box. It ignores the pointer, so the
    // feature underneath can still be used.
    spot = document.createElement("div");
    spot.className = "tour-spot";
    document.body.appendChild(spot);

    pop = document.createElement("div");
    pop.className = "tour-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-live", "polite");
    pop.innerHTML = `
      <div class="tour-count"></div>
      <div class="tour-title"></div>
      <p class="tour-text"></p>
      <div class="tour-actions">
        <button type="button" class="tour-skip">Skip</button>
        <span class="tour-spacer"></span>
        <button type="button" class="tour-back">Back</button>
        <button type="button" class="tour-next">Next</button>
      </div>`;
    document.body.appendChild(pop);

    pop.querySelector(".tour-skip").addEventListener("click", end);
    pop.querySelector(".tour-back").addEventListener("click", () => go(index - 1));
    pop.querySelector(".tour-next").addEventListener("click", () => go(index + 1));
  }

  function start(tourSteps) {
    if (!spot) build();
    steps = tourSteps;
    document.body.classList.add("tour-open");
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    document.addEventListener("keydown", onKey);
    go(0);
  }

  function attach({ card, button, steps }) {
    button.addEventListener("click", () => start(steps));
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      // If another chart's tour is still open, wait for the next time this
      // card scrolls into view instead.
      if (document.body.classList.contains("tour-open")) return;
      observer.disconnect(); // only once per visit
      start(steps);
      // Fire when the top of the card reaches the middle of the window. (A
      // card can be taller than the window, so "half visible" may never happen.)
    }, { rootMargin: "0px 0px -50% 0px" });
    observer.observe(card);
  }

  function end() {
    document.body.classList.remove("tour-open");
    window.removeEventListener("scroll", place);
    window.removeEventListener("resize", place);
    document.removeEventListener("keydown", onKey);
    cancelAnimationFrame(frame);
  }

  function onKey(event) {
    if (event.key === "Escape") end();
    if (event.key === "ArrowRight") go(index + 1);
    if (event.key === "ArrowLeft") go(index - 1);
  }

  function go(i) {
    if (i < 0) return;
    if (i >= steps.length) return end();
    index = i;
    const step = steps[i];
    // Text is set with textContent, never innerHTML.
    pop.querySelector(".tour-count").textContent = `Step ${i + 1} of ${steps.length}`;
    pop.querySelector(".tour-title").textContent = step.title;
    pop.querySelector(".tour-text").textContent = step.text;
    pop.querySelector(".tour-back").hidden = i === 0;
    pop.querySelector(".tour-next").textContent = i === steps.length - 1 ? "Got it" : "Next";
    pop.querySelector(".tour-next").focus({ preventScroll: true });

    step.target.scrollIntoView({ behavior: "smooth", block: "center" });
    // Follow the feature while the page scrolls to it.
    const startTime = performance.now();
    cancelAnimationFrame(frame);
    const follow = () => {
      place();
      if (performance.now() - startTime < 800) frame = requestAnimationFrame(follow);
    };
    follow();
  }

  // Move the spotlight onto the current feature and put the pop-up next to it.
  function place() {
    const step = steps[index];
    if (!step) return;
    const r = step.target.getBoundingClientRect();
    const box = {
      left: r.left - PAD,
      top: r.top - PAD,
      width: r.width + 2 * PAD,
      height: r.height + 2 * PAD,
    };
    Object.assign(spot.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });

    // Below the feature if it fits, otherwise above, otherwise inside the
    // bottom of the window (for features taller than the window).
    const { width: pw, height: ph } = pop.getBoundingClientRect();
    const vh = window.innerHeight;
    let top;
    if (box.top + box.height + GAP + ph < vh - 8) top = box.top + box.height + GAP;
    else if (box.top - GAP - ph > 8) top = box.top - GAP - ph;
    else top = vh - ph - 16;
    // Line up with the feature's left edge, but stay inside the window.
    const left = Math.max(12, Math.min(box.left, window.innerWidth - pw - 12));
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
  }

  return { attach, start, end };
})();
