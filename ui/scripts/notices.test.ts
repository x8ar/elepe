// @vitest-environment node
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  BUILD_HELPERS,
  CARGO_ABOUT_INSTALL,
  NPM_PACKAGES,
  checkTauriCli,
  checkWebview2,
  databaseNotices,
  crateNotices,
  installerNotices,
  renderNotices,
  stdNotices,
  unifontNotice,
  viteCore,
} from "./notices.mjs";

type Used = [name: string, version: string];
type Licence = { id: string; text: string; from?: string; by: Used[] };
type OwnFile = { name: string; text: string };

/** A small stand-in for the JSON that cargo-about writes. */
function about(licences: Licence[], extra: Used[] = [], authors: string[] = []) {
  const used = [...licences.flatMap((licence) => licence.by), ...extra];
  const crates = new Map(used.map(([name, version]) => [`${name}@${version}`, { name, version }]));
  return {
    crates: [...crates.values()].map((crate) => ({
      license: "MIT OR Apache-2.0",
      package: { ...crate, authors, manifest_path: `/registry/${crate.name}/Cargo.toml` },
    })),
    licenses: licences.map((licence) => ({
      id: licence.id,
      text: licence.text,
      source_path: licence.from ?? null,
      used_by: licence.by.map(([name, version]) => ({ crate: { name, version } })),
    })),
  };
}

const noFiles = (): OwnFile[] => [];

function notice(name: string, text: string) {
  return { name, version: "1.0.0", licence: "MIT", url: `https://example.org/${name}`, text };
}

function render(crates: ReturnType<typeof notice>[]) {
  return renderNotices({ crates, database: [], std: [], webview2: [], ui: [], installer: [] });
}

function times(text: string, part: string) {
  return text.split(part).length - 1;
}

describe("the Rust crates", () => {
  it("leaves out Elepé's own crates, whatever their version", () => {
    const input = about([
      {
        id: "MIT",
        text: "Copyright A",
        from: "LICENSE",
        by: [
          ["elepe", "1.0.0"],
          ["elepe-core", "9.9.9"],
          ["serde", "1.0.0"],
        ],
      },
    ]);

    expect(crateNotices(input, noFiles).map((n) => n.name)).toEqual(["serde"]);
  });

  it("gives every crate the link where its source can be got", () => {
    const input = about([
      { id: "MPL-2.0", text: "Mozilla", from: "LICENSE", by: [["selectors", "0.36.1"]] },
    ]);

    expect(crateNotices(input, noFiles)).toEqual([
      {
        name: "selectors",
        version: "0.36.1",
        licence: "MIT OR Apache-2.0",
        url: "https://crates.io/crates/selectors/0.36.1",
        text: "Mozilla",
      },
    ]);
  });

  it("takes the crate's own file where cargo-about only has the standard text", () => {
    const input = about([
      {
        id: "MIT",
        text: "Copyright (c) <year> <copyright holders>",
        by: [["windows", "1.0.0"]],
      },
    ]);
    const own = () => [
      { name: "license-apache-2.0", text: "Apache words" },
      { name: "license-mit", text: "Copyright (c) Microsoft" },
    ];

    expect(crateNotices(input, own).map((n) => n.text)).toEqual(["Copyright (c) Microsoft"]);
  });

  it("takes every licence file when no name says which licence it is", () => {
    const input = about([{ id: "ISC", text: "<year> <owner>", by: [["aws", "1.0.0"]] }]);
    const own = () => [{ name: "LICENSE", text: "Copyright Amazon" }];

    expect(crateNotices(input, own).map((n) => n.text)).toEqual(["Copyright Amazon"]);
  });

  it("adds a NOTICE or COPYRIGHT file of a crate to its licence", () => {
    const input = about([
      { id: "MIT", text: "Copyright A", from: "LICENSE-MIT", by: [["utf8", "1.0.0"]] },
    ]);
    const own = () => [
      { name: "COPYRIGHT", text: "Copyright Mozilla" },
      { name: "LICENSE-MIT", text: "Copyright A" },
    ];

    expect(crateNotices(input, own).map((n) => n.text)).toEqual([
      "Copyright A",
      "Copyright Mozilla",
    ]);
  });

  it("says so, with the authors, when a crate ships no licence file", () => {
    const input = about(
      [{ id: "MIT", text: "Standard words", by: [["ts-rs", "1.0.0"]] }],
      [],
      ["A Person"],
    );

    expect(crateNotices(input, noFiles).map((n) => n.text)).toEqual([
      "This crate ships no licence file. The standard text of the licence follows.\n" +
        "Authors named by the crate: A Person\n\nStandard words",
    ]);
  });

  it("drops a source file taken for a licence when the crate has licence files", () => {
    const input = about([
      { id: "MIT", text: "fn main() {}", from: "src/regex.rs", by: [["macros", "1.0.0"]] },
    ]);
    const own = () => [{ name: "LICENSE", text: "Copyright Macros" }];

    expect(crateNotices(input, own).map((n) => n.text)).toEqual(["Copyright Macros"]);
  });

  it("keeps a source file when it is all the crate has", () => {
    const input = about([
      { id: "MIT", text: "// Copyright A", from: "src/lib.rs", by: [["macros", "1.0.0"]] },
    ]);

    expect(crateNotices(input, noFiles).map((n) => n.text)).toEqual(["// Copyright A"]);
  });

  it("stops at a crate with no text", () => {
    const input = about([], [["mystery", "1.0.0"]]);

    expect(() => crateNotices(input, noFiles)).toThrow("no licence text for mystery 1.0.0");
  });
});

