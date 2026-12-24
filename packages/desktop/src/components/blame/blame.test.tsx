import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import { BlameView } from "@/components/blame/blame";
import { blameLine, type Blamed } from "@/utils/blame/blame";
import { openedUrls } from "@/utils/fake-platform/fake-platform";
import { deferred } from "@/utils/mock-render/mock-render";

vi.mock("@/utils/blame/blame", () => ({ blameLine: vi.fn<typeof blameLine>() }));

const blamed: Blamed = {
  oid: "4c1d9e2f0a",
  headline: "Keep the code (#12)",
  at: new Date(Date.now() - 86_400_000 * 2).toISOString(),
  url: "https://github.com/acme/shop/commit/4c1d9e2f0a",
  author: { login: "ana", name: "Ana Souza" },
  pull: { number: 12, url: "https://github.com/acme/shop/pull/12" },
};
const source = { repo: "acme/shop", head: "head1", base: () => Promise.resolve("base1") };

const show = (before = false) => {
  const onClose = vi.fn<() => void>();
  const view = render(<BlameView source={source} path="a.ts" line={3} before={before} onClose={onClose} />);
  return { onClose, ...view };
};

beforeEach(() => {
  vi.mocked(blameLine).mockReset();
});

it("says who changed the line, and opens the commit and the pull request", async () => {
  const urls = openedUrls();
  vi.mocked(blameLine).mockResolvedValue(blamed);
  const { onClose } = show();
  expect(screen.getByText("Looking up who changed it…")).toBeTruthy();
  expect(await screen.findByText("Keep the code (#12)")).toBeTruthy();
  expect(screen.getByText("Ana")).toBeTruthy();
  expect(blameLine).toHaveBeenCalledWith("acme/shop", "head1", "a.ts", 3);
  await userEvent.click(screen.getByRole("button", { name: "4c1d9e2" }));
  await userEvent.click(screen.getByRole("button", { name: "#12" }));
  expect(urls).toEqual([blamed.url, blamed.pull!.url]);
  await userEvent.click(screen.getByRole("button", { name: "Close who changed it" }));
  expect(onClose).toHaveBeenCalled();
});

it("looks at the code before the pull request for a removed line, and says when nobody's known", async () => {
  vi.mocked(blameLine).mockResolvedValue(null);
  show(true);
  expect(await screen.findByText("GitHub doesn't say who changed this line.")).toBeTruthy();
  expect(blameLine).toHaveBeenCalledWith("acme/shop", "base1", "a.ts", 3);
});

it("has no pull request to open without one", async () => {
  vi.mocked(blameLine).mockResolvedValue({ ...blamed, pull: null });
  show();
  await screen.findByText("Keep the code (#12)");
  expect(screen.queryByRole("button", { name: "#12" })).toBeNull();
});

it("says why it couldn't", async () => {
  vi.mocked(blameLine).mockRejectedValue(new Error("offline"));
  show();
  expect(await screen.findByText("offline")).toBeTruthy();
});

it("leaves an answer that comes after it's closed", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    const later = deferred<Blamed | null>();
    vi.mocked(blameLine).mockReturnValue(later.promise);
    const { unmount } = show();
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other, on the same mock
    await vi.waitFor(() => {
      expect(blameLine).toHaveBeenCalled();
    });
    unmount();
    if (settle === "resolve") later.resolve(blamed);
    else later.reject(new Error("offline"));
  }
  expect(screen.queryByText("offline")).toBeNull();
});
