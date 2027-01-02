// What THIRD-PARTY-NOTICES.txt says, from data only: nothing here reads a file
// or runs a program. `build-notices.mjs` does both.

/** The one version of cargo-about the file is written with, here and in CI. */
export const CARGO_ABOUT_VERSION = "0.9.3";
/** Without the feature cargo installs no program. CI runs this very command. */
export const CARGO_ABOUT_INSTALL = `cargo install cargo-about --version ${CARGO_ABOUT_VERSION} --locked --features cli`;

/** The crate whose loader `notices/webview2-loader.txt` was read for. */
const WEBVIEW2_CRATE = { name: "webview2-com-sys", version: "0.39.1" };
/** The SDK whose loader that crate carries. */
const WEBVIEW2_SDK = "1.0.3800.47";

/**
 * The crates that carry C code of others, which cargo-about does not see: it
 * reads the licence of the crate alone.
 */
const SQLCIPHER_CRATE = { name: "libsqlite3-sys", version: "0.38.2" };
const SQLCIPHER_VERSION = "4.14.0";
const OPENSSL_CRATE = { name: "openssl-src", version: "400.1.1+4.1.1" };

/**
 * The Tauri CLI whose installer was looked at, and the versions it downloads and
 * builds the installer and `uninstall.exe` with. Their licence texts are in
 * `notices/`, so another CLI stops the generator until someone looks again.
 */
const TAURI_CLI_VERSION = "2.12.1";
const NSIS_VERSION = "3.11";
const NSIS_TAURI_UTILS_VERSION = "0.5.3";

/**
 * Every npm package in the shipped UI, with its licence file. A test fails when
 * the UI gains one that is not here.
 */
export const NPM_PACKAGES = [
  { name: "@fontsource/atkinson-hyperlegible", file: "LICENSE" },
  { name: "@tauri-apps/api", file: "LICENSE-MIT" },
  { name: "geist", file: "LICENSE.txt" },
  { name: "react", file: "LICENSE" },
  { name: "react-dom", file: "LICENSE" },
  { name: "scheduler", file: "LICENSE" },
];

/**
 * The build tools whose own code ends up in the app, with their licence files:
 * Vite adds a helper for module preloading, and Rolldown, its bundler, a wrapper
 * for CommonJS modules. Rolldown's second file credits Rollup and esbuild.
 */
export const BUILD_HELPERS = [
  { name: "vite", files: ["LICENSE.md"] },
  { name: "rolldown", files: ["LICENSE", "THIRD-PARTY-LICENSE"] },
];

/**
 * Crates on the list of the standard library that are not in any program: only
 * its test crate `libm-test` asks for them, and the compiler ships no library of
 * either. The file says so, for the names that are on the list.
 */
const BUILD_ONLY = ["gmp-mpfr-sys", "rug"];

/** @typedef {{ name: string, version: string, licence: string, url: string, text: string }} Notice */
/** @typedef {{ name: string, text: string }} OwnFile */

const RULE = "#".repeat(80);
const THIN_RULE = "-".repeat(80);

/** Order by code unit, the same on every machine. */
function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** LF, no spaces at line ends and no empty lines around. */
function tidy(text) {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/^\n+|\n+$/g, "");
}

const LICENCE_FILE = /^(un)?licen[cs]e|^copying/i;
const COPYRIGHT_FILE = /^(notice|copyright)/i;

/**
 * The licence files of a crate that stand for the given licences: those whose
 * name says one of them, or all when a licence has no file of its own name.
 */
function filesFor(ids, files) {
  const licences = files.filter((f) => LICENCE_FILE.test(f.name) && !f.name.endsWith(".spdx"));
  const chosen = new Set();
  for (const id of ids) {
    const word = id.split("-")[0].toLowerCase();
    const named = licences.filter((f) => f.name.toLowerCase().includes(word));
    if (named.length === 0) return licences;
    for (const file of named) chosen.add(file);
  }
  return licences.filter((f) => chosen.has(f));
}

/** The standard text of a licence, for a crate that ships no file. */
function standardText(text, authors) {
  const named = authors.length > 0 ? `\nAuthors named by the crate: ${authors.join(", ")}` : "";
  return `This crate ships no licence file. The standard text of the licence follows.${named}\n\n${text}`;
}

/**
 * The notices of the third-party crates in what cargo-about wrote.
 *
 * cargo-about only knows a licence file by some spellings of its name. Where it
 * found none, it gives the standard text with blanks for the copyright line, so
 * the files of the crate are read instead, through `ownFiles`.
 *
 * @param {(manifestPath: string) => OwnFile[]} ownFiles
 * @returns {Notice[]}
 */
