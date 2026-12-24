import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { holdCentered } from "@/utils/hold-centered/hold-centered";

const element = document.createElement("div");
const scrolled = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>();
let box = { top: 0, height: 100 };

beforeEach(() => {
  vi.useFakeTimers();
  scrolled.mockReset();
  box = { top: 0, height: 100 };
  element.scrollIntoView = scrolled;
  element.getBoundingClientRect = () => new DOMRect(0, box.top, 0, box.height);
});
afterEach(() => {
  vi.useRealTimers();
});

const frames = () => vi.advanceTimersByTime(50);

it("goes back to the element each time what's around it moves it or it grows", () => {
  holdCentered(element);
  frames();
  expect(scrolled).not.toHaveBeenCalled();
  box = { top: 400, height: 100 };
  frames();
  expect(scrolled).toHaveBeenCalledTimes(1);
  expect(scrolled).toHaveBeenCalledWith({ behavior: "auto", block: "center" });
  box = { top: 400, height: 300 };
  frames();
  expect(scrolled).toHaveBeenCalledTimes(2);
});

it("lets go after a second, or as soon as the person scrolls", () => {
  holdCentered(element);
  vi.advanceTimersByTime(1100);
  box = { top: 400, height: 100 };
  frames();
  holdCentered(element);
  window.dispatchEvent(new Event("wheel"));
  box = { top: 800, height: 100 };
  frames();
  expect(scrolled).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
