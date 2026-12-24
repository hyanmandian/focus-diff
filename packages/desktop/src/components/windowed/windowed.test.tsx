import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { Windowed } from "@/components/windowed/windowed";
import { useUnfolded } from "@/hooks/use-unfolded/use-unfolded";

const watched = vi.hoisted(() => new Map<Element, (near: boolean) => void>());
vi.mock("@/utils/in-view/in-view", () => ({
  watchRow: (row: Element, onNear: (near: boolean) => void) => {
    watched.set(row, onNear);
    return () => watched.delete(row);
  },
}));

const list = (length: number) => Array.from({ length }, (_, i) => ({ key: `k${i}`, value: i, estimate: 50 }));
const row = (i: number) => document.querySelector<HTMLElement>(`[data-row="k${i}"]`)!;
const move = (i: number, near: boolean) => {
  act(() => {
    watched.get(row(i))!(near);
  });
};
const show = (length: number) => (
  <Windowed items={list(length)}>
    {(n) => (n === 1 ? <textarea aria-label="Reply" /> : <button>Row {n}</button>)}
  </Windowed>
);

let height = 0;
beforeEach(() => {
  watched.clear();
  height = 0;
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it("shows a short list whole, watching nothing", () => {
  render(show(30));
  expect(screen.getAllByRole("button")).toHaveLength(29);
  expect(watched.size).toBe(0);
});

it("mounts only what's near in a long one, and keeps the place of the rest", () => {
  render(show(500));
  expect(screen.getAllByRole("button")).toHaveLength(11);
  expect(row(400).style.height).toBe("50px");
  move(400, true);
  expect(screen.getByRole("button", { name: "Row 400" })).toBeTruthy();
  expect(row(400).style.height).toBe("");
  height = 210;
  move(400, false);
  expect(screen.queryByRole("button", { name: "Row 400" })).toBeNull();
  expect(row(400).style.height).toBe("210px");
});

it("keeps what it shows when the tab is hidden", () => {
  render(show(40));
  move(2, false);
  expect(screen.getByRole("button", { name: "Row 2" })).toBeTruthy();
});

it("never takes away what you're writing in, or what has the focus", () => {
  render(show(40));
  move(1, false);
  expect(screen.getByRole("textbox", { name: "Reply" })).toBeTruthy();
  screen.getByRole("button", { name: "Row 5" }).focus();
  move(5, false);
  expect(screen.getByRole("button", { name: "Row 5" })).toBeTruthy();
});

it("starts watching once a short list grows long, without remounting it", () => {
  const { rerender } = render(show(30));
  const first = screen.getByRole("button", { name: "Row 0" });
  rerender(show(31));
  expect(screen.getByRole("button", { name: "Row 0" })).toBe(first);
  expect(watched.size).toBe(31);
});

function Fold({ n }: { n: number }) {
  const [open, setOpen] = useUnfolded(`row:${n}`, false);
  return (
    <button
      aria-expanded={open}
      onClick={() => {
        setOpen(!open);
      }}
    >
      Fold {n}
    </button>
  );
}

it("remembers what was unfolded in a row that went away and came back", () => {
  render(<Windowed items={list(40)}>{(n) => <Fold n={n} />}</Windowed>);
  fireEvent.click(screen.getByRole("button", { name: "Fold 3" }));
  height = 80;
  move(3, false);
  expect(screen.queryByRole("button", { name: "Fold 3" })).toBeNull();
  move(3, true);
  expect(screen.getByRole("button", { name: "Fold 3" }).getAttribute("aria-expanded")).toBe("true");
});