export function crateNotices(aboutJson, ownFiles) {
  const found = new Map();
  for (const licence of aboutJson.licenses) {
    for (const { crate } of licence.used_by) {
      const key = `${crate.name}@${crate.version}`;
      const texts = found.get(key) ?? { read: [], standard: [] };
      (licence.source_path ? texts.read : texts.standard).push(licence);
      found.set(key, texts);
    }
  }

  return aboutJson.crates
    .filter(({ package: crate }) => !crate.name.startsWith("elepe"))
    .flatMap(({ package: crate, license }) => {
      const { read = [], standard = [] } = found.get(`${crate.name}@${crate.version}`) ?? {};
      const files = ownFiles(crate.manifest_path).sort((a, b) => compare(a.name, b.name));
      // cargo-about can take a source file, for the comment at its head, as the
      // licence. A licence file of the crate says it better.
      const hasLicenceFile = files.some((f) => LICENCE_FILE.test(f.name) && !f.name.endsWith(".spdx"));
      const sources = hasLicenceFile ? read.filter((l) => l.source_path.endsWith(".rs")) : [];
      const texts = read.filter((l) => !sources.includes(l)).map((licence) => licence.text);
      const unread = [...standard, ...sources];
      if (unread.length > 0) {
        const ids = unread.map((licence) => licence.id);
        const shipped = filesFor(ids, files);
        texts.push(
          ...(shipped.length > 0
            ? shipped.map((file) => file.text)
            : standard.map((licence) => standardText(licence.text, crate.authors ?? []))),
        );
      }
      if (texts.length === 0) {
        throw new Error(`no licence text for ${crate.name} ${crate.version}`);
      }
      texts.push(...files.filter((f) => COPYRIGHT_FILE.test(f.name)).map((f) => f.text));

      return [...new Set(texts.map(tidy))].map((text) => ({
        name: crate.name,
        version: crate.version,
        licence: license ?? [...read, ...standard].map((l) => l.id).join(" AND "),
        url: `https://crates.io/crates/${crate.name}/${crate.version}`,
        text,
      }));
    });
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(html) {
  return html.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code.startsWith("#x")) return String.fromCodePoint(parseInt(code.slice(2), 16));
    if (code.startsWith("#")) return String.fromCodePoint(Number(code.slice(1)));
    if (code in ENTITIES) return ENTITIES[code];
    throw new Error(`unknown HTML entity ${whole}`);
  });
}

/** The inner text of every match of the first group, decoded. */
function all(html, pattern) {
  return [...html.matchAll(pattern)].map((match) => decode(match[1]).trim());
}

/**
 * The notices of the Rust standard library, from the file that comes with the
 * compiler (`COPYRIGHT-library.html`): the library itself, then every entry of
 * its crates.
 *
 * @returns {Notice[]}
 */
export function stdNotices(html) {
  const parts = html.replace(/\r\n/g, "\n").split('<h2 id="out-of-tree-dependencies">');
  if (parts.length !== 2) throw new Error("the list of crates of the library was not found");
  const [tree, crates] = parts;

  const copyrights = [...new Set(all(tree, /<b>Copyright:<\/b>([\s\S]*?)<\/p>/g))];
  if (copyrights.length === 0) throw new Error("no copyright line of the library was found");
  const licences = [...new Set(all(tree, /<b>License:<\/b>([\s\S]*?)<\/p>/g))];
  const library = {
    name: "Rust standard library",
    version: "",
    licence: "Apache-2.0",
    url: "https://github.com/rust-lang/rust",
    text: [
      "Under the Apache License, Version 2.0, whose text is printed in this part.",
      "",
      ...copyrights.sort(compare).map((line) => `Copyright: ${line}`),
      "",
      `Licences of single files of the library: ${licences.sort(compare).join("; ")}`,
    ].join("\n"),
  };

  const headings = crates.match(/<h3\b/g)?.length ?? 0;
  const entries = [];
  let read = 0;
  for (const entry of crates.split(/<h3\b[^>]*>/).slice(1)) {
    const url = entry.match(/<b>URL:<\/b> <a href="(https:\/\/crates\.io\/crates\/[^"]+)"/)?.[1];
    const licence = all(entry, /<b>License:<\/b>([\s\S]*?)<\/p>/g)[0];
    if (!url || !licence) continue;
    read += 1;

    const [name, version] = url.split("/").slice(-2);
    const texts = [
      // A browser drops the line break that follows `<pre>`, and so do we.
      ...entry.matchAll(/<\/code><\/summary>\s*<pre>\n?([\s\S]*?)<\/pre>/g),
    ].map((match) => decode(match[1]));
    const blocks = entry.match(/<pre\b/g)?.length ?? 0;
    if (texts.length !== blocks) {
      throw new Error(`read ${texts.length} of ${blocks} texts of ${name}`);
    }
    for (const text of texts.length > 0 ? texts : [""]) {
      entries.push({ name, version, licence, url, text });
    }
  }
  if (read !== headings) throw new Error(`read ${read} of ${headings} entries of the library`);

  return [library, ...entries];
}

