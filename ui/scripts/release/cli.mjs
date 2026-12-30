// The steps of .github/workflows/release.yml that decide something. From the root of the repository:
//   node ui/scripts/release/cli.mjs check <tag>                    the version, or why the tag cannot be released
//   node ui/scripts/release/cli.mjs prepare <tag> <folder> <out>   the files to publish, from the signed installer in <folder>
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { assetName, checkTag, manifest, releaseNotes, verifySignature } from "./release.mjs";

const text = (path) => readFileSync(path, "utf8");

function check(tag) {
  const version = checkTag(tag, text("Cargo.toml"));
  return { version, notes: releaseNotes(text("CHANGELOG.md"), version) };
}

function prepare(tag, folder, out) {
  const { version, notes } = check(tag);
  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) throw new Error("GITHUB_REPOSITORY does not say where it is published");
  const found = readdirSync(folder).filter((name) => name.endsWith(".exe"));
  if (found.length !== 1) throw new Error(`expected one installer in ${folder}, found ${found.length}`);
  const installer = join(folder, found[0]);
  const signature = text(`${installer}.sig`);
  const { pubkey } = JSON.parse(text("src-tauri/tauri.conf.json")).plugins.updater;
  verifySignature(readFileSync(installer), signature, pubkey, version);

  mkdirSync(out, { recursive: true });
  const published = join(out, assetName(version));
  copyFileSync(installer, published);
  copyFileSync(`${installer}.sig`, `${published}.sig`);
  const latest = manifest({ version, signature, repository, date: new Date() });
  writeFileSync(join(out, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
  writeFileSync(join(out, "notes.md"), notes);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "check" && args.length === 1) console.log(check(args[0]).version);
  else if (command === "prepare" && args.length === 3) prepare(...args);
  else throw new Error("use: check <tag> | prepare <tag> <folder> <out>");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
