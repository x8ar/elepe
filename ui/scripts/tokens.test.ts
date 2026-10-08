// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { flattenTokens, renderCss } from "./tokens.mjs";

describe("flattenTokens", () => {
  it("joins the path with dashes and skips metadata", () => {
    const tree = {
      $description: "ignored",
      color: { $type: "color", text: { $value: "#000" } },
      space: { "1": { $value: "4px" } },
    };
    expect(flattenTokens(tree)).toEqual([
      ["color-text", "#000"],
      ["space-1", "4px"],
    ]);
  });
});

describe("renderCss", () => {
  it("emits namespaced custom properties", () => {
    const css = renderCss({ color: { text: { $value: "#000" } } });
    expect(css).toContain(":root {");
    expect(css).toContain("--elepe-color-text: #000;");
  });

  it("matches the committed tokens.css", () => {
    const tokens = JSON.parse(
      readFileSync(new URL("../../design/tokens/tokens.json", import.meta.url), "utf8"),
    );
    const committed = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
    expect(committed).toBe(renderCss(tokens));
  });
});