/** Another version of the crate may carry another loader, under other words. */
export function checkWebview2(aboutJson) {
  const versions = aboutJson.crates
    .filter(({ package: crate }) => crate.name === WEBVIEW2_CRATE.name)
    .map(({ package: crate }) => crate.version);
  if (versions.length !== 1 || versions[0] !== WEBVIEW2_CRATE.version) {
    throw new Error(
      `${WEBVIEW2_CRATE.name} is ${versions.join(", ") || "not there"}, and the loader licence was ` +
        `read for ${WEBVIEW2_CRATE.version}. Read the licence of its SDK again, then change ` +
        "ui/scripts/notices.mjs.",
    );
  }
}

/**
 * SQLCipher and OpenSSL, with the licence files that came with their code.
 *
 * @param {string} lockfile Cargo.lock
 * @param {{ sqlcipher: string, openssl: string }} texts
 * @returns {Notice[]}
 */
export function databaseNotices(lockfile, { sqlcipher, openssl }) {
  const packages = lockfile.replace(/\r\n/g, "\n");
  for (const { name, version } of [SQLCIPHER_CRATE, OPENSSL_CRATE]) {
    const versions = [...packages.matchAll(/^name = "([^"]+)"\nversion = "([^"]+)"$/gm)]
      .filter((match) => match[1] === name)
      .map((match) => match[2]);
    if (versions.length !== 1 || versions[0] !== version) {
      throw new Error(
        `${name} is ${versions.join(", ") || "not there"}, and the licence of the code it ` +
          `carries was read for ${version}. Read it again, then change ui/scripts/notices.mjs.`,
      );
    }
  }
  const opensslVersion = OPENSSL_CRATE.version.split("+")[1];
  return [
    {
      name: "SQLCipher",
      version: SQLCIPHER_VERSION,
      licence: "BSD-3-Clause",
      url: `https://github.com/sqlcipher/sqlcipher/tree/v${SQLCIPHER_VERSION}`,
      text: sqlcipher,
    },
    {
      name: "OpenSSL",
      version: opensslVersion,
      licence: "Apache-2.0",
      url: `https://github.com/openssl/openssl/tree/openssl-${opensslVersion}`,
      text: openssl,
    },
  ];
}

/** The CLI builds the installer, so what it carries changes with the CLI. */
export function checkTauriCli(lockfile) {
  const found = lockfile.matchAll(/^ {2}'@tauri-apps\/cli@([^'(]+)/gm);
  const versions = [...new Set([...found].map((match) => match[1]))];
  if (versions.length !== 1 || versions[0] !== TAURI_CLI_VERSION) {
    throw new Error(
      `@tauri-apps/cli is ${versions.join(", ") || "not there"}, and what the installer ` +
        `carries was looked at for ${TAURI_CLI_VERSION}. Look again (docs/development.md), ` +
        "then change ui/scripts/notices.mjs.",
    );
  }
}

/**
 * What the installer and `uninstall.exe` carry of others, besides the program.
 *
 * @param {{ nsis: string, tauriUtils: string, template: string }} texts
 * @returns {Notice[]}
 */
export function installerNotices({ nsis, tauriUtils, template }) {
  return [
    {
      name: "NSIS",
      version: NSIS_VERSION,
      licence: "Zlib, bzip2 and CPL-1.0",
      url: `https://sourceforge.net/projects/nsis/files/NSIS%203/${NSIS_VERSION}/`,
      text: nsis,
    },
    {
      name: "nsis_tauri_utils",
      version: NSIS_TAURI_UTILS_VERSION,
      licence: "MIT OR Apache-2.0",
      url: `https://github.com/tauri-apps/nsis-tauri-utils/tree/nsis_tauri_utils-v${NSIS_TAURI_UTILS_VERSION}`,
      text: tauriUtils,
    },
    {
      name: "Tauri installer template",
      version: TAURI_CLI_VERSION,
      licence: "MIT OR Apache-2.0",
      url: `https://github.com/tauri-apps/tauri/tree/tauri-cli-v${TAURI_CLI_VERSION}/crates/tauri-bundler`,
      text: template,
    },
  ];
}

