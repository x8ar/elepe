// The box for the Client ID: the one text field of the app. Made-up IDs only.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { firstOperable } from "../window/screenFocus";
import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import { textMetrics, type Face } from "../window/textMetrics";
import { boxWidth, ClientIdBox } from "./ClientIdBox";

const ID = "0123456789abcdef0123456789abcdef";
const HEX = [..."0123456789abcdefABCDEF"];

function setup(value = "") {
  const onChange = vi.fn();
  const onConnect = vi.fn();
  function Held() {
    const [text, setText] = useState(value);
    return (
      <ClientIdBox
        value={text}
        onChange={(next) => {
          onChange(next);
          setText(next);
        }}
        onConnect={onConnect}
      />
    );
  }
  const view = render(<Held />);
  const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Client ID" });
  return { ...view, box, onChange, onConnect };
}

describe("ClientIdBox", () => {
  it("is a box of two rows, with its name, that starts with what it is given: empty", () => {
    const { box } = setup();

    expect(box.value).toBe("");
    expect(box.rows).toBe(2);
    expect(box.tagName).toBe("TEXTAREA");
  });

  it("neither cuts, corrects nor completes what is typed", () => {
    const { box } = setup();

    expect(box).not.toHaveAttribute("maxlength");
    expect(box).toHaveAttribute("spellcheck", "false");
    expect(box).toHaveAttribute("autocapitalize", "off");
    expect(box).toHaveAttribute("autocomplete", "off");
    expect(box).toHaveAttribute("autocorrect", "off");
  });

  it("takes a paste of 40 characters whole, and connects for none of it", async () => {
    const user = userEvent.setup();
    const { box, onChange, onConnect } = setup();
    const long = `${ID}01234567`;

    await user.click(box);
    await user.paste(long);

    expect(box.value).toBe(long);
    expect(onChange).toHaveBeenLastCalledWith(long);
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("connects with Enter, and writes no line break", async () => {
    const user = userEvent.setup();
    const { box, onConnect } = setup(ID);

    await user.click(box);
    await user.keyboard("{Enter}");

    expect(onConnect).toHaveBeenCalledTimes(1);
    expect(box.value).toBe(ID);
  });

  it("leaves an Enter that ends a composition alone", () => {
    const { box, onConnect } = setup(ID);

    fireEvent.keyDown(box, { key: "Enter", isComposing: true });

    expect(onConnect).not.toHaveBeenCalled();
  });

  it("puts its inner position back at the top, which a long text can push", () => {
    const { box } = setup(ID.repeat(3));
    box.scrollTop = 12;

    fireEvent.scroll(box);

    expect(box.scrollTop).toBe(0);
  });

  it("is the first key of its page for the focus of the screen", () => {
    const { container, box } = setup();

    expect(firstOperable(container)).toBe(box);
  });

  it.each([2, 3, 4].flatMap((scale) => (["pixel", "accessible"] as Face[]).map((face) => [scale, face] as const)))(
    "at %ix %s is as wide as two rows of a Client ID need",
    (scale, face) => {
      const metrics = textMetrics(scale, face);
      const widest = Math.max(...HEX.map((digit) => metrics.width(digit)));
      // At 3x a box as wide as the panel would hold the whole ID in one row.
      const expected = scale === 3 ? Math.ceil(18 * widest) + 6 : 172;

      render(
        <TextMetricsContext.Provider value={textMetricsValue(scale, face)}>
          <ClientIdBox value="" onChange={() => undefined} onConnect={() => undefined} />
        </TextMetricsContext.Provider>,
      );

      expect(boxWidth(metrics)).toBe(expected);
      expect(expected).toBeLessThanOrEqual(172);
      expect(screen.getByRole("textbox").style.getPropertyValue("--box-w")).toBe(String(expected));
    },
  );
});
