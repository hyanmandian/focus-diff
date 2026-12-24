import { render, screen } from "@testing-library/react";
import { expect, it } from "vite-plus/test";

import { LabelChip } from "@/components/label-chip/label-chip";

it("shows a label in its colour, and in a plain pill when there's none", () => {
  render(
    <>
      <LabelChip label={{ name: "bug", color: "d73a4a" }} className="x" />
      <LabelChip label={{ name: "old", color: "" }} />
    </>,
  );
  const chip = (name: string) => screen.getByText(name).parentElement;
  expect(chip("bug")?.style.getPropertyValue("--chip")).toBe("#d73a4a");
  expect(chip("bug")?.className).toContain("x");
  expect(chip("old")?.className).toContain("bg-fill");
});
