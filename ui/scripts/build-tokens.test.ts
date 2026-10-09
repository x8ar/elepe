// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const tokens = JSON.parse(
  readFileSync(new URL("../../design/tokens/tokens.json", import.meta.url), "utf8"),
);
const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");

// design/brief/brand.md section 4: one hue family, four tones.
const TONES = { ink: "#1c211d", shade: "#4b5747", sage: "#8e9a82", mist: "#dde3cf" };

// Semantic aliases: the tone each role is drawn in (brand.md "Used for").
const ALIASES = {
  outline: "ink",
  display: "shade",
  device: "sage",
  highlight: "mist",
  "on-dark": "mist",
  "on-light": "ink",
};

describe("palette tokens", () => {
  it.each(Object.entries(TONES))("emits color.%s as %s", (name, hex) => {
    expect(tokens.color[name].$value).toBe(hex);
    expect(css).toContain(`--elepe-color-${name}: ${hex};`);
  });

  it.each(Object.entries(ALIASES))("emits color.%s with the value of %s", (alias, tone) => {
    const hex = TONES[tone as keyof typeof TONES];
    expect(tokens.color[alias].$value).toBe(hex);
    expect(css).toContain(`--elepe-color-${alias}: ${hex};`);
  });

  it("keeps the placeholder tokens other code already uses", () => {
    expect(css).toContain("--elepe-color-text: #1a1a1a;");
    expect(css).toContain("--elepe-space-2: 8px;");
  });
});