describe("the whole file", () => {
  it("prints equal texts once, under the names that share them", () => {
    const out = render([notice("b", "Same words"), notice("a", "Same words\r\n")]);

    expect(times(out, "Same words")).toBe(1);
    expect(out).toContain(
      "a 1.0.0 (MIT) https://example.org/a\nb 1.0.0 (MIT) https://example.org/b\n\nSame words\n",
    );
  });

  it("orders names and groups by code unit, not by the language of the machine", () => {
    const out = render([notice("alpha", "one"), notice("Zeta", "two")]);

    expect(out.indexOf("Zeta 1.0.0")).toBeLessThan(out.indexOf("alpha 1.0.0"));
  });

  it("gives the same bytes for CRLF input in any order", () => {
    const first = render([notice("a", "  One  \r\nTwo\t\r\n\r\n"), notice("b", "Three")]);
    const second = render([notice("b", "Three"), notice("a", "  One\nTwo")]);

    expect(first).toBe(second);
    expect(first).not.toContain("\r");
    expect(first).not.toMatch(/[ \t]$/m);
    expect(first.endsWith("\n")).toBe(true);
    expect(first.endsWith("\n\n")).toBe(false);
    // The indentation of a first line is part of the text.
    expect(first).toContain("\n  One\nTwo\n");
    expect(first).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("has a heading for each of the six parts", () => {
    const out = render([]);

    for (const heading of [
      "Rust crates",
      "Database encryption",
      "Rust standard library",
      "WebView2 loader",
      "UI packages and fonts",
      "Installer and uninstaller",
    ]) {
      expect(out).toContain(`\n${heading}\n`);
    }
  });
});

describe("the list of the standard library", () => {
  const sentence = (...names: string[]) =>
    renderNotices({
      crates: [],
      database: [],
      std: names.map((name) => notice(name, "words")),
      webview2: [],
      ui: [],
      installer: [],
    }).replaceAll("\n", " ");

  it("says which of its crates are only used to build or test the library", () => {
    expect(sentence("adler2", "gmp-mpfr-sys", "rug")).toContain(
      "Some of the crates on it, such as gmp-mpfr-sys and rug, are only used to build " +
        "or test the library and are not in the program.",
    );
  });

  it("names none that is not on the list", () => {
    expect(sentence("adler2")).not.toContain("rug");
  });
});

const tree = `<h2 id="in-tree-files">In-tree files</h2>
<p><b>License:</b> Apache-2.0 OR MIT</p>
<p><b>Copyright:</b> The Rust Project Developers</p>
<p><b>Copyright:</b> 2014 Alex &#34;A&#34; Crichton</p>
<p><b>License:</b> Unicode-3.0</p>
<p><b>Copyright:</b> The Rust Project Developers</p>
`;

function entry(name: string, notices: string) {
  return `<h3>&#128230; ${name}-1.2.3</h3>
<p><b>URL:</b> <a href="https://crates.io/crates/${name}/1.2.3">link</a></p>
<p><b>Authors:</b> Someone</p>
<p><b>License:</b> MIT</p>
${notices}`;
}

function file(text: string) {
  return `<details>
<summary><code>LICENSE-MIT</code></summary>
<pre>
${text}
</pre>
</details>
`;
}

function library(...entries: string[]) {
  return `${tree}<h2 id="out-of-tree-dependencies">Out</h2>\n${entries.join("\n")}</body>`;
}

describe("the Rust standard library", () => {
  it("lists the library itself with the copyright lines of its files", () => {
    const [own] = stdNotices(library());

    expect(own).toMatchObject({ name: "Rust standard library", licence: "Apache-2.0" });
    expect(own?.text).toContain('Copyright: 2014 Alex "A" Crichton');
    expect(times(own?.text ?? "", "Copyright: The Rust Project Developers")).toBe(1);
    expect(own?.text).toContain("Unicode-3.0");
  });

  it("reads each entry and its HTML entities, with CRLF input", () => {
    const html = library(
      entry("adler", file("&#60;a&#64;b&#62; &#x26; &amp;lt; &quot;as is&quot;")),
    ).replaceAll("\n", "\r\n");

    expect(stdNotices(html)[1]).toEqual({
      name: "adler",
      version: "1.2.3",
      licence: "MIT",
      url: "https://crates.io/crates/adler/1.2.3",
      text: '<a@b> & &lt; "as is"\n',
    });
  });

  it("keeps an entry that has no text", () => {
    expect(stdNotices(library(entry("sgx", "")))[1]).toMatchObject({ name: "sgx", text: "" });
  });

  it("throws when an entry is lost", () => {
    const broken = entry("adler", "").replace("<b>URL:</b>", "<b>Home:</b>");

    expect(() => stdNotices(library(broken, entry("other", "")))).toThrow("1 of 2 entries");
  });

  it("throws when a text is lost", () => {
    const changed = file("words").replace("<pre>", '<pre class="x">');

    expect(() => stdNotices(library(entry("adler", changed)))).toThrow("0 of 1 texts");
  });
});

const uiRoot = fileURLToPath(new URL("..", import.meta.url));

type Manifest = { dependencies?: Record<string, string> };

/** The folder of a package as `from` sees it: pnpm links it beside `from`. */
function packageDir(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    try {
      return realpathSync(join(dir, "node_modules", name));
    } catch {
      if (dirname(dir) === dir) throw new Error(`${name} not found`);
    }
  }
}

/** Every package that ships in the UI: each dependency, and theirs. */
function shipped(dir: string, found = new Set<string>()): Set<string> {
  const manifest: Manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    if (found.has(name)) continue;
    found.add(name);
    shipped(packageDir(name, dir), found);
  }
  return found;
}

