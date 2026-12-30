// @vitest-environment node
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url));
const b64 = (text: string) => Buffer.from(text).toString("base64");

let root: string;
const at = (path: string) => join(root, path);
/** Runs the command as the workflow does: its exit code and what it says. */
function run(...args: string[]) {
  try {
    const out = execFileSync(process.execPath, [CLI, ...args], {
      cwd: root,
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, GITHUB_REPOSITORY: "x8ar/scratch" },
    });
    return { code: 0, text: out };
  } catch (error) {
    const { status, stderr } = error as { status: number; stderr: string };
    return { code: status, text: stderr };
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "elepe-release-"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const id = Buffer.from("12345678");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const pubkey = b64(`untrusted comment: k\n${Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")}\n`);
  mkdirSync(at("src-tauri"));
  mkdirSync(at("in"));
  writeFileSync(at("Cargo.toml"), '[workspace.package]\nversion = "1.1.0"\n');
  writeFileSync(at("CHANGELOG.md"), "# Changelog\n\n## 1.1.0 (2027-01-15)\n\n- One.\n");
  writeFileSync(at("src-tauri/tauri.conf.json"), JSON.stringify({ plugins: { updater: { pubkey } } }));
  const bytes = Buffer.from("an installer");
  writeFileSync(at("in/setup.exe"), bytes);
  const own = sign(null, createHash("blake2b512").update(bytes).digest(), privateKey);
  const comment = "timestamp:1\tfile:setup.exe\tversion:1.1.0";
  const global = sign(null, Buffer.concat([own, Buffer.from(comment)]), privateKey).toString("base64");
  const first = Buffer.concat([Buffer.from("ED"), id, own]).toString("base64");
  writeFileSync(at("in/setup.exe.sig"), b64(`untrusted comment: s\n${first}\ntrusted comment: ${comment}\n${global}\n`));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("check", () => {
  it("gives the version of the tag", () => {
    expect(run("check", "v1.1.0")).toEqual({ code: 0, text: "1.1.0\n" });
  });

  it("stops with the reason", () => {
    const other = run("check", "v1.2.0");
    expect(other.code).toBe(1);
    expect(other.text).toContain("v1.1.0");
    writeFileSync(at("CHANGELOG.md"), "## 1.1.0 (not released yet)\n\n- One.\n");
    expect(run("check", "v1.1.0").code).toBe(1);
  });
});

describe("prepare", () => {
  it("leaves the four files of a release, by the names they are published by", () => {
    expect(run("prepare", "v1.1.0", "in", "out").code).toBe(0);

    expect(readdirSync(at("out")).sort()).toEqual(["Elepe_1.1.0_x64-setup.exe", "Elepe_1.1.0_x64-setup.exe.sig", "latest.json", "notes.md"]);
    expect(readFileSync(at("out/Elepe_1.1.0_x64-setup.exe"), "utf8")).toBe("an installer");
    expect(readFileSync(at("out/notes.md"), "utf8")).toBe("- One.\n");
    const latest = JSON.parse(readFileSync(at("out/latest.json"), "utf8"));
    expect(latest.version).toBe("1.1.0");
    expect(latest.platforms["windows-x86_64"]).toEqual({
      signature: readFileSync(at("in/setup.exe.sig"), "utf8"),
      url: "https://github.com/x8ar/scratch/releases/download/v1.1.0/Elepe_1.1.0_x64-setup.exe",
    });
  });

  it("leaves nothing when the file is not the signed one, or there are two", () => {
    writeFileSync(at("in/setup.exe"), "another");
    expect(run("prepare", "v1.1.0", "in", "out").code).toBe(1);
    writeFileSync(at("in/second.exe"), "a second");
    expect(run("prepare", "v1.1.0", "in", "out").text).toContain("one installer");
    expect(existsSync(at("out"))).toBe(false);
  });
});

it("says how it is used with any other words", () => {
  expect(run("publish", "v1.1.0").code).toBe(1);
  expect(run().text).toContain("check <tag>");
});
