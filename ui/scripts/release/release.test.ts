// @vitest-environment node
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { assetName, cargoVersion, checkTag, manifest, releaseNotes, verifySignature } from "./release.mjs";

const root = (path: string) => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)));

const CARGO = '[workspace]\nmembers = []\n\n[workspace.package]\nedition = "2024"\nversion = "1.1.0"\n\n[workspace.dependencies]\nother = { version = "9.9.9" }\n';
const LOG = "# Changelog\n\nWords.\n\n## 1.1.0 (2027-01-15)\n\n### New\n\n- One.\n\n## 1.0.0 (2026-12-21)\n\n- Old.\n";

/** A key and its signatures, in the format of minisign that Tauri writes. */
function key(name = "12345678") {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const id = Buffer.from(name);
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const encode = (text: string) => Buffer.from(text).toString("base64");
  return {
    pub: encode(`untrusted comment: key\n${Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")}\n`),
    sign(bytes: Buffer, comment: string, id = Buffer.from(name)) {
      const signature = sign(null, createHash("blake2b512").update(bytes).digest(), privateKey);
      const global = sign(null, Buffer.concat([signature, Buffer.from(comment)]), privateKey);
      const first = Buffer.concat([Buffer.from("ED"), id, signature]).toString("base64");
      return encode(`untrusted comment: s\n${first}\ntrusted comment: ${comment}\n${global.toString("base64")}\n`);
    },
  };
}

describe("the tag", () => {
  it("reads the version of the workspace and no other", () => {
    expect(cargoVersion(CARGO)).toBe("1.1.0");
    expect(cargoVersion(CARGO.replaceAll("\n", "\r\n"))).toBe("1.1.0");
    expect(() => cargoVersion("[package]\nversion = \"1.0.0\"\n")).toThrow("no version");
  });

  it("is the version with a v, and gives it", () => {
    expect(checkTag("v1.1.0", CARGO)).toBe("1.1.0");
  });

  it.each(["1.1.0", "v1.1.1", "v1.1.0-rc.1", "v01.1.0", "", "v1.1.0\n"])("%j stops the release", (tag) => {
    expect(() => checkTag(tag, CARGO)).toThrow();
  });
});

describe("the notes", () => {
  it("are the part of that version, without its heading", () => {
    expect(releaseNotes(LOG, "1.1.0")).toBe("### New\n\n- One.\n");
    expect(releaseNotes(LOG.replaceAll("\n", "\r\n"), "1.0.0")).toBe("- Old.\n");
  });

  it("stop the release when the version is missing, has no date or says nothing", () => {
    expect(() => releaseNotes(LOG, "1.2.0")).toThrow("1.2.0");
    expect(() => releaseNotes(LOG.replace("2027-01-15", "not released yet"), "1.1.0")).toThrow("date");
    expect(() => releaseNotes("## 1.1.0 (2027-01-15)\n\n## 1.0.0 (2026-12-21)\n\n- Old.\n", "1.1.0")).toThrow("nothing");
    expect(() => releaseNotes(LOG, "1.1")).toThrow();
  });
});

describe("the signature", () => {
  const bytes = Buffer.from("an installer");
  const comment = "timestamp:1\tfile:Elepé_1.1.0_x64-setup.exe\tversion:1.1.0";
  const mine = key();

  it("passes with the key, the bytes and the version", () => {
    expect(() => verifySignature(bytes, mine.sign(bytes, comment), mine.pub, "1.1.0")).not.toThrow();
  });

  it("stops the release with other bytes, another key, or a changed comment", () => {
    const good = mine.sign(bytes, comment);
    expect(() => verifySignature(Buffer.from("another"), good, mine.pub, "1.1.0")).toThrow("file");
    expect(() => verifySignature(bytes, good, key().pub, "1.1.0")).toThrow("file");
    const forged = Buffer.from(Buffer.from(good, "base64").toString().replace("version:1.1.0", "version:1.2.0")).toString("base64");
    expect(() => verifySignature(bytes, forged, mine.pub, "1.2.0")).toThrow("comment");
  });

  it("stops the release when it names another key, as an installed copy does", () => {
    const other = mine.sign(bytes, comment, Buffer.from("87654321"));
    expect(() => verifySignature(bytes, other, mine.pub, "1.1.0")).toThrow("another key");
  });

  it("stops the release with another version, none, or two", () => {
    for (const other of ["version:1.0.0", "file:a", "version:1.1.0\tversion:1.1.0"]) {
      expect(() => verifySignature(bytes, mine.sign(bytes, other), mine.pub, "1.1.0"), other).toThrow("version");
    }
  });

  it("stops the release when it is no signature", () => {
    for (const text of ["", "####", Buffer.from("a\nb").toString("base64")]) {
      expect(() => verifySignature(bytes, text, mine.pub, "1.1.0")).toThrow();
    }
  });

  it("reads what the real key signed: only the version is missing there", () => {
    const pub = JSON.parse(root("src-tauri/tauri.conf.json").toString()).plugins.updater.pubkey;
    const file = Buffer.from(root("src-tauri/tests/fixtures/release-key-check.txt").toString().replaceAll("\r\n", "\n"));
    const signature = root("src-tauri/tests/fixtures/release-key-check.txt.sig").toString();

    expect(() => verifySignature(file, signature, pub, "1.1.0")).toThrow("version");
  });
});

describe("latest.json", () => {
  it("names the version, the date, and an address with no accent", () => {
    expect(assetName("1.1.0")).toBe("Elepe_1.1.0_x64-setup.exe");
    expect(manifest({ version: "1.1.0", signature: "c2ln\n", repository: "x8ar/elepe", date: new Date("2027-01-15T10:00:00.123Z") })).toEqual({
      version: "1.1.0",
      pub_date: "2027-01-15T10:00:00.123Z",
      platforms: {
        "windows-x86_64": {
          signature: "c2ln",
          url: "https://github.com/x8ar/elepe/releases/download/v1.1.0/Elepe_1.1.0_x64-setup.exe",
        },
      },
    });
  });
});
