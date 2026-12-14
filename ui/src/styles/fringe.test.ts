// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { decodePng } from "../../scripts/art/png.mjs";

/** A decoded image: RGBA, four bytes a pixel. */
interface Image {
  width: number;
  height: number;
  data: Uint8Array;
}

/** A style sheet without comments, `@import` and `@font-face` (the fixture page loads no fonts). */
const sheet = (name: string) =>
  readFileSync(join(import.meta.dirname, name), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]+;/g, "")
    .replace(/@font-face\s*\{[^}]*\}/g, "");
const base = sheet("base.css");
const tokens = sheet("tokens.css");

/** The declarations of the rule with exactly this selector, or "" when there is none. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

/** The text of the app is drawn in grayscale: the property Chromium on Windows listens to, and the hint that works there. */
const GRAYSCALE = [/-webkit-font-smoothing:\s*antialiased/, /will-change:\s*transform/];

describe("the text style rule (G3 F14)", () => {
  it("the text style rule asks for grayscale antialiasing", () => {
    const root = rule(base, "#root");

    for (const declaration of GRAYSCALE) expect(root).toMatch(declaration);
  });

  it("is on the one element every view, the top bar and the settings panel are inside", () => {
    // index.html mounts the app in #root: one rule reaches all the text and none of it needs its own.
    const html = readFileSync(join(import.meta.dirname, "../../index.html"), "utf8");

    expect(html).toMatch(/<div id="root"><\/div>/);
  });
});

/** The browsers that paint text as Windows does, found on this machine (none on a machine without one). */
function browser(): string | null {
  const candidates = [
    process.env.ELEPE_BROWSER,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  return candidates.find((path): path is string => !!path && existsSync(path)) ?? null;
}

/** A page of the app's own palette and base sheet with text on the page and on an opaque panel. */
const page = (sheetText: string) => `<!doctype html><meta charset="utf-8"><style>${tokens}${sheetText}
.line { position: absolute; left: 8px; font: 20px Arial; }
.panel { position: absolute; left: 0; top: 80px; width: 400px; height: 60px; background: var(--elepe-color-shade); }
</style>
<div id="root">
<div class="line" style="top: 8px; color: var(--elepe-color-mist)">Flip Drop Close Put on the turntable</div>
<div class="panel"><div class="line" style="top: 10px; color: var(--elepe-color-mist)">Listening history 12:34 of 45:00</div></div>
</div>`;

/** Hex colour to channels. */
const channels = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));

/**
 * The pixels of `png` whose colour is not on the line between the text colour and the colour under
 * it: an antialiased edge of grayscale text is a blend of the two, a ClearType edge has a channel of
 * its own.
 */
function fringePixels(png: Image, under: string, text: string, rows: [number, number]): number {
  const back = channels(under);
  const front = channels(text);
  const span = front.map((value, index) => value - back[index]!);
  const length = span.reduce((sum, value) => sum + value * value, 0);
  let found = 0;
  for (let y = rows[0]; y < rows[1]; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const at = (y * png.width + x) * 4;
      const pixel = [0, 1, 2].map((index) => png.data[at + index]!);
      const along = pixel.reduce((sum, value, index) => sum + (value - back[index]!) * span[index]!, 0) / length;
      if (along < 0.05 || along > 0.95) continue;
      const off = pixel.map((value, index) => Math.abs(value - (back[index]! + along * span[index]!)));
      if (Math.max(...off) > 12) found += 1;
    }
  }
  return found;
}

/** Paints the page in the browser, and counts the coloured pixels in the text crops on the page and on the panel. */
function scan(exe: string, html: string): number {
  const dir = mkdtempSync(join(tmpdir(), "elepe-fringe-"));
  try {
    mkdirSync(join(dir, "profile"));
    writeFileSync(join(dir, "page.html"), html);
    execFileSync(
      exe,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        `--user-data-dir=${join(dir, "profile")}`,
        "--window-size=400,160",
        `--screenshot=${join(dir, "page.png")}`,
        pathToFileURL(join(dir, "page.html")).href,
      ],
      { stdio: "ignore", timeout: 25_000 },
    );
    const png: Image = decodePng(readFileSync(join(dir, "page.png")));
    const mist = "#dde3cf";
    return (
      fringePixels(png, "#1c211d", mist, [8, 40]) + fringePixels(png, "#4b5747", mist, [90, 125])
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("text in a real browser (G3 F14)", () => {
  const exe = browser();

  it.skipIf(!exe)(
    "a real-browser pixel scan of text crops finds no coloured fringe pixel",
    (context) => {
      // The control is the same page without the rule: if this browser draws no coloured edge there
      // either, it cannot tell the rule's work and the check does not run (Linux, a remote machine).
      const withoutRule = base.replace(/-webkit-font-smoothing:[^;]*;|will-change:[^;]*;/g, "");
      if (scan(exe!, page(withoutRule)) === 0) context.skip();

      expect(scan(exe!, page(base))).toBe(0);
    },
    60_000,
  );
});
