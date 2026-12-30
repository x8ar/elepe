import type { UpdateSnapshot } from "../../ipc/bindings/UpdateSnapshot";
import { amount, HEADINGS, KEYS, NEWS, PROBLEMS, TEXTS } from "./updateTexts";

/** The pages the listener can open. */
export type UpdatePageName = "notice" | "updates" | "news";

/** The keys of a page, apart from Close. */
export type UpdateKey = keyof typeof KEYS;

/** One page as it is drawn. */
export interface UpdatePage {
  heading: string;
  version: string;
  body?: string;
  /** The body is a failure, on a dark band. */
  alert?: boolean;
  /** The body on the band says what to do first, and nothing failed. */
  hint?: boolean;
  /** The points of the news. */
  items?: readonly string[];
  /** How much is done, in percent, or `null` when it cannot be told. No bar without it. */
  progress?: number | null;
  note?: string;
  keys: readonly UpdateKey[];
  /** Whether the page can be closed. */
  close: boolean;
}

/** Whether this version ships news of its own. */
export const hasNews = (version: string) => Object.hasOwn(NEWS, version);

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

function downloadPage({ received, total }: UpdateSnapshot, version: string): UpdatePage {
  const page = { heading: HEADINGS.downloading, version, body: TEXTS.underWay, keys: [], close: true };
  if (received === null || !total) return { ...page, progress: null };
  const done = Math.min(received, total);
  return {
    ...page,
    progress: Math.floor((done / total) * 100),
    note: amount(megabytes(done), megabytes(total)),
  };
}

function noticePage(snapshot: UpdateSnapshot, version: string): UpdatePage {
  if (snapshot.phase === "downloading") return downloadPage(snapshot, version);
  if (snapshot.phase === "installing") {
    return { heading: HEADINGS.installing, version, body: TEXTS.underWay, progress: 100, keys: [], close: false };
  }
  const { problem } = snapshot;
  return {
    heading: HEADINGS.offer,
    version,
    ...(problem ? { body: PROBLEMS[problem], alert: true, hint: problem === "sidePlaying" } : { body: TEXTS.offer }),
    keys: ["updateNow", "notNow", "skip"],
    close: true,
  };
}

function updatesPage({ phase, installed, problem }: UpdateSnapshot): UpdatePage {
  const news: UpdateKey[] = hasNews(installed) ? ["news"] : [];
  const page = { heading: HEADINGS.updates, version: installed, close: true };
  if (phase === "off") return { ...page, body: TEXTS.off, keys: news };
  const rest = { ...page, note: TEXTS.whenItLooks, keys: ["look", ...news] as UpdateKey[] };
  if (phase === "looking") return { ...rest, body: TEXTS.looking };
  if (problem) return { ...rest, body: TEXTS.lookFailed, alert: true };
  return phase === "upToDate" ? { ...rest, body: TEXTS.upToDate } : rest;
}

/**
 * The page `name` for where updates stand. The notice and the Updates page are
 * one place: what shows there depends on whether a version is on offer. The news
 * say it when their full notes did not open (`notesFailed`).
 */
export function pageFor(name: UpdatePageName, snapshot: UpdateSnapshot, notesFailed = false): UpdatePage {
  if (name === "news") {
    const { installed } = snapshot;
    const failure = notesFailed ? { body: TEXTS.notesFailed, alert: true } : {};
    const items = NEWS[installed] ?? [];
    return { heading: HEADINGS.news, version: installed, items, ...failure, keys: ["notes"], close: true };
  }
  return snapshot.offered ? noticePage(snapshot, snapshot.offered) : updatesPage(snapshot);
}
