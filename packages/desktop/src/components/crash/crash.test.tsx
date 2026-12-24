import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vite-plus/test";

import { CrashBoundary } from "@/components/crash/crash";
import { recordCommands } from "@/utils/fake-platform/fake-platform";

const Broken = () => {
  throw new Error("columns out of sync");
};

it("shows the page when nothing breaks", () => {
  render(<CrashBoundary>All good</CrashBoundary>);
  expect(screen.getByText("All good")).toBeTruthy();
});

it("offers to reload and to see the log instead of a blank window", async () => {
  const calls = recordCommands(() => null);
  const reload = vi.spyOn(location, "reload").mockImplementation(() => {});
  render(
    <CrashBoundary>
      <Broken />
    </CrashBoundary>,
    { onCaughtError: () => {} },
  );
  expect(screen.getByRole("alert").textContent).toContain("This window ran into a problem");
  await userEvent.click(screen.getByRole("button", { name: "Show Logs" }));
  expect(calls.map((c) => c.cmd)).toEqual(["show_logs"]);
  await userEvent.click(screen.getByRole("button", { name: "Reload Window" }));
  expect(reload).toHaveBeenCalledOnce();
});
