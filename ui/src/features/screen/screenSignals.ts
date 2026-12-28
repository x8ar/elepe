/**
 * What the screen tells the app about itself. Neither signal carries anything,
 * and a signal that cannot be sent is dropped: the app notices a screen that
 * never said it was ready.
 */
import { screenApi } from "../../ipc/client";

function ignore(): void {}

/** The screen has been drawn. */
export function tellScreenReady(): void {
  void screenApi.ready().catch(ignore);
}

/**
 * An error that nothing caught, after which React has removed the whole screen.
 * The error stays in the console, as React leaves it there on its own.
 */
export function tellScreenFailed(error: unknown): void {
  console.error(error);
  void screenApi.failed().catch(ignore);
}
