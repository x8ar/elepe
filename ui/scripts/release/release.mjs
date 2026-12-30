// What a release has to meet before it is offered, as pure functions. cli.mjs runs them for the workflow.
import { createHash, createPublicKey, verify } from "node:crypto";

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** The version of `[workspace.package]` in the root Cargo.toml, the one place it is written. */
export function cargoVersion(cargo) {
  const section = cargo.replaceAll("\r\n", "\n").split(/^(?=\[)/m).find((part) => part.startsWith("[workspace.package]\n"));
  const version = section?.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  if (!version) throw new Error("no version in the root Cargo.toml");
  return version;
}

/** The version of `tag`, which has to be the one of Cargo.toml with a `v`. */
export function checkTag(tag, cargo) {
  const version = cargoVersion(cargo);
  if (!VERSION.test(version)) throw new Error(`${version} is not a version to release`);
  if (tag !== `v${version}`) throw new Error(`the tag ${JSON.stringify(tag)} is not v${version}, the version of Cargo.toml`);
  return version;
}

/** What CHANGELOG.md says of `version`, which has to have a date. */
export function releaseNotes(changelog, version) {
  const parts = changelog.replaceAll("\r\n", "\n").split(/^## /m).slice(1);
  const part = parts.find((text) => text.startsWith(`${version} `));
  if (!part) throw new Error(`CHANGELOG.md says nothing of ${version}`);
  const [heading, ...lines] = part.split("\n");
  if (!/^\S+ \(\d{4}-\d{2}-\d{2}\)$/.test(heading)) throw new Error(`"## ${heading}" in CHANGELOG.md has no date`);
  const notes = lines.join("\n").trim();
  if (!notes) throw new Error(`CHANGELOG.md has nothing under ${version}`);
  return `${notes}\n`;
}

/** The lines of a minisign key or signature, which Tauri keeps in base64. */
const lines = (text) => Buffer.from(text.trim(), "base64").toString("utf8").replaceAll("\r\n", "\n").split("\n");

/** The public key: its id, and itself as Node reads it, the fixed start of an Ed25519 key and its 32 bytes. */
function publicKey(pubkey) {
  const raw = Buffer.from(lines(pubkey)[1] ?? "", "base64");
  if (raw.length !== 42) throw new Error("the public key cannot be read");
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw.subarray(10)]);
  return { id: raw.subarray(2, 10), key: createPublicKey({ key: der, format: "der", type: "spki" }) };
}

/** Stops unless `signature` is that of `bytes`, by the key of `pubkey`, for `version`: what an installed copy asks. */
export function verifySignature(bytes, signature, pubkey, version) {
  const [, first, third, last] = lines(signature);
  const raw = Buffer.from(first ?? "", "base64");
  const prefix = "trusted comment: ";
  if (raw.length !== 74 || raw.subarray(0, 2).toString() !== "ED" || !third?.startsWith(prefix) || !last) {
    throw new Error("the signature cannot be read");
  }
  const { id, key } = publicKey(pubkey);
  if (!id.equals(raw.subarray(2, 10))) throw new Error("the signature names another key than the settings");
  const own = raw.subarray(10);
  const hash = createHash("blake2b512").update(bytes).digest();
  if (!verify(null, hash, key, own)) throw new Error("the signature is not that of this file by the key of the settings");
  const comment = third.slice(prefix.length);
  if (!verify(null, Buffer.concat([own, Buffer.from(comment)]), key, Buffer.from(last, "base64"))) {
    throw new Error("the comment of the signature was changed");
  }
  const versions = comment.split("\t").filter((field) => field.startsWith("version:"));
  if (versions.length !== 1 || versions[0] !== `version:${version}`) {
    throw new Error(`the signature does not carry the version ${version}: ${versions.join(", ") || "none"}`);
  }
}

/** The name the installer is published by. GitHub takes the accent off, and the address with it is not found. */
export const assetName = (version) => `Elepe_${version}_x64-setup.exe`;

/** latest.json, as the updater of an installed copy reads it. */
export function manifest({ version, signature, repository, date }) {
  const url = `https://github.com/${repository}/releases/download/v${version}/${assetName(version)}`;
  return {
    version,
    pub_date: date.toISOString(),
    platforms: { "windows-x86_64": { signature: signature.trim(), url } },
  };
}
