import type { CSSProperties } from "react";

const channels = (hex: string) => [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);

const hue = ([r = 0, g = 0, b = 0]: number[], most: number, range: number) => {
  if (!range) return 0;
  if (most === r) return ((g - b) / range + 6) % 6;
  return most === g ? (b - r) / range + 2 : (r - g) / range + 4;
};

// The same sums as github.com: a full pill in light mode, a tinted one with its own ink in dark mode.
export function labelColor(hex: string): CSSProperties | undefined {
  if (!/^[\da-f]{6}$/iu.test(hex)) return undefined;
  const rgb = channels(hex);
  const [r = 0, g = 0, b = 0] = rgb;
  const [most, least] = [Math.max(...rgb), Math.min(...rgb)];
  const lightness = (most + least) / 2;
  const saturation = most === least ? 0 : (most - least) / (1 - Math.abs(2 * lightness - 1));
  const seen = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const tone = (light: number) =>
    `hsl(${Math.round(hue(rgb, most, most - least) * 60)} ${Math.round(saturation * 100)}% ${Math.round(Math.min(1, Math.max(0, light)) * 100)}%)`;
  const ink = tone(lightness + Math.max(0, 0.6 - seen));
  const colors: CSSProperties & Record<`--chip${string}`, string> = {
    "--chip": `#${hex}`,
    "--chip-ink": seen > 0.453 ? "#000" : "#fff",
    "--chip-edge": seen > 0.96 ? tone(lightness - 0.25) : "transparent",
    "--chip-dark": `#${hex}2e`,
    "--chip-dark-ink": ink,
    "--chip-dark-edge": `color-mix(in srgb, ${ink} 30%, transparent)`,
  };
  return colors;
}
