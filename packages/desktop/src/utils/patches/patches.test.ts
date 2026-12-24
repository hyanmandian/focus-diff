import { expect, it } from "vite-plus/test";

import { parseAhead, parsePatch } from "@/utils/patches/patches";
import type { ReviewFile } from "@/utils/review/review";

const file = (patch: string): ReviewFile => ({
  path: "a.ts",
  previousPath: null,
  status: "modified",
  additions: 1,
  deletions: 1,
  patch,
});
const PATCH = "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+  a\n";

it("reads a patch once, and again when whitespace doesn't count", () => {
  const one = file(PATCH);
  const diff = parsePatch(one);
  expect(diff.hunks).toHaveLength(1);
  expect(parsePatch(one)).toBe(diff);
  expect(parsePatch(one, true)).not.toBe(diff);
});

it("reads them ahead, leaving one it can't read for when it's shown", async () => {
  const good = file(PATCH);
  await parseAhead([
    file(""),
    good,
    file("--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n--- a/b\n+++ b/b\n@@ -1 +1 @@\n-a\n+b\n"),
  ]);
  expect(parsePatch(good).hunks).toHaveLength(1);
});
