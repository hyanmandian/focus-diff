import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import { excerpt, loadArtifacts, safePage, useArtifacts } from "@/utils/artifacts/artifacts";
import { answerGitHub } from "@/utils/fake-platform/fake-platform";
import { fakeDetails } from "@/utils/mock-pull/mock-pull";

const details = fakeDetails({ headRefOid: "head" });
const raw = (extra: object = {}) => ({
  number: 3,
  type: "generic",
  name: "Assessment",
  body: "# Fine",
  commit_oid: "head",
  creator: { login: "bruno", id: 7 },
  updated_at: "2026-12-14T19:42:00Z",
  ...extra,
});

describe("loadArtifacts", () => {
  it("reads every commit's artifacts, and tells the ones for an older commit", async () => {
    const asked = answerGitHub(() => [
      raw(),
      raw({ number: 4, type: "embedded_html", body: null, commit_oid: "old", creator: null }),
      raw({ number: 5, commit_oid: null }),
    ]);
    const found = await loadArtifacts(details);
    expect(asked[0]?.path).toBe("/repos/acme/shop/pulls/42/artifacts?commit_oid=all&per_page=100");
    expect(found[0]).toEqual({
      number: 3,
      kind: "text",
      name: "Assessment",
      body: "# Fine",
      outdated: false,
      by: { login: "bruno", avatarUrl: "https://avatars.githubusercontent.com/u/7?s=64" },
      at: "2026-12-14T19:42:00Z",
      url: "https://github.com/acme/shop/pull/42/artifacts/3",
    });
    expect(found[1]).toMatchObject({ kind: "page", body: "", outdated: true, by: null });
    expect(found[2]).toMatchObject({ outdated: false });
  });

  it("has none when GitHub answers something else", async () => {
    answerGitHub(() => ({ message: "Preview" }));
    expect(await loadArtifacts(details)).toEqual([]);
  });
});

describe("useArtifacts", () => {
  it("looks again when the pull request changes, and stays empty when GitHub has no artifacts", async () => {
    const asked = answerGitHub(({ path }) => {
      if (path.includes("/42/")) return [raw()];
      throw new Error("Not found");
    });
    const { result, rerender } = renderHook((d: typeof details) => useArtifacts(d), { initialProps: details });
    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });
    rerender({ ...details, title: "Renamed" });
    expect(asked).toHaveLength(1);
    rerender({ ...details, updatedAt: "2026-12-24T00:00:00Z" });
    await waitFor(() => {
      expect(asked).toHaveLength(2);
    });
    const other = renderHook(() => useArtifacts({ ...details, number: 43 }));
    const unknown = renderHook(() => useArtifacts({ ...details, updatedAt: "" }));
    await waitFor(() => {
      expect(asked).toHaveLength(3);
    });
    expect(other.result.current).toEqual([]);
    expect(unknown.result.current).toEqual([]);
  });

  it("drops an answer that comes after it's gone", async () => {
    const asked = answerGitHub(() => [raw()]);
    const { result, unmount } = renderHook(() => useArtifacts(details));
    unmount();
    await waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    expect(result.current).toEqual([]);
  });
});

describe("safePage", () => {
  it("leaves out what could run, load or lead away", () => {
    const page = safePage(
      `<html lang="en"><head><base href="https://evil.example/"><meta http-equiv="refresh" content="0"><meta charset="utf-8"><style>p{color:red}</style></head><body onload="x()"><p onclick="x()">Hi</p><script>x()</script><iframe src="https://a.example"></iframe></body></html>`,
    );
    expect(page).toBe(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>p{color:red}</style></head><body><p>Hi</p></body></html>`,
    );
  });

  it("opens only https links, outside, and keeps the ones within the page", () => {
    const links = new DOMParser()
      .parseFromString(
        safePage(
          `<a href="https://a.example/x">1</a><a href="#top">2</a><a href="javascript:x()">3</a><a>4</a><svg><a xlink:href="https://b.example">5</a></svg>`,
        ),
        "text/html",
      )
      .querySelectorAll("a");
    expect([...links].map((a) => [a.getAttribute("href"), a.getAttribute("target")])).toEqual([
      ["https://a.example/x", "_top"],
      ["#top", null],
      [null, null],
      [null, null],
      [null, "_top"],
    ]);
  });
});

it("tells what a text is about, without its Markdown", () => {
  expect(excerpt("<!-- v2 -->\n# Title\n\n- **Bold** and [a link](https://x.example)\n")).toBe(
    "Title\nBold and a link",
  );
  expect(excerpt("Before\n\n| A | B |\n| - | - |\n\nAfter")).toBe("Before\nAfter");
  expect(excerpt("a".repeat(500))).toHaveLength(220);
});
