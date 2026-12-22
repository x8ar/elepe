import { isEscapePress } from "./escape";

describe("isEscapePress", () => {
  it("is the press of Escape", () => {
    expect(isEscapePress({ key: "Escape", repeat: false })).toBe(true);
  });

  it("is not a repeat of a held Escape", () => {
    expect(isEscapePress({ key: "Escape", repeat: true })).toBe(false);
  });

  it("is no other key", () => {
    for (const key of ["Enter", "Esc", " ", "PageDown"]) {
      expect(isEscapePress({ key, repeat: false }), key).toBe(false);
    }
  });
});
