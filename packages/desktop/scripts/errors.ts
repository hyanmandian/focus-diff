import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import process from "node:process";

const APP = "com.focusdiff.app";
const FILES = ["errors.json", "errors-dev.json", "focus-diff.log", "focus-diff.old.log"];
const out = path.resolve(import.meta.dirname, "..", "logs");

type Problem = {
  kind: string;
  window: string;
  message: string;
  stack: string;
  count: number;
  firstAt: string;
  lastAt: string;
  versions: string[];
};

const { APPDATA, LOCALAPPDATA = APPDATA ?? "", XDG_DATA_HOME = path.join(homedir(), ".local/share") } = process.env;
const folders: Partial<Record<NodeJS.Platform, string>> = {
  darwin: path.join(homedir(), "Library/Logs", APP),
  win32: path.join(LOCALAPPDATA, APP, "logs"),
};
const from = folders[process.platform] ?? path.join(XDG_DATA_HOME, APP, "logs");

mkdirSync(out, { recursive: true });
const copied = FILES.filter((file) => existsSync(path.join(from, file)));
for (const file of copied) copyFileSync(path.join(from, file), path.join(out, file));

for (const file of copied.filter((name) => name.endsWith(".json"))) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the app wrote it in this shape
  const problems = JSON.parse(readFileSync(path.join(out, file), "utf8")) as Problem[];
  process.stdout.write(`\n${file}: ${problems.length} different errors, the most frequent first\n`);
  for (const p of problems.toSorted((a, b) => b.count - a.count)) {
    const where = p.stack.split(" ⏎ ").slice(0, 3).join("\n      ");
    process.stdout.write(
      `\n  ${p.count}× ${p.kind} in ${p.window} (${p.versions.join(", ")}), ${p.firstAt} to ${p.lastAt}\n    ${p.message}\n${where ? `      ${where}\n` : ""}`,
    );
  }
}
process.stdout.write(
  `\n${copied.length > 0 ? `Copied ${copied.join(", ")} to ${out}` : `Nothing logged in ${from}`}\n`,
);
