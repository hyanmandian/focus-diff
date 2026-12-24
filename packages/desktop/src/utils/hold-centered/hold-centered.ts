const HOLD = 1000;
const TAKES_OVER = ["wheel", "pointerdown", "keydown"] as const;

/** Rows near the element are measured only once they're drawn, which moves it: this keeps it in the middle meanwhile, until the person scrolls. */
export function holdCentered(element: HTMLElement): () => void {
  const until = performance.now() + HOLD;
  let before = element.getBoundingClientRect();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of TAKES_OVER) window.removeEventListener(type, stop);
  };
  const keep = () => {
    if (performance.now() > until) {
      stop();
      return;
    }
    const now = element.getBoundingClientRect();
    if (Math.abs(now.top - before.top) > 1 || Math.abs(now.height - before.height) > 1) {
      element.scrollIntoView({ behavior: "auto", block: "center" });
      before = element.getBoundingClientRect();
    }
    frame = requestAnimationFrame(keep);
  };
  for (const type of TAKES_OVER) window.addEventListener(type, stop, { passive: true });
  frame = requestAnimationFrame(keep);
  return stop;
}
