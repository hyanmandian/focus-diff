import { expect, it } from "vite-plus/test";

import { labelColor } from "@/utils/label-color/label-color";

it("fills the label in light mode, with an ink that reads on it", () => {
  expect(labelColor("d73a4a")).toMatchObject({
    "--chip": "#d73a4a",
    "--chip-ink": "#fff",
    "--chip-edge": "transparent",
  });
  expect(labelColor("fbca04")).toMatchObject({ "--chip-ink": "#000" });
  expect(labelColor("ffffff")).toMatchObject({ "--chip-edge": "hsl(0 0% 75%)" });
});

it("tints it in dark mode, with its colour made light enough to read", () => {
  expect(labelColor("d73a4a")).toMatchObject({ "--chip-dark": "#d73a4a2e", "--chip-dark-ink": "hsl(354 66% 77%)" });
  expect(labelColor("0e8a16")).toMatchObject({ "--chip-dark-ink": "hsl(124 82% 49%)" });
  expect(labelColor("1d76db")).toMatchObject({ "--chip-dark-ink": "hsl(212 77% 67%)" });
  expect(labelColor("000000")).toMatchObject({ "--chip-dark-ink": "hsl(0 0% 60%)" });
});

it("leaves a label without a colour as it is", () => {
  expect(labelColor("")).toBeUndefined();
});
