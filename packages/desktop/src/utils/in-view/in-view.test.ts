import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { scrollShift, watchRow } from "@/utils/in-view/in-view";

type Near = (seen: Array<{ target: Element; isIntersecting: boolean }>) => void;
type Sized = (resized: Array<{ target: Element }>) => void;

const observers = { near: [] as Near[], size: [] as Sized[], roots: [] as unknown[], watching: new Set<Element>() };

beforeEach(() => {
  observers.near = [];
  observers.size = [];
  observers.roots = [];
  observers.watching.clear();
  const watching = {
    observe: (el: Element) => void observers.watching.add(el),
    unobserve: (el: Element) => void observers.watching.delete(el),
  };
  vi.stubGlobal(
    "IntersectionObserver",
    vi.fn(function near(callback: Near, options: { root: unknown }) {
      observers.near.push(callback);
      observers.roots.push(options.root);
      return watching;
    }),
  );
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(function size(callback: Sized) {
      observers.size.push(callback);
      return watching;
    }),
  );
  return () => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  };
});

function rowIn(parent: Element, top: number, height: number) {
  const row = document.createElement("div");
  parent.append(row);
  const box = { top, height };
  vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, box.top, 100, box.height));
  return { row, box };
}

describe("scrollShift", () => {
  it("moves by what grew above the edge, and not by what grew below", () => {
    expect(scrollShift([{ top: -300, before: 100, after: 160 }], 0)).toBe(60);
    expect(scrollShift([{ top: 40, before: 100, after: 160 }], 0)).toBe(0);
    expect(scrollShift([{ top: -50, before: 100, after: 160 }], 0)).toBe(0);
  });

  it("counts several at once from where each one was", () => {
    const rows = [
      { top: 20, before: 100, after: 50 },
      { top: -200, before: 80, after: 200 },
    ];
    expect(scrollShift(rows, 0)).toBe(70);
  });
});

describe("watchRow", () => {
  it("tells each row when it comes near its own scroller, with one observer for all", () => {
    const scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    document.body.append(scroller);
    const [a, b] = [rowIn(scroller, 0, 50), rowIn(scroller, 50, 50)];
    const near = vi.fn<(near: boolean) => void>();
    const stop = watchRow(a.row, near);
    watchRow(b.row, () => {});
    expect(observers.roots).toEqual([scroller]);
    observers.near[0]!([{ target: a.row, isIntersecting: true }]);
    expect(near).toHaveBeenCalledWith(true);
    stop();
    observers.near[0]!([{ target: a.row, isIntersecting: false }]);
    expect(near).toHaveBeenCalledOnce();
    expect([...observers.watching]).toEqual([b.row]);
  });

  it("keeps what you're reading still when a row above changes height", () => {
    const scroller = document.createElement("div");
    scroller.style.overflowY = "scroll";
    document.body.append(scroller);
    scroller.scrollTop = 1000;
    const { row, box } = rowIn(scroller, -400, 120);
    const stop = watchRow(row, () => {});
    const resized = () => {
      observers.size[0]!([{ target: row }]);
    };
    resized();
    expect(scroller.scrollTop).toBe(1000);
    box.height = 200;
    resized();
    expect(scroller.scrollTop).toBe(1080);
    box.height = 0;
    resized();
    expect(scroller.scrollTop).toBe(1080);
    stop();
    box.height = 300;
    resized();
    expect(scroller.scrollTop).toBe(1080);
  });

  it("falls back on the page when nothing around it scrolls", () => {
    watchRow(rowIn(document.body, 0, 10).row, () => {});
    expect(observers.roots).toEqual([document.documentElement]);
  });
});
