import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { DropdownMenu, DropdownMenuContent } from "@/components/dropdown-menu/dropdown-menu";
import { MergeMenuItems } from "@/components/pull-menus/pull-menus";
import type { Pull } from "@/hooks/use-pull/use-pull";
import { fakeDetails, fakePull, fakeView } from "@/utils/mock-pull/mock-pull";

function Menu({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu open>
      <DropdownMenuContent>{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

const details = fakeDetails();
const nothing = () => {};
const item = (name: string) => screen.getByRole("menuitem", { name });
const items = () => screen.queryAllByRole("menuitem").map((i) => i.textContent);

function mergeMenu(view: Pull["view"]) {
  const pull = fakePull({ view });
  render(
    <Menu>
      <MergeMenuItems details={details} pull={pull} onDetails={nothing} />
    </Menu>,
  );
  return pull;
}

describe("MergeMenuItems", () => {
  it("merges by each way the repository allows, asking first", async () => {
    const pull = fakePull();
    const twoWays = fakeDetails({ mergeMethods: ["squash", "rebase"] });
    const onDetails = vi.fn<() => void>();
    render(
      <Menu>
        <MergeMenuItems details={twoWays} pull={pull} onDetails={onDetails} />
      </Menu>,
    );
    expect(within(screen.getByRole("group", { name: "Merge Pull Request" })).getAllByRole("menuitem")).toHaveLength(2);
    expect(items()).toEqual(["Squash and Merge…", "Rebase and Merge…", "Merge Options…"]);
    await userEvent.click(item("Rebase and Merge…"));
    expect(pull.actions.merge).toHaveBeenCalledWith("rebase");
    await userEvent.click(item("Merge Options…"));
    expect(onDetails).toHaveBeenCalled();
  });

  it("offers merging when ready, and taking it back", async () => {
    const pull = mergeMenu(fakeView({ canMerge: false, canAutoMerge: true, canDisableAutoMerge: true }));
    expect(screen.getByRole("group", { name: "Merge When Ready" })).toBeTruthy();
    await userEvent.click(item("Create Merge Commit"));
    expect(pull.actions.autoMerge).toHaveBeenCalledWith("merge");
    await userEvent.click(item("Disable Auto-Merge"));
    expect(pull.actions.disableAutoMerge).toHaveBeenCalled();
  });

  it("adds to the merge queue and takes it out", async () => {
    const pull = mergeMenu(fakeView({ canMerge: false, canEnqueue: true, canDequeue: true }));
    await userEvent.click(item("Add to Merge Queue"));
    await userEvent.click(item("Remove from Merge Queue"));
    expect(pull.actions.enqueue).toHaveBeenCalled();
    expect(pull.actions.dequeue).toHaveBeenCalled();
  });

  it("lets an admin bypass the rules when it can't be merged otherwise", async () => {
    const pull = mergeMenu(fakeView({ canMerge: false, canBypass: true }));
    expect(screen.getByRole("group", { name: "Bypass Rules" })).toBeTruthy();
    await userEvent.click(item("Squash and Merge…"));
    expect(pull.actions.merge).toHaveBeenCalledWith("squash", undefined, { bypass: true });
  });

  it("doesn't offer bypassing when it can be merged anyway", () => {
    mergeMenu(fakeView({ canBypass: true }));
    expect(screen.queryByRole("group", { name: "Bypass Rules" })).toBeNull();
  });

  it("updates the branch by merging or rebasing", async () => {
    const pull = mergeMenu(fakeView({ canMerge: false, canUpdateBranch: true }));
    await userEvent.click(item("Update with Merge Commit"));
    await userEvent.click(item("Update with Rebase"));
    expect(vi.mocked(pull.actions.updateBranch).mock.calls).toEqual([["MERGE"], ["REBASE"]]);
  });

  it("shows nothing before it knows where the pull request stands", () => {
    mergeMenu(null);
    expect(items()).toEqual([]);
  });
});
