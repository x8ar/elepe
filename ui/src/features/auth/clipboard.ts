/**
 * The one place that writes on the clipboard, for the two fixed texts the guide shows. Should the web view refuse to
 * write, the fallback of design decision 14 (a command for each text) replaces this function and no view changes.
 */

/** Writes `text`, and says whether it worked. Call it from a key press: the write is asked for before anything waits. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
