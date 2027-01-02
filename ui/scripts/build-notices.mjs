// CLI: `pnpm notices` writes THIRD-PARTY-NOTICES.txt;
// `pnpm -C ui notices:check` fails if the committed file is stale.
//
// It needs cargo-about at the version below and the locked crates on the disk
// (`cargo fetch --locked`). It uses no network.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as fontkit from "fontkit";

import {
  BUILD_HELPERS,
  CARGO_ABOUT_INSTALL,
  CARGO_ABOUT_VERSION,
  NPM_PACKAGES,
  checkTauriCli,
  checkWebview2,
  crateNotices,
  databaseNotices,
  installerNotices,
  renderNotices,
  stdNotices,
  unifontNotice,
  viteCore,
  webview2Notice,
} from "./notices.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const ui = join(root, "ui");
const unifont = join(ui, "src/assets/fonts/unifont");
const target = join(root, "THIRD-PARTY-NOTICES.txt");

const read = (path) => readFileSync(path, "utf8");

/** Runs a fixed program with a list of arguments, with no shell. */
function run(program, args) {
  return execFileSync(program, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

function cargoAbout() {
  let version = "";
  try {
    version = run("cargo", ["about", "--version"]).trim();
  } catch {
    // Not installed: said below.
  }
  if (version !== `cargo-about ${CARGO_ABOUT_VERSION}`) {
    throw new Error(`cargo-about ${CARGO_ABOUT_VERSION} is needed. Run \`${CARGO_ABOUT_INSTALL}\`.`);
  }

  // Through a file: the tool refuses to write into a pipe under PowerShell.
  const folder = mkdtempSync(join(tmpdir(), "elepe-notices-"));
  try {
    const out = join(folder, "about.json");
    run("cargo", [
      "about",
      "generate",
      "--frozen",
      "--fail",
      "--format",
      "json",
      "--config",
      "about.toml",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--output-file",
      out,
    ]);
    return JSON.parse(read(out));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The files of a crate that may hold a licence or a copyright line. */
function ownFiles(manifestPath) {
  const folder = dirname(manifestPath);
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^((un)?licen[cs]e|copying|notice|copyright)/i.test(entry.name))
    .map((entry) => ({ name: entry.name, text: read(join(folder, entry.name)) }));
}

/** Packages that are not ours to name: pnpm links each beside the one that asks for it. */
const BESIDE = { scheduler: "react-dom", rolldown: "vite" };

function packageDir(name) {
  const asker = BESIDE[name];
  const from = asker
    ? dirname(realpathSync(join(ui, "node_modules", asker)))
    : join(ui, "node_modules");
  return join(from, name);
}

/** One notice for each licence file of a package. */
function packageNotices({ name, files }) {
  const folder = packageDir(name);
  const { version, license } = JSON.parse(read(join(folder, "package.json")));
  return files.map((file) => {
    const text = read(join(folder, file));
    return {
      name,
      version,
      licence: license,
      url: `https://www.npmjs.com/package/${name}/v/${version}`,
      text: name === "vite" ? viteCore(text) : text,
    };
  });
}

function uiNotices() {
  const packages = [
    ...NPM_PACKAGES.map(({ name, file }) => ({ name, files: [file] })),
    ...BUILD_HELPERS,
  ].flatMap(packageNotices);

  const fonts = readdirSync(unifont).filter((name) => name.endsWith(".otf"));
  if (fonts.length !== 1) throw new Error(`expected one Unifont file, found ${fonts.length}`);
  const version = fonts[0].match(/^unifont-(.+)\.otf$/)?.[1];
  const font = fontkit.openSync(join(unifont, fonts[0]));

  return [...packages, unifontNotice(version, font.copyright, read(join(unifont, "OFL-1.1.txt")))];
}

function installer() {
  const text = (name) => read(join(ui, "scripts/notices", name));
  return installerNotices({
    nsis: text("nsis.txt"),
    tauriUtils: text("nsis-tauri-utils.txt"),
    template: text("tauri-installer-template.txt"),
  });
}

function database() {
  const text = (name) => read(join(ui, "scripts/notices", name));
  return databaseNotices(read(join(root, "Cargo.lock")), {
    sqlcipher: text("sqlcipher.txt"),
    openssl: text("openssl.txt"),
  });
}

function build() {
  checkTauriCli(read(join(root, "pnpm-lock.yaml")));
  const about = cargoAbout();
  checkWebview2(about);
  const sysroot = run("rustc", ["--print", "sysroot"]).trim();

  return renderNotices({
    crates: crateNotices(about, ownFiles),
    database: database(),
    std: stdNotices(read(join(sysroot, "share/doc/rust/COPYRIGHT-library.html"))),
    webview2: [webview2Notice(read(join(ui, "scripts/notices/webview2-loader.txt")))],
    ui: uiNotices(),
    installer: installer(),
  });
}

const notices = build();

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = read(target);
  } catch {
    // Missing file counts as stale.
  }
  if (current !== notices) {
    console.error("THIRD-PARTY-NOTICES.txt is stale. Run `pnpm notices`.");
    process.exit(1);
  }
} else {
  writeFileSync(target, notices);
  console.log(`wrote ${target}`);
}
