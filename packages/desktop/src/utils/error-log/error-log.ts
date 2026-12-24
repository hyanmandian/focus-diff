import { platform } from "@/utils/platform/platform";

type Kind = "error" | "rejection" | "render" | "console";

const describe = (value: unknown) =>
  value instanceof Error
    ? `${value.name}: ${value.message}`
    : typeof value === "string" || typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : `[${value === null ? "null" : typeof value}]`;

// A library can log the code it was given: of a text, only what comes before it is kept.
const logged = (value: unknown, index: number) =>
  typeof value === "string" ? (index === 0 ? value.replace(/[:\n].*/su, "") : "[string]") : describe(value);

const stackOf = (value: unknown) => (value instanceof Error ? (value.stack ?? "") : "");

const send = async (kind: Kind, message: string, stack: string) => {
  try {
    await platform().invoke("report_error", { kind, message, stack });
  } catch {}
};

export const reportRender = (error: unknown, componentStack = "") =>
  void send("render", describe(error), `${stackOf(error)}\n${componentStack}`.trim());

export function forwardErrors() {
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    void send(
      "console",
      args.map((arg, i) => logged(arg, i)).join(" "),
      stackOf(args.find((arg) => arg instanceof Error)),
    );
  };
  window.addEventListener("error", (e) => {
    if (!e.message.startsWith("ResizeObserver loop"))
      void send("error", e.message, stackOf(e.error) || `at ${e.filename}:${e.lineno}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    void send("rejection", describe(e.reason), stackOf(e.reason));
  });
}
