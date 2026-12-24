import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import { QueueEnd } from "@/components/queue-end/queue-end";
import { confetti } from "@/utils/confetti/confetti";
import { CLOSE_WINDOW, recordCommands } from "@/utils/fake-platform/fake-platform";

vi.mock("@/utils/confetti/confetti", () => ({ confetti: vi.fn<typeof confetti>() }));

beforeEach(() => {
  vi.mocked(confetti).mockClear();
});

it("celebrates a cleared queue, and closes the window", async () => {
  const calls = recordCommands(() => null);
  render(<QueueEnd ending="cleared" queue="Waiting on me" onStay={() => {}} />);
  const dialog = screen.getByRole("dialog", { name: "Queue cleared!" });
  expect(dialog.textContent).toContain("That was the last one in Waiting on me.");
  expect(confetti).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "Close and Celebrate" }));
  expect(calls.map((c) => c.cmd)).toEqual([CLOSE_WINDOW]);
});

it("only says so at the end of a queue, and stays", async () => {
  const onStay = vi.fn<() => void>();
  render(<QueueEnd ending="end" queue="Waiting on me" onStay={onStay} />);
  expect(screen.getByRole("dialog", { name: "End of the queue" }).textContent).toContain(
    "Nothing comes after this one in Waiting on me.",
  );
  expect(confetti).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Close Window" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Stay a Bit Longer" }));
  await userEvent.keyboard("{Escape}");
  expect(onStay).toHaveBeenCalledTimes(2);
});

it("keeps its words while it fades out", () => {
  const { rerender } = render(<QueueEnd ending={null} queue="Waiting on me" onStay={() => {}} />);
  rerender(<QueueEnd ending="end" queue="Waiting on me" onStay={() => {}} />);
  expect(screen.getByRole("dialog", { name: "End of the queue" })).toBeTruthy();
});

it("shows nothing while there's more", () => {
  render(<QueueEnd ending={null} queue="Waiting on me" onStay={() => {}} />);
  expect(screen.queryByRole("dialog")).toBeNull();
});