describe("the UI packages and fonts", () => {
  it("lists every package the UI ships, and no other", () => {
    expect(NPM_PACKAGES.map((p) => p.name).sort()).toEqual([...shipped(uiRoot)].sort());
  });

  // The build writes a little of its own code into the app: Vite a helper for
  // module preloading, its bundler Rolldown a wrapper for CommonJS modules.
  it("lists the build tools that put code into the app", () => {
    expect(BUILD_HELPERS.map((tool) => tool.name)).toEqual(["vite", "rolldown"]);
  });

  it("takes only Vite's own licence from its licence file", () => {
    const whole = "# Vite core license\nMIT words\n\n# Licenses of bundled dependencies\nMore";

    expect(viteCore(whole).trim()).toBe("# Vite core license\nMIT words");
    expect(() => viteCore("MIT words")).toThrow("Vite");
  });

  it("gives Unifont the copyright line of the font, above the OFL", () => {
    expect(unifontNotice("18.0.01", "Copyright Unifont", "OFL words").text).toBe(
      "Copyright Unifont\n\nOFL words",
    );
  });

  it("stops when the font has no copyright line", () => {
    expect(() => unifontNotice("18.0.01", "  ", "OFL words")).toThrow("copyright");
    expect(() => unifontNotice("18.0.01", undefined, "OFL words")).toThrow("copyright");
  });
});

describe("the encryption of the database", () => {
  const texts = { sqlcipher: "the words of SQLCipher", openssl: "the words of OpenSSL" };
  const locked = repo("Cargo.lock").replaceAll("\r\n", "\n");

  it("names both with their versions and texts, for the crates of the lockfile", () => {
    const [sqlcipher, openssl] = databaseNotices(locked, texts);

    expect(sqlcipher).toMatchObject({ name: "SQLCipher", version: "4.14.0", text: texts.sqlcipher });
    expect(openssl).toMatchObject({ name: "OpenSSL", version: "4.1.1", text: texts.openssl });
  });

  it("stops at any other version of a crate that carries one, and at none", () => {
    for (const name of ["libsqlite3-sys", "openssl-src"]) {
      const line = `name = "${name}"\nversion = "`;
      expect(locked).toContain(line);
      expect(() => databaseNotices(locked.replace(line, `${line}9`), texts)).toThrow(name);
      expect(() => databaseNotices(locked.replace(line, `name = "x"\nversion = "`), texts)).toThrow(name);
    }
  });
});

