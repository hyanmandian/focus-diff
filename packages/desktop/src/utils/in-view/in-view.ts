const MARGIN = "1500px 0px";

type Row = { height: number; onNear: (near: boolean) => void };
type Watcher = { rows: Map<Element, Row>; near: IntersectionObserver; size: ResizeObserver };

const watchers = new WeakMap<Element, Watcher>();

function scrollerOf(element: Element): Element {
  let at = element.parentElement;
  while (at && !/auto|scroll/u.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at ?? document.documentElement;
}

export function scrollShift(rows: Array<{ top: number; before: number; after: number }>, edge: number): number {
  let moved = 0;
  let shift = 0;
  for (const { top, before, after } of rows.toSorted((a, b) => a.top - b.top)) {
    if (top - moved + before <= edge) shift += after - before;
    moved += after - before;
  }
  return shift;
}

function watcherOf(scroller: Element): Watcher {
  const known = watchers.get(scroller);
  if (known) return known;
  const rows: Watcher["rows"] = new Map();
  const near = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) rows.get(target)?.onNear(isIntersecting);
    },
    { root: scroller, rootMargin: MARGIN },
  );
  const size = new ResizeObserver((resized) => {
    const changed = resized.flatMap(({ target }) => {
      const row = rows.get(target);
      const rect = target.getBoundingClientRect();
      if (!row || rect.height === 0 || rect.height === row.height) return [];
      const before = row.height;
      row.height = rect.height;
      return [{ top: rect.top, before, after: rect.height }];
    });
    const shift = scrollShift(changed, scroller.getBoundingClientRect().top);
    if (shift !== 0) scroller.scrollTop += shift;
  });
  const made = { rows, near, size };
  watchers.set(scroller, made);
  return made;
}

export function watchRow(element: Element, onNear: (near: boolean) => void): () => void {
  const { rows, near, size } = watcherOf(scrollerOf(element));
  rows.set(element, { height: element.getBoundingClientRect().height, onNear });
  near.observe(element);
  size.observe(element);
  return () => {
    rows.delete(element);
    near.unobserve(element);
    size.unobserve(element);
  };
}
