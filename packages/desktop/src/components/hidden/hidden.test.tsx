import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vite-plus/test";

import { Hidden } from "@/components/hidden/hidden";

const nina = { login: "nina", name: "Nina Mouse" };

it("shows what isn't hidden as it is", () => {
  render(
    <Hidden reason={null} author={nina}>
      Looks good
    </Hidden>,
  );
  expect(screen.getByText("Looks good")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("says whose comment is hidden and why, and shows it when asked", async () => {
  render(
    <Hidden reason="outdated" author={nina}>
      Looks good
    </Hidden>,
  );
  const button = screen.getByRole("button", { name: "Nina's comment is hidden: outdated" });
  expect(screen.queryByText("Looks good")).toBeNull();
  await userEvent.click(button);
  expect(screen.getByText("Looks good")).toBeTruthy();
  expect(button.getAttribute("aria-expanded")).toBe("true");
  await userEvent.click(button);
  expect(screen.queryByText("Looks good")).toBeNull();
});
