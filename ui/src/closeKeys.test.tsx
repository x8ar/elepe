import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AlbumSidesView } from "./ipc/bindings/AlbumSidesView";
import { SleeveView } from "./features/shelf/SleeveView";
import { fourSides, reduceMotion, restoreMotion, snapshot, twoSides } from "./features/turntable/testFixtures";
import { TurntableView } from "./features/turntable/TurntableView";
import type { TurntableViewState } from "./features/turntable/turntableState";
import { pageFor } from "./features/update/updatePage";
import { UpdateView } from "./features/update/UpdateView";
import { LogOutView } from "./features/window/LogOutView";
import { SettingsView } from "./features/window/SettingsView";

beforeEach(reduceMotion);
afterEach(restoreMotion);

/** The visible Close key of a panel: the key marked as one. */
const closeKeys = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLElement>(".close-key")];

/** Every key of a panel that can take focus, in tab order. */
const keysOf = (panel: HTMLElement) => within(panel).getAllByRole("button");

function expectTheCloseRule(panel: HTMLElement, name: string, keysAfter = 0) {
  const [close, ...others] = closeKeys(panel);
  // One Close key a panel, and its visible label is the same word everywhere.
  expect(others).toEqual([]);
  expect(close).toBeDefined();
  expect(close).toHaveTextContent(/^Close$/);
  expect(close).toBeVisible();
  // The name starts with what is shown. It says more only where the window's own Close key is on
  // screen with the panel and not shut out by it: settings and the shelf's sleeve. The back of the
  // sleeve is a modal dialog, so the keys outside it are not there for a listener of the dialog.
  expect(close).toHaveAccessibleName(name);
  // Placement: the last key of the panel, the end of its tab order; or, where the panel's key row has
  // "Put it on" after it (the open sleeve, R5-11, R5-12), just that many keys short of the end.
  expect(keysOf(panel).at(keysAfter === 0 ? -1 : -(keysAfter + 1))).toBe(close);
}

const manySides = (tracks: number): AlbumSidesView => ({
  album_id: "a1",
  title: "Alpha",
  artists: ["Artist"],
  image_url: null,
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: tracks * 200_000,
      tracks: Array.from({ length: tracks }, (_, n) => ({ title: `A${n + 1}`, duration_ms: 200_000 })),
    },
  ],
});

const record = (phase: "cued" | "runout", on: AlbumSidesView): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot(
    phase === "cued" ? { phase, track: null, track_ms: null, side_ms: null } : { phase },
  ),
  at: 0,
  sides: on,
  notice: null,
});

describe("every Close key has the same label and placement rule (G3 F23)", () => {
  it("settings: visible Close, named Close settings because the window's own Close is on screen", () => {
    render(
      <SettingsView
        accessibleFont={false}
        crt
        windowScale={3}
        windowSizeCanChange
        session={{ account: "Listener" }}
        onToggleAccessibleFont={() => undefined}
        onToggleCrt={() => undefined}
        onCycleWindowSize={() => undefined}
        onLogOut={() => undefined}
        onClientId={() => undefined}
        clientIdLine={null}
        updates={null}
        onUpdates={() => undefined}
        logFolderFailed={false}
        onOpenLogFolder={() => undefined}
        onClose={() => undefined}
      />,
    );

    expectTheCloseRule(screen.getByRole("region", { name: "Settings" }), "Close settings");
  });

  it.each([
    ["the notice", "notice", "New version ready", "Close updates"],
    ["the news", "news", "What's new", "Close news"],
  ] as const)("%s: visible Close, named for what it closes", (_name, page, heading, name) => {
    const offer = { phase: "offered", installed: "1.1.0", offered: "1.2.0", received: null, total: null } as const;
    render(
      <UpdateView
        page={pageFor(page, { ...offer, problem: null, news: false })}
        onKey={() => undefined}
        onClose={() => undefined}
      />,
    );

    expectTheCloseRule(screen.getByRole("region", { name: heading }), name);
  });

  it.each([
    ["choice", "Log out"],
    ["ask", "Delete everything?"],
    ["failed", "Delete everything?"],
  ] as const)("the page of Log out (%s): visible Close, last of its keys", (page, heading) => {
    const nothing = () => undefined;
    render(
      <LogOutView
        page={page}
        deleting={false}
        onKeep={nothing}
        onDelete={nothing}
        onConfirm={nothing}
        onCancel={nothing}
        onClose={nothing}
      />,
    );

    expectTheCloseRule(screen.getByRole("region", { name: heading }), "Close log out");
  });

  it.each([
    ["a short sleeve", 3],
    ["a sleeve with pages", 40],
  ])("the shelf's open sleeve (%s): visible Close, at the left of its key row, before Put it on (R5-11)", (_name, tracks) => {
    render(
      <SleeveView
        state={{ kind: "open", sides: manySides(tracks) }}
        onClose={() => undefined}
        onPutOnTurntable={() => undefined}
      />,
    );

    expectTheCloseRule(screen.getByRole("region", { name: "Alpha" }), "Close sleeve", 1);
  });

  it("the shelf's sleeve that could not open: visible Close", () => {
    render(<SleeveView state={{ kind: "error", albumId: "a1", message: "No sleeve." }} onClose={() => undefined} />);

    expectTheCloseRule(screen.getByText("No sleeve.").closest<HTMLElement>(".sleeve")!, "Close sleeve");
  });

  it.each([
    ["with pages", "cued", fourSides],
    ["with one page", "cued", twoSides],
    ["at the runout", "runout", twoSides],
  ] as const)("the back of the sleeve (%s): visible Close, last of its keys", async (_name, phase, on) => {
    const user = userEvent.setup();
    render(
      <TurntableView
        state={record(phase, on)}
        now={0}
        onDrop={() => undefined}
        onChooseSide={() => undefined}
        onChooseTrack={() => undefined}
        onLift={() => undefined}
        onFlip={() => undefined}
        onEject={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Open the back of the sleeve" }));

    expectTheCloseRule(screen.getByRole("dialog", { name: "Back of the sleeve" }), "Close");
  });
});
