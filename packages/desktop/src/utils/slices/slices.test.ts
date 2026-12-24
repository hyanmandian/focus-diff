import { expect, it, vi } from "vite-plus/test";

import { inSlices } from "@/utils/slices/slices";

it("works through a list, pausing whenever it has taken too long", async () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const done: number[] = [];
  const all = inSlices([1, 2, 3], (n) => {
    done.push(n);
    now += 5;
  });
  expect(done).toEqual([1, 2]);
  await all;
  expect(done).toEqual([1, 2, 3]);
});
