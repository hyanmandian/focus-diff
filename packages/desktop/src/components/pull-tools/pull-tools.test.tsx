import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vite-plus/test";

import { PullTools } from "@/components/pull-tools/pull-tools";
import type { Pull } from "@/hooks/use-pull/use-pull";
import { openedUrls } from "@/utils/fake-platform/fake-platform";
import { fakeDetails, fakePull } from "@/utils/mock-pull/mock-pull";

const details = fakeDetails();
const names = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));

function tools(allowed: Pull["allowed"], onLeave: (() => void) | null = null) {
  const pull = fakePull({ allowed });
  const onCopied = vi.fn<() => void>();
  render(<PullTools pull={pull} details={details} className="" onCopied={onCopied} onLeave={onLeave} />);
  return { actions: pull.actions, onCopied };
}

it("does each thing that may be done now", async () => {
  const onLeave = vi.fn<() => void>();
  const { actions } = tools({ draft: true, close: true, reopen: true, "delete-branch": true }, onLeave);
  await click("Convert to Draft");
  await click("Close Pull Request…");
  await click("Reopen Pull Request");
  await click("Delete Branch…");
  await click("Leave This Review…");
  for (const action of [actions.draft, actions.close, actions.reopen, actions.deleteBranch, onLeave])
    expect(action).toHaveBeenCalledTimes(1);
});

it("always opens it on GitHub and copies its link", async () => {
  const urls = openedUrls();
  const { onCopied } = tools({});
  expect(names()).toEqual(["Open on GitHub", "Copy Link"]);
  await click("Open on GitHub");
  expect(urls).toEqual([details.url]);
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await click("Copy Link");
  await waitFor(() => {
    expect(onCopied).toHaveBeenCalled();
  });
  expect(writeText).toHaveBeenCalledWith(details.url);
});

it("offers a merged one only its branch to delete", () => {
  tools({ "delete-branch": true });
  expect(names()).toEqual(["Open on GitHub", "Copy Link", "Delete Branch…"]);
});
