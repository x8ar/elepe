import { firstOperable } from "./screenFocus";

/** A detached tree from markup, so the helper is read against plain DOM. */
function tree(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("firstOperable", () => {
  it("is the first key in tab order", () => {
    const root = tree('<button id="a">A</button><button id="b">B</button>');

    expect(firstOperable(root)?.id).toBe("a");
  });

  it("skips what is hidden, inert, disabled or aria-disabled, and the visually hidden", () => {
    const root = tree(`
      <div hidden><button id="hidden">x</button></div>
      <div inert><button id="inert">x</button></div>
      <button id="disabled" disabled>x</button>
      <button id="aria" aria-disabled="true">x</button>
      <span class="sr-only"><a href="#x" id="sr">x</a></span>
      <h2 tabindex="-1" id="heading">x</h2>
      <div role="slider" tabindex="0" id="slider"></div>
      <button id="late">x</button>`);

    expect(firstOperable(root)?.id).toBe("slider");
  });

  it("is null when nothing can be operated, or without a root", () => {
    expect(firstOperable(tree('<div hidden><button>x</button></div><p>text</p>'))).toBeNull();
    expect(firstOperable(null)).toBeNull();
  });
});
