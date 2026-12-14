import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";

import { ActionsSlot } from "../Actions";
import { speakerSpots } from "../../../../scripts/art/layout.mjs";
import { SPEAKER_LOUD, SPEAKER_QUIET } from "../../../../scripts/art/sheets/glyphs.mjs";
import { layers } from "../scene/layout";
import { FaderView, type FaderViewProps } from "./FaderView";
import { cx } from "./fader";

const PX = 3;
const level = (percent: number) => ({ kind: "level", percent }) as const;

/** The strip the fader's notice goes to, as the turntable provides it. */
function Strip({ children }: { children: ReactNode }) {
  return (
    <ActionsSlot.Provider value={document.body}>{children}</ActionsSlot.Provider>
  );
}

function setup(props: Partial<FaderViewProps> = {}) {
  const onInput = vi.fn();
  const view = render(
    <Strip>
      <FaderView shown={level(40)} onInput={onInput} {...props} />
    </Strip>,
  );
  const slider = screen.getByRole("slider", { name: "Volume" });
  // jsdom has no layout: the fader box is the layout rectangle at 3 device px per art px.
  slider.getBoundingClientRect = () =>
    ({ left: 100, top: 0, width: layers.volume.w * PX, height: layers.volume.h * PX }) as DOMRect;
  return { onInput, slider, view, rerender: view.rerender };
}

/** The client x at the middle of an art column. */
const clientXOf = (column: number) => 100 + (column - layers.volume.x + 0.5) * PX;
const cap = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-layer="fader-cap"]');
const prop = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);

describe("FaderView", () => {
  it("is a slider named Volume with its range and value", () => {
    const { slider } = setup();
    expect(slider).toHaveAttribute("aria-valuemin", "0");
    expect(slider).toHaveAttribute("aria-valuemax", "100");
    expect(slider).toHaveAttribute("aria-valuenow", "40");
    expect(slider).not.toHaveAttribute("aria-disabled");
    expect(slider).toHaveAttribute("tabindex", "0");
  });

  it("draws the fader cap at the level, idle", () => {
    const { view } = setup();
    const el = cap(view.container)!;
    expect(prop(el, "--x")).toBe(String(cx(40) - 4 - layers.volume.x));
    expect(prop(el, "--y")).toBe(String(239 - layers.volume.y));
    expect(prop(el, "--frame")).toBe("0");
  });

  it("jumps to the pointer on press, follows the drag and shows the cap held", () => {
    const { slider, onInput, view } = setup();
    fireEvent.pointerDown(slider, { clientX: clientXOf(cx(75)), pointerId: 1 });
    // 101 values over 63 columns: the cap lands on the pressed column.
    expect(cx(onInput.mock.lastCall![0] as number)).toBe(cx(75));
    expect(prop(cap(view.container)!, "--frame")).toBe("1");

    fireEvent.pointerMove(slider, { clientX: clientXOf(cx(20)), pointerId: 1 });
    expect(cx(onInput.mock.lastCall![0] as number)).toBe(cx(20));

    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(prop(cap(view.container)!, "--frame")).toBe("0");
  });

  it("clamps a drag beyond either end of the slot", () => {
    const { slider, onInput } = setup();
    fireEvent.pointerDown(slider, { clientX: clientXOf(layers.volume.x), pointerId: 1 });
    expect(onInput).toHaveBeenLastCalledWith(0);
    fireEvent.pointerMove(slider, { clientX: clientXOf(layers.volume.x + 85), pointerId: 1 });
    expect(onInput).toHaveBeenLastCalledWith(100);
  });

  it("ignores a pointer that moves without being pressed", () => {
    const { slider, onInput } = setup();
    fireEvent.pointerMove(slider, { clientX: clientXOf(40), pointerId: 1 });
    expect(onInput).not.toHaveBeenCalled();
  });

  it("follows a change made outside Elepé without asking for anything", () => {
    const { rerender, slider, onInput, view } = setup();
    rerender(
      <Strip>
        <FaderView shown={level(20)} onInput={onInput} />
      </Strip>,
    );
    expect(slider).toHaveAttribute("aria-valuenow", "20");
    expect(prop(cap(view.container)!, "--x")).toBe(String(cx(20) - 4 - layers.volume.x));
    expect(onInput).not.toHaveBeenCalled();
  });

  it.each([
    ["ArrowRight", 45],
    ["ArrowUp", 45],
    ["ArrowLeft", 35],
    ["ArrowDown", 35],
    ["PageUp", 50],
    ["PageDown", 30],
    ["Home", 0],
    ["End", 100],
  ])("%s asks for %i from 40", async (key, expected) => {
    const user = userEvent.setup();
    const { slider, onInput } = setup();
    slider.focus();
    await user.keyboard(`{${key}}`);
    expect(onInput).toHaveBeenCalledWith(expected);
  });

  it("draws a focus ring round the slider, not the browser outline", () => {
    const { slider } = setup();
    expect(slider.closest(".focus-ring")).not.toBeNull();
  });

  it("the fader focus ring is 1 art px from each speaker glyph", () => {
    const { slider } = setup();
    const ring = slider.closest<HTMLElement>(".focus-ring")!;
    const box = { x: Number(prop(ring, "--x")), w: Number(prop(ring, "--w")) };
    const { quiet, loud } = speakerSpots({ layers });
    // the ring's two pixels, mist then ink, are drawn outside its box
    const airLeft = quiet.x - box.x;
    const airRight = box.x + box.w - (loud.x + SPEAKER_LOUD[0]!.length);

    expect([airLeft, airRight]).toEqual([1, 1]);
    expect(quiet.x + SPEAKER_QUIET[0]!.length).toBeLessThan(box.x + box.w);
    // the ring is wider than the slider by the air on each side; the slider keeps the layout's box
    expect(ring).toHaveClass("fader-ring");
    expect([box.x, box.w]).toEqual([layers.volume.x - 1, layers.volume.w + 2]);
  });

  it.each([
    [{ kind: "unsupported" }, "This device cannot change volume"],
    [{ kind: "no_device" }, "No device available"],
    [{ kind: "checking" }, "Checking the volume"],
  ] as const)("is disabled and says why for %o", async (shown, text) => {
    const user = userEvent.setup();
    const { slider, onInput, view } = setup({ shown });
    expect(slider).toHaveAttribute("aria-disabled", "true");
    expect(slider).not.toHaveAttribute("aria-valuenow");
    expect(slider).toHaveAttribute("aria-valuetext", text);
    expect(cap(view.container)).toBeNull();

    slider.focus();
    expect(slider).toHaveFocus();
    await user.keyboard("{ArrowRight}{End}");
    fireEvent.pointerDown(slider, { clientX: clientXOf(50), pointerId: 1 });
    expect(onInput).not.toHaveBeenCalled();
  });

  it("tells no failure itself: the display does", () => {
    setup();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
