// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { build, type UserConfig } from "vite";
import { describe, expect, it } from "vitest";

import config from "../../vite.config";

// Vite inlines an asset under `build.assetsInlineLimit` (4,096 bytes by default) as a `data:` URL. The 3 KB plate font
// (`plate-digits.otf`) was inlined in the built CSS, and the content security policy (`default-src 'self'`, no `font-src`,
// so fonts fall back to `default-src`) refuses `data:` fonts, so the release build drew the plate's counter in a fallback
// face; `pnpm tauri dev` serves the file and never showed it. The policy is NOT loosened: no font is inlined instead.

const ui = fileURLToPath(new URL("../..", import.meta.url));
const conf = JSON.parse(readFileSync(new URL("../../../src-tauri/tauri.conf.json", import.meta.url), "utf8"));

/** A font file in the build, by the extensions Vite knows as fonts. */
const FONTS = ["plate-digits.otf", "face.woff2", "face.woff", "face.ttf"] as const;

/** What a build returns, as far as the check reads it: chunks with code and assets with a source. */
interface Built {
  output: ({ type: "chunk"; fileName: string; code: string } | { type: "asset"; fileName: string; source: string | Uint8Array })[];
}

type InlineLimit = (filePath: string, content: Buffer) => boolean | undefined;
const limit = () => (config as UserConfig).build?.assetsInlineLimit as InlineLimit;

describe("the build config never inlines a font", () => {
  it("answers false for the plate font and for a small .woff2, .woff and .ttf, whatever their size", () => {
    expect(typeof limit()).toBe("function");
    for (const name of FONTS) {
      expect(limit()(`/src/assets/fonts/${name}`, Buffer.alloc(3_000)), name).toBe(false);
      expect(limit()(`/src/assets/fonts/${name}`, Buffer.alloc(100)), name).toBe(false);
    }
  });

  it("matches the extension whatever its case, and not a name that merely contains one", () => {
    expect(limit()("/a/PLATE.OTF", Buffer.alloc(10))).toBe(false);
    // not a font: the default logic applies, which is what returning nothing asks Vite for
    expect(limit()("/a/notes.otf.txt", Buffer.alloc(10))).toBeUndefined();
  });

  it("keeps the default for everything else: a small .png is left to Vite's own limit", () => {
    expect(limit()("/src/assets/sprites/tiny.png", Buffer.alloc(300))).toBeUndefined();
    expect(limit()("/src/assets/sprites/tiny.svg", Buffer.alloc(300))).toBeUndefined();
  });
});

describe("a real build emits every font as a file", () => {
  it(
    "has no data: URL with a font type in any emitted CSS or JS, and plate-digits-<hash>.otf is an emitted asset",
    async () => {
      const result = (await build({
        root: ui,
        configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)),
        logLevel: "silent",
        build: { write: false },
      })) as unknown as Built | Built[];
      const output = (Array.isArray(result) ? result : [result]).flatMap((run) => run.output);
      const text = output.flatMap((item) =>
        item.type === "chunk" ? [[item.fileName, item.code] as const] : /\.css$/.test(item.fileName) ? [[item.fileName, String(item.source)] as const] : [],
      );
      const inlined = text.flatMap(([file, code]) =>
        [...code.matchAll(/data:(?:font\/|application\/(?:x-)?font|application\/vnd\.ms-fontobject)[^"')\s]*/g)].map(
          (match) => `${file}: ${match[0].slice(0, 40)}`,
        ),
      );

      expect(text.some(([file]) => file.endsWith(".css"))).toBe(true);
      expect(inlined).toEqual([]);
      expect(output.map((item) => item.fileName)).toEqual(
        expect.arrayContaining([expect.stringMatching(/^assets\/plate-digits-[\w-]+\.otf$/)]),
      );
    },
    120_000,
  );
});

describe("the content security policy is not loosened (a pin)", () => {
  it("has `default-src 'self'` and no `font-src`, in the release and the dev policy, and no data: for fonts", () => {
    for (const policy of [conf.app.security.csp, conf.app.security.devCsp] as string[]) {
      const directives = Object.fromEntries(
        policy.split(";").map((part) => {
          const [name, ...sources] = part.trim().split(/\s+/);
          return [name, sources];
        }),
      );

      expect(directives["default-src"]).toEqual(["'self'"]);
      expect(directives["font-src"]).toBeUndefined();
      // `data:` is for images only
      expect(directives["img-src"]).toContain("data:");
    }
  });
});
