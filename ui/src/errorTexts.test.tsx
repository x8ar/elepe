import { render } from "@testing-library/react";

import type { UpdateSnapshot } from "./ipc/bindings/UpdateSnapshot";
import { AuthView } from "./features/auth/AuthView";
import { HistoryView } from "./features/history/HistoryView";
import { CrateView } from "./features/shelf/CrateView";
import { ShelfView } from "./features/shelf/ShelfView";
import { SleeveView } from "./features/shelf/SleeveView";
import { displayLine, isError, type DisplayLineSources } from "./features/turntable/displayLine";
import { fourSides, snapshot } from "./features/turntable/testFixtures";
import { TurntableView } from "./features/turntable/TurntableView";
import { pageFor } from "./features/update/updatePage";
import { UpdateView } from "./features/update/UpdateView";
import { SettingsView } from "./features/window/SettingsView";

const nothing = () => undefined;
/** What blinks on the screen. */
const blinking = () => [...document.querySelectorAll(".error-text")].map((text) => text.textContent);

const updates = (problem: UpdateSnapshot["problem"], offered: string | null): UpdateSnapshot => ({
  phase: offered ? "offered" : "idle",
  installed: "1.1.0",
  offered,
  received: null,
  total: null,
  problem,
  news: false,
});
const update = (page: Parameters<typeof UpdateView>[0]["page"]) =>
  render(<UpdateView page={page} onKey={nothing} onClose={nothing} />);

describe("an error blinks wherever it shows, and nothing else does", () => {
  it("in the pages about updates", () => {
    const { unmount } = update(pageFor("notice", updates(null, "1.2.0")));
    expect(blinking()).toEqual([]);
    unmount();

    const failed = update(pageFor("notice", updates("badSignature", "1.2.0")));
    expect(blinking()).toEqual(["The new version failed its safety check. Nothing was changed."]);
    failed.unmount();
    const playing = update(pageFor("notice", updates("sidePlaying", "1.2.0")));
    expect(document.querySelector(".update__alert")).toHaveTextContent("A side is playing. Lift the needle, then update.");
    expect(blinking()).toEqual([]);
    playing.unmount();
    update(pageFor("updates", updates("unreachable", null)));
    expect(blinking()).toEqual(["GitHub did not answer."]);
  });

  it("in Settings: the log folder, and not why the Client ID waits", () => {
    const settings = (logFolderFailed: boolean) => (
      <SettingsView
        accessibleFont={false}
        crt
        windowScale={2}
        windowSizeCanChange
        session={null}
        onToggleAccessibleFont={nothing}
        onToggleCrt={nothing}
        onCycleWindowSize={nothing}
        onLogOut={nothing}
        onClientId={nothing}
        clientIdLine="A hint"
        updates={null}
        onUpdates={nothing}
        logFolderFailed={logFolderFailed}
        onOpenLogFolder={nothing}
        onClose={nothing}
      />
    );
    const { rerender } = render(settings(false));
    expect(blinking()).toEqual([]);

    rerender(settings(true));
    expect(blinking()).toEqual(["Log folder did not open"]);
  });

  it("in the history", () => {
    render(<HistoryView state={{ kind: "unavailable", message: "No history", retryable: true }} onRetry={nothing} />);

    expect(blinking()).toEqual(["No history"]);
  });

  it("in a sleeve that did not open", () => {
    render(<SleeveView state={{ kind: "error", albumId: "a1", message: "No sleeve" }} onClose={nothing} />);

    expect(blinking()).toEqual(["No sleeve"]);
  });

  it("on the shelf, and not while it waits for Spotify's limit", () => {
    const shelf = (paused: boolean) => (
      <ShelfView
        state={{ kind: "shelf", albums: [], refreshing: false, stale: true, problem: { message: "No shelf", retryable: true, paused } }}
        onRefresh={nothing}
        onOpen={nothing}
        sleeve={{ kind: "closed" }}
        onCloseSleeve={nothing}
      />
    );
    const { rerender } = render(shelf(true));
    expect(blinking()).toEqual([]);

    rerender(shelf(false));
    expect(blinking()).toEqual(["No shelf"]);
  });

  it("in the status line of the crate", () => {
    const crate = (role: "alert" | "status") => (
      <CrateView
        albums={[{ id: "a1", title: "Album", artists: ["Somebody"], total_tracks: 9, image_url: null }]}
        index={0}
        onFlipTo={nothing}
        onOpen={nothing}
        register={() => nothing}
        status={{ text: "No shelf", role }}
      />
    );
    const { rerender } = render(crate("status"));
    expect(blinking()).toEqual([]);

    rerender(crate("alert"));
    expect(blinking()).toEqual(["No shelf"]);
  });

  it("on both rows of the display, for a fault", () => {
    const at = (fault: "no_device" | null) => (
      <TurntableView
        state={{ kind: "record", snapshot: snapshot({ phase: "cued", fault }), at: 0, sides: fourSides, notice: null }}
        now={0}
        onDrop={nothing}
        onChooseSide={nothing}
        onChooseTrack={nothing}
        onLift={nothing}
        onFlip={nothing}
        onEject={nothing}
      />
    );
    const { rerender } = render(at(null));
    expect(blinking()).toEqual([]);

    rerender(at("no_device"));
    expect(blinking()).toEqual(["Spotify is not open.", "Open it, then retry."]);
  });

  it("in the connection with Spotify", () => {
    const auth = (failure: "CLIENT_ID_EMPTY" | null) => (
      <AuthView screen={{ kind: "box", failure, change: false }} onKey={nothing} text="" onType={nothing} />
    );
    const { rerender } = render(auth(null));
    expect(blinking()).toEqual([]);

    rerender(auth("CLIENT_ID_EMPTY"));
    expect(blinking()).toEqual(["Paste your Client ID here first."]);
  });

  it("on the display: a fault or a refused press, and not a hint or the phase", () => {
    const line = (over: Partial<DisplayLineSources>) =>
      isError(displayLine({ lost: null, fault: null, volumeFault: null, notice: null, hint: null, phase: { text: "Side A" }, ...over }));

    expect(line({})).toBe(false);
    expect(line({ hint: "Lift the needle first." })).toBe(false);
    expect(line({ notice: "Not possible." })).toBe(true);
    expect(line({ fault: "no_device" })).toBe(true);
    expect(line({ volumeFault: "no_device" })).toBe(true);
    expect(line({ fault: "pause_given_up" })).toBe(true);
    expect(line({ lost: "ended" })).toBe(true);
    // Spotify asks to wait, or the listener logged out: nothing failed.
    for (const wait of ["rate_limited", "quota_exceeded"] as const) {
      expect(line({ fault: wait }), wait).toBe(false);
      expect(line({ volumeFault: wait }), wait).toBe(false);
    }
    expect(line({ lost: "logged_out" })).toBe(false);
  });
});
