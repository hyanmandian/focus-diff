import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { forwardErrors, reportRender } from "@/utils/error-log/error-log";
import { mockCommands, recordCommands } from "@/utils/fake-platform/fake-platform";

const rejected = (reason: unknown) => {
  window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
};
const failed = (message: string, stack: string) => Object.assign(new Error(message), { stack });

describe("the error log", () => {
  const original = console.error;
  afterEach(() => {
    console.error = original;
  });

  it("sends console errors, uncaught errors and unhandled rejections with where they came from", () => {
    const calls = recordCommands(() => null);
    console.error = vi.fn<typeof console.error>();
    forwardErrors();
    console.error("Saving failed", failed("boom", "at here"), { title: "Fix the payroll bug" }, null, 3, true);
    console.error("processFile: invalid rawLine: const pay = 1", "const pay = 2");
    window.dispatchEvent(new ErrorEvent("error", { message: "bad thing", filename: "panel.js", lineno: 3 }));
    window.dispatchEvent(new ErrorEvent("error", { message: "worse", error: failed("worse", "at that") }));
    window.dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed" }));
    rejected(failed("lost", "at there"));
    rejected("plain");
    expect(calls.map((c) => c.fields)).toEqual([
      { kind: "console", message: "Saving failed Error: boom [object] [null] 3 true", stack: "at here" },
      { kind: "console", message: "processFile [string]", stack: "" },
      { kind: "error", message: "bad thing", stack: "at panel.js:3" },
      { kind: "error", message: "worse", stack: "at that" },
      { kind: "rejection", message: "Error: lost", stack: "at there" },
      { kind: "rejection", message: "plain", stack: "" },
    ]);
  });

  it("sends what broke a page, and which component", () => {
    const calls = recordCommands(() => null);
    reportRender(failed("columns", "at diff"), "\n    at Diffs");
    const bare = new Error("bare");
    delete bare.stack;
    reportRender(bare);
    expect(calls.map((c) => c.fields)).toEqual([
      { kind: "render", message: "Error: columns", stack: "at diff\n\n    at Diffs" },
      { kind: "render", message: "Error: bare", stack: "" },
    ]);
  });

  it("never fails when the log can't be written", async () => {
    mockCommands(() => {
      throw new Error("no app");
    });
    const unhandled = vi.fn<(e: Event) => void>();
    window.addEventListener("unhandledrejection", unhandled);
    reportRender("x");
    await Promise.resolve();
    expect(unhandled).not.toHaveBeenCalled();
  });
});
