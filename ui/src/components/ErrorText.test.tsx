import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";

import { ErrorText } from "./ErrorText";
import { FitLine } from "./FitLine";

const css = readFileSync(resolve(process.cwd(), "src/components/errorText.css"), "utf8");

describe("the text of an error", () => {
  it("blinks twice in 4 seconds as the word of the top bar does, and not at all with reduced motion", () => {
    expect(css).toMatch(/\.error-text\s*\{[^}]*animation:\s*error-text 2s step-end 2;/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.error-text\s*\{\s*animation:\s*none/);
  });

  it("blinks again for another error, and not when the same one is drawn again", () => {
    const { rerender } = render(<ErrorText>One</ErrorText>);
    const one = screen.getByText("One");
    expect(one).toHaveClass("error-text");

    rerender(<ErrorText>One</ErrorText>);
    expect(screen.getByText("One")).toBe(one);
    rerender(<ErrorText>Two</ErrorText>);
    expect(screen.getByText("Two")).not.toBe(one);
  });

  it("on one line, blinks again for another error and keeps the row, so that focus stays on it", () => {
    const { rerender } = render(<FitLine mode="always" text="Title" />);
    const row = screen.getByRole("group", { name: "Title" });
    expect(row).not.toHaveClass("error-text");

    rerender(<FitLine mode="always" error text="One" />);
    expect(row).toHaveClass("fit-line", "error-text");
    const first = row.className;
    rerender(<FitLine mode="always" error text="One" />);
    expect(row.className).toBe(first);
    // Another animation name is what starts it again on the same element.
    rerender(<FitLine mode="always" error text="Two" />);
    expect(screen.getByRole("group", { name: "Two" })).toBe(row);
    expect(row.classList.contains("error-text--again")).toBe(!first.includes("error-text--again"));

    rerender(<FitLine mode="always" text="Title" />);
    expect(row).not.toHaveClass("error-text");
  });

  it("the second name of the blink is the same blink", () => {
    const frames = (name: string) => css.match(new RegExp(`@keyframes ${name} (\\{[\\s\\S]*?\\n\\})`))?.[1];
    expect(css).toMatch(/\.error-text--again\s*\{[^}]*animation-name:\s*error-text-again;/);
    expect(frames("error-text-again")).toBeDefined();
    expect(frames("error-text-again")).toBe(frames("error-text"));
  });
});