/** @returns {Notice} */
export function webview2Notice(text) {
  return {
    name: "Microsoft.Web.WebView2 (the WebView2 loader)",
    version: WEBVIEW2_SDK,
    licence: "BSD-3-Clause",
    url: `https://www.nuget.org/packages/Microsoft.Web.WebView2/${WEBVIEW2_SDK}`,
    text,
  };
}

/**
 * The OFL text of Unifont names no holder, so the line comes from the font.
 *
 * @returns {Notice}
 */
export function unifontNotice(version, copyright, ofl) {
  if (!copyright?.trim()) throw new Error("the Unifont file has no copyright line");
  return {
    name: "GNU Unifont",
    version,
    licence: "OFL-1.1",
    url: "https://unifoundry.com/unifont/",
    text: `${copyright.trim()}\n\n${ofl}`,
  };
}

/**
 * Vite's licence file goes on with those of the code inside its own package,
 * which is not what it puts into an app.
 */
export function viteCore(licenceFile) {
  const [core, rest] = licenceFile.split("# Licenses of bundled dependencies");
  if (rest === undefined) throw new Error("Vite's licence file is not laid out as it was");
  return core;
}

/** What the file says above the list of the standard library. */
function aboutLibrary(notices) {
  const built = BUILD_ONLY.filter((name) => notices.some((notice) => notice.name === name));
  const about = "This is the list that comes with the compiler.";
  if (built.length === 0) return about;
  return (
    `${about}\nSome of the crates on it, such as ${built.join(" and ")}, are only used to build\n` +
    "or test the library and are not in the program."
  );
}

/** One part: each different text once, under everything that carries it. */
function renderPart(heading, about, notices) {
  const groups = new Map();
  for (const notice of notices) {
    const text = tidy(notice.text) || "No licence text is given. See the link for the licence.";
    const name = [notice.name, notice.version].filter(Boolean).join(" ");
    const names = groups.get(text) ?? new Set();
    groups.set(text, names.add(`${name} (${notice.licence}) ${notice.url}`));
  }
  const blocks = [...groups]
    .map(([text, names]) => ({ names: [...names].sort(compare).join("\n"), text }))
    .sort((a, b) => compare(a.names, b.names) || compare(a.text, b.text))
    .map(({ names, text }) => `${THIN_RULE}\n${names}\n\n${text}`);

  return [`${RULE}\n${heading}\n${RULE}\n\n${about}`, ...blocks].join("\n\n");
}

/**
 * @param {{ crates: Notice[], database: Notice[], std: Notice[], webview2: Notice[], ui: Notice[],
 *   installer: Notice[] }} parts
 * @returns {string} plain text with LF line ends and one final newline
 */
export function renderNotices(parts) {
  return (
    [
      "Third-party notices",
      "Elepé is built with the work of others. This file holds their copyright lines\n" +
        "and licence texts. The source of each part can be got from the link beside its\n" +
        "name.",
      renderPart("Rust crates", "The crates in the Windows program.", parts.crates),
      renderPart(
        "Database encryption",
        "SQLCipher, which is SQLite with encryption, and the part of OpenSSL it uses.",
        parts.database,
      ),
      renderPart("Rust standard library", aboutLibrary(parts.std), parts.std),
      renderPart("WebView2 loader", "From the Microsoft WebView2 SDK.", parts.webview2),
      renderPart(
        "UI packages and fonts",
        "What the screen is drawn with. Vite and Rolldown build it, and put a little\n" +
          "code of their own into it.",
        parts.ui,
      ),
      renderPart(
        "Installer and uninstaller",
        "What the installer and uninstall.exe carry besides the program: NSIS, with\n" +
          "its System, nsDialogs, NSISdl, StartMenu and LangDLL plugins, the Tauri\n" +
          "plugin and the Tauri installer script. The Tauri plugin is built with the\n" +
          "crates semver and windows-sys, which are also among the Rust crates.",
        parts.installer,
      ),
    ].join("\n\n") + "\n"
  );
}
