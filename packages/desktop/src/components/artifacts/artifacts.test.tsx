import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vite-plus/test";

import { ArtifactsSection } from "@/components/artifacts/artifacts";
import { mockCommands, ok } from "@/utils/fake-platform/fake-platform";
import { fakeDetails } from "@/utils/mock-pull/mock-pull";

const artifact = (number: number, name: string, extra: object = {}) => ({
  number,
  type: "generic",
  name,
  body: `Words of ${name}`,
  commit_oid: null,
  creator: { login: "bruno", id: 7 },
  updated_at: "2026-12-14T19:42:00Z",
  ...extra,
});
const page = { type: "embedded_html", body: "<p>Visual</p>" };

function answer(list: unknown[], markdown: () => unknown = () => ({ status: 200, body: "<p>Rendered</p>" })) {
  const urls: unknown[] = [];
  mockCommands((cmd, args) => {
    if (cmd === "open_url" && args && "url" in args) urls.push(args.url);
    if (cmd !== "github" || !args || !("path" in args)) return null;
    return args.path === "/markdown" ? markdown() : ok(list);
  });
  return urls;
}

const card = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`, "u") });
const reader = () => within(screen.getByRole("dialog"));

it("isn't there without artifacts", async () => {
  answer([]);
  const { container } = render(<ArtifactsSection details={fakeDetails()} />);
  await waitFor(() => {
    expect(container.innerHTML).toBe("");
  });
});

it("previews each one, whatever its kind and size", async () => {
  answer([
    artifact(1, "Notes", { commit_oid: "old", creator: null }),
    artifact(2, "Tour", page),
    artifact(3, "Huge", { ...page, body: "x".repeat(300_001) }),
  ]);
  render(<ArtifactsSection details={fakeDetails()} />);
  const notes = await card("Notes");
  expect(notes.textContent).toContain("Words of Notes");
  expect(notes.textContent).toContain("Someone");
  expect(notes.textContent).toContain("Older commit");
  const frame = (await card("Tour")).querySelector("iframe");
  expect(frame?.getAttribute("sandbox")).toBe("");
  expect((await card("Huge")).querySelector("iframe")).toBeNull();
});

it("reads them one after the other, on GitHub too, and closes", async () => {
  const urls = answer([artifact(1, "Notes 1"), artifact(2, "Tour", page)]);
  render(<ArtifactsSection details={fakeDetails()} />);
  await userEvent.click(await card("Notes 1"));
  expect(await reader().findByText("Rendered")).toBeTruthy();
  expect(reader().getByRole("button", { name: "Previous artifact" }).hasAttribute("disabled")).toBe(true);
  await userEvent.click(reader().getByRole("button", { name: "Next artifact" }));
  const frame = reader().getByTitle("Tour");
  expect(frame.getAttribute("sandbox")).toBe("allow-top-navigation-by-user-activation");
  expect(frame.getAttribute("srcdoc")).toContain("<p>Visual</p>");
  await userEvent.click(reader().getByRole("button", { name: "Open on GitHub" }));
  expect(urls).toEqual(["https://github.com/acme/shop/pull/42/artifacts/2"]);
  await userEvent.click(reader().getByRole("button", { name: "Previous artifact" }));
  expect(reader().getByRole("heading", { name: "Notes 1" })).toBeTruthy();
  await userEvent.click(reader().getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says why a text couldn't be shown, and needs no steps for a single one", async () => {
  answer([artifact(1, "Notes 2")], () => ({ status: 500, body: "" }));
  const { unmount } = render(<ArtifactsSection details={fakeDetails()} />);
  await userEvent.click(await card("Notes 2"));
  expect((await reader().findByRole("alert")).textContent).toBe("GitHub returned 500");
  expect(reader().queryByRole("button", { name: "Next artifact" })).toBeNull();
  unmount();
});

it.each([
  ["Notes 3", { status: 200, body: "<p>Late</p>" }],
  ["Notes 4", { status: 500, body: "{}" }],
])("forgets a text that comes after it's closed: %s", async (name, reply) => {
  let send = () => {};
  const late = new Promise((resolve) => {
    send = () => {
      resolve(reply);
    };
  });
  answer([artifact(1, name)], () => late);
  const { unmount } = render(<ArtifactsSection details={fakeDetails()} />);
  await userEvent.click(await card(name));
  unmount();
  send();
  await late;
  expect(screen.queryByText("Late")).toBeNull();
});