describe("the WebView2 loader", () => {
  const crates = (version: string) => about([], [["webview2-com-sys", version]]);

  it("accepts the crate its licence was read for", () => {
    expect(() => checkWebview2(crates("0.39.1"))).not.toThrow();
  });

  it("stops at any other version of the crate, and at none", () => {
    expect(() => checkWebview2(crates("0.40.0"))).toThrow("0.40.0");
    expect(() => checkWebview2(about([]))).toThrow("webview2-com-sys");
  });
});

const repo = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("the installer and the uninstaller", () => {
  // The lockfile names the CLI twice: under `packages` and under `snapshots`.
  const lock = (version: string) =>
    `packages:\n\n  '@tauri-apps/cli@${version}':\n    engines: {node: '>= 10'}\n\n` +
    `  '@tauri-apps/cli-win32-x64-msvc@${version}':\n\nsnapshots:\n\n  '@tauri-apps/cli@${version}':\n`;

  it("lists what they carry of others, each with its own text", () => {
    const notices = installerNotices({ nsis: "N", tauriUtils: "U", template: "T" });

    expect(notices.map((n) => [n.name, n.version, n.text])).toEqual([
      ["NSIS", "3.11", "N"],
      ["nsis_tauri_utils", "0.5.3", "U"],
      ["Tauri installer template", "2.12.1", "T"],
    ]);
  });

  it("accepts the Tauri CLI those texts were read for", () => {
    expect(() => checkTauriCli(lock("2.12.1"))).not.toThrow();
  });

  it("stops at any other Tauri CLI, and at none", () => {
    expect(() => checkTauriCli(lock("2.13.0"))).toThrow("2.13.0");
    expect(() => checkTauriCli("packages:\n")).toThrow("@tauri-apps/cli");
  });

  it("was looked at for the Tauri CLI of the lockfile", () => {
    expect(() => checkTauriCli(repo("pnpm-lock.yaml"))).not.toThrow();
  });
});

describe("the committed file", () => {
  const file = repo("THIRD-PARTY-NOTICES.txt");

  it("has all six parts", () => {
    for (const heading of [
      "Rust crates",
      "Database encryption",
      "Rust standard library",
      "WebView2 loader",
      "UI packages and fonts",
      "Installer and uninstaller",
    ]) {
      expect(file).toContain(`\n${heading}\n`);
    }
  });

  // The headings are written even over an empty part, so look for the entries:
  // the lines that name a part, its licence and where its source is.
  it("holds an entry of each kind", () => {
    const entries = file.split("\n").filter((line) => / \([^()]+\) https:\/\/\S+$/.test(line));
    const names = [
      "serde",
      "SQLCipher",
      "OpenSSL",
      "Rust standard library",
      "Microsoft.Web.WebView2",
      "GNU Unifont",
      ...NPM_PACKAGES.map((p) => p.name),
      ...BUILD_HELPERS.map((tool) => tool.name),
      "NSIS",
      "nsis_tauri_utils",
      "Tauri installer template",
    ];

    for (const name of names) {
      expect(entries.some((line) => line.startsWith(`${name} `)), name).toBe(true);
    }
  });

  it("lists none of Elepé's own crates, and holds no path of a machine", () => {
    expect(file).not.toMatch(/^elepe(-[a-z]+)? \d/m);
    expect(file).not.toMatch(/[A-Z]:\\Users\\|\/Users\/|\.cargo[\\/]registry/);
    expect(file).not.toContain("\r");
  });
});

describe("the CI job", () => {
  const steps = repo(".github/workflows/ci.yml")
    .split("\n")
    .map((line) => line.trim());

  it("installs cargo-about with the very command the script asks for", () => {
    expect(steps).toContain(`run: ${CARGO_ABOUT_INSTALL}`);
    expect(steps.filter((line) => line.includes("cargo install cargo-about"))).toHaveLength(1);
  });

  it("fetches the locked crates and then checks the file", () => {
    const fetch = steps.indexOf("- run: cargo fetch --locked");
    const check = steps.indexOf("- run: pnpm -C ui notices:check");

    expect(fetch).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(fetch);
  });
});
