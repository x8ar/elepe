// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";

/**
 * Pins on the hand-over of round 4 (5.73a): the raw reads of the covers and
 * `expected-30.json`, the palettes, designs and colour roles the orchestrator
 * measured with the approved prototype for the 30 shelf covers. Every case was
 * green from the start; none asserts behaviour of the app, so they carry the
 * fixtures until the cases of 5.73b and 5.73c read them.
 */
interface Expected {
  id: string;
  before: string[];
  colors: string[];
  changed: boolean;
  design: string;
  monochrome: boolean;
  families: number;
  roles: string[];
}

const folder = new URL("./fixtures/", import.meta.url);
const expected = JSON.parse(readFileSync(new URL("expected-30.json", folder), "utf8")) as Expected[];

const CHANGED = ["22BVJ7Phbagnr8hhECDzqk", "4w81uLwtHNI0rgoLYBJCIT", "6qFUIhNdmvQcOBFFSIa46e"];
const HEX = /^#[0-9a-f]{6}$/;
const byId = (id: string) => expected.find((entry) => entry.id === id);

describe("the round 4 hand-over", () => {
  it("each read fixture of the folder is 64 x 64 RGBA: 16,384 bytes (pin, green from the start)", () => {
    const reads = readdirSync(folder).filter((name) => name.endsWith(".rgba"));

    expect(reads.length).toBeGreaterThanOrEqual(8);
    for (const name of reads) expect(statSync(new URL(name, folder)).size, name).toBe(64 * 64 * 4);
  });

  it("expected-30.json lists 30 distinct ids and exactly three have changed true (pin, green from the start)", () => {
    expect(expected).toHaveLength(30);
    expect(new Set(expected.map((entry) => entry.id)).size).toBe(30);
    expect(expected.filter((entry) => entry.changed).map((entry) => entry.id).sort()).toEqual([...CHANGED].sort());
  });

  it("on the other 27 colors equals before, and every colors has 2 or 3 hex colours (pin, green from the start)", () => {
    for (const entry of expected) {
      if (!entry.changed) expect(entry.colors, entry.id).toEqual(entry.before);
      expect([2, 3], entry.id).toContain(entry.colors.length);
      for (const color of entry.colors) expect(color, entry.id).toMatch(HEX);
    }
  });

  it("the five covers of 5.71 that do not change keep the hexes palette.test pins (pin, green from the start)", () => {
    const pinned: [string, string[]][] = [
      ["4HPYO1GUQAP77kq7sC0WvS", ["#aa485b", "#d0cdc2", "#ac9e92"]],
      ["0hytP3RZLub19AIeoiykuw", ["#2ab9ed", "#2c2d9e", "#4378e5"]],
      ["4CD94BoI6vtgW8FRcqb08Y", ["#081c1d", "#71aba5", "#20514f"]],
      ["3XBIEuPt853rX8Fn5DbG5s", ["#f2f3ee", "#020d15"]],
      ["3RZUXlDgrgHwFmCtn93Nku", ["#ffffff", "#000000"]],
    ];

    for (const [id, colors] of pinned) {
      expect(byId(id)?.colors, id).toEqual(colors);
      expect(byId(id)?.changed, id).toBe(false);
    }
  });

  it("before of LOS FLAVORZ equals the hexes palette.test pins today (pin, green from the start)", () => {
    expect(byId("22BVJ7Phbagnr8hhECDzqk")?.before).toEqual(["#f3605a", "#553b3c", "#a94036"]);
  });

  it("the hand-over has every field 5.73c needs: monochrome, families, design and roles (pin, green from the start)", () => {
    for (const entry of expected) {
      expect(typeof entry.monochrome, entry.id).toBe("boolean");
      expect(Number.isInteger(entry.families), entry.id).toBe(true);
      expect(entry.design, entry.id).toMatch(/^[a-z]+$/);
      expect(entry.roles.length, entry.id).toBeGreaterThanOrEqual(2);
      for (const role of entry.roles) expect(entry.colors, entry.id).toContain(role);
    }
  });
});
