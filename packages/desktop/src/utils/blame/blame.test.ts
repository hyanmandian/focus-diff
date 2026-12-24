import { beforeEach, expect, it, vi } from "vite-plus/test";

import type { blameLine as BlameLine } from "@/utils/blame/blame";
import { mockCommands } from "@/utils/fake-platform/fake-platform";

const range = (startingLine: number, endingLine: number, more: object = {}) => ({
  startingLine,
  endingLine,
  commit: {
    oid: `c${startingLine}`,
    messageHeadline: "Keep the code (#12)",
    committedDate: "2026-10-01T00:00:00Z",
    url: `https://github.com/acme/shop/commit/c${startingLine}`,
    author: { name: "Ana Souza", avatarUrl: "https://a/ana", user: { login: "ana" } },
    ...more,
  },
});

let blameLine: typeof BlameLine;
let asked = 0;
const answer = (object: unknown, status = 200) => {
  asked = 0;
  mockCommands(() => {
    asked++;
    return { status, body: JSON.stringify(status === 200 ? { data: { repository: { object } } } : { message: "No" }) };
  });
};

beforeEach(async () => {
  vi.resetModules();
  ({ blameLine } = await import("@/utils/blame/blame"));
});

it("says which commit and pull request last changed a line, asking once a file", async () => {
  answer({ blame: { ranges: [range(1, 4), range(5, 9, { messageHeadline: "Start", author: null })] } });
  expect(await blameLine("acme/shop", "h", "a.ts", 4)).toEqual({
    oid: "c1",
    headline: "Keep the code (#12)",
    at: "2026-10-01T00:00:00Z",
    url: "https://github.com/acme/shop/commit/c1",
    author: { login: "ana", name: "Ana Souza", avatarUrl: "https://a/ana" },
    pull: { number: 12, url: "https://github.com/acme/shop/pull/12" },
  });
  expect(await blameLine("acme/shop", "h", "a.ts", 5)).toMatchObject({ oid: "c5", author: null, pull: null });
  expect(await blameLine("acme/shop", "h", "a.ts", 10)).toBeNull();
  expect(asked).toBe(1);
});

it("names an author without an account by their name, or by nothing", async () => {
  const by = (name: string | null) => ({ author: { name, avatarUrl: "", user: null } });
  answer({ blame: { ranges: [range(1, 1, by("Ana")), range(2, 2, by(null))] } });
  expect((await blameLine("acme/shop", "h", "a.ts", 1))?.author?.login).toBe("Ana");
  expect((await blameLine("acme/shop", "h", "a.ts", 2))?.author?.login).toBe("");
});

it("has nobody for a commit GitHub doesn't have, and asks again after a failure", async () => {
  answer(null);
  expect(await blameLine("acme/shop", "gone", "a.ts", 1)).toBeNull();
  answer(null, 500);
  await expect(blameLine("acme/shop", "h", "a.ts", 1)).rejects.toThrow("No");
  answer({ blame: { ranges: [range(1, 1)] } });
  expect(await blameLine("acme/shop", "h", "a.ts", 1)).toMatchObject({ oid: "c1" });
});

it("keeps only the last dozen files", async () => {
  answer({ blame: { ranges: [range(1, 1)] } });
  for (let i = 0; i < 13; i++) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- the order they're asked in decides which goes
    await blameLine("acme/shop", "h", `${i}.ts`, 1);
  }
  await blameLine("acme/shop", "h", "12.ts", 1);
  expect(asked).toBe(13);
  await blameLine("acme/shop", "h", "0.ts", 1);
  expect(asked).toBe(14);
});
