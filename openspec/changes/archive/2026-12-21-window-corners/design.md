# Design: Clear corners around the device

## Technical Approach

Keep `body { background: ink }`, add one rule after it that clears the page once the device is in it, and give the device its own `ink` ground that leaves the corners out. CSS only: no script, Rust, config, token or sprite change.

    no .device yet, or the UI crashed -> body ink         -> ink window, as today
    .device in the page               -> body transparent -> the device's ink ground, corners clear
    chassis picture painted           -> it covers the ground -> desktop in the 40 corner px

```css
/* Palette base: mist text on ink (12.4:1). The only text pairs are mist on ink,
   mist on shade, ink on sage and ink on mist (all at least 4.5:1). The page is
   ink until the device is in it. From then on it paints nothing, so the desktop
   shows through the clear corner pixels of the chassis. Text sits on the device
   and never on the transparent area. */
body {
  background: var(--elepe-color-ink);
  color: var(--elepe-color-mist);
  font: inherit;
}

body:has(.device) {
  background: transparent;
}
```

In `ui/src/styles/device.css`, on the `.device` rule:

```css
/* The device: one stage of --art-w x --art-h art pixels (set on the main
   element from design/art/layout.json) whose layers are all placed inside it.
   The window is sized to the stage, so there is no margin and no scrolling.
   Its ink ground is two bands that leave out the 4 x 4 art px square of each
   corner. It covers the frames between the device entering the page, which
   clears the page (base.css), and the chassis picture being painted over it. */
.device {
  --corner: calc(4 * var(--px, 1px));
  background:
    linear-gradient(var(--elepe-color-ink) 0 0) 0 var(--corner) / 100% calc(100% - 2 * var(--corner)) no-repeat,
    linear-gradient(var(--elepe-color-ink) 0 0) var(--corner) 0 / calc(100% - 2 * var(--corner)) 100% no-repeat;
  /* the existing declarations stay */
}
```

## What was checked

| Claim | Result |
|---|---|
| `.device` is there in every state | Confirmed. `App` has one `return` (`App.tsx:115`) and `<main className="device">` (`:124-126`) has no condition. Loading, logged out and errors are drawn inside it, and the scene is always rendered too (`TurntableContainer.tsx:136-139`). There is no error boundary, so a render crash unmounts the tree and the ink comes back. |
| No fixture changes result | Confirmed by reading. The page in `fringe.test.ts:62-69` has no `.device`, so its text stays on `ink`, and its `#root` lookup is unaffected. `typography.test.ts` loads `base.css` into jsdom but reads only fonts. The full test run must confirm both. |
| A transparent `body` clears the canvas | Confirmed. The canvas takes the background of `html`, or of `body` when `html` has none. No rule gives `html`, `:root` or `#root` a background (`base.css:50-90`). The probe showed 40 of 40 pixels clear. |
| Nothing else covers the corners | Confirmed. The top bar has no fill, the settings panel starts at (10, 20), and the trip's dim already leaves out the bottom corners (`tripOverlay.css:17-19`). |
| `:has()` is supported | Confirmed. It needs Chromium 105. Vite sets no target (`vite.config.ts:13-18`), so its default applies, Chrome 111. WebView2 is evergreen, the config pins no version, and `atoms.css:119` already uses `:has()`. An older engine drops only this rule and shows ink corners, as today. |
| The opaque build keeps ink corners | Expected. With `transparent: false`, wry gives the webview the configured `#1c211d`. The live check confirms it. |
| High contrast and print | Nothing to add. Forced colours should keep a transparent background transparent; at worst the corners take the system colour. Not tested. The app has no print feature. |

## Decisions

### Clear the page with `:has(.device)`

**Rejected**: no background at all (see-through before the first render, and an invisible window if the UI never renders); a class set by script (more code, and it could outlive the device after a crash).
**Why**: the state is the DOM itself, so the ink returns whenever the device is gone.

### A rule test and the live check, not a pixel test

**Choice**: `palette.test.ts`. `fringe.test.ts` does not change.
**Rejected**: a screenshot with and without `.device`. It would fit, but `scan` would have to be split and it adds two browser launches. It would also be skipped in CI, which runs the UI tests on Ubuntu, where none of the listed browsers exists. Headless Edge is not the Tauri window either.
**Why**: what can break by accident is the text of the rule or the class name, and a rule test catches both everywhere. The probe and the live check cover the real window.

### An ink ground on the device for its first frames

`.device` enters the page before the chassis picture is painted. `chassis.png` is a separate file in the build, and `SheetsReady.tsx:8-12` records that a sheet laid out for the first time missed about 14 ms in this app. Without a ground the window would be see-through for those frames.

**Choice**: two `ink` bands on `.device` that leave out the 4 x 4 art px square of each corner. The chassis is fully opaque outside those squares, so nothing of the ground is seen once it is painted. Inside each square the chassis has 6 painted pixels; for those frames they are missing, which is accepted.
**Rejected**: waiting for a decoded `Image` (the same comment says it was tried and does not work); an `ink` fill clipped to the stepped outline (exact, but a `clip-path` on the device would also cut whatever is drawn at its edge); leaving it for the live check (one frame is easy to miss by eye, and the spec says MUST).
**Text**: the ground is inside the layer of `#root`, whose `will-change: transform` is what keeps text grayscale. The panels already put opaque fills in that layer, and `fringe.test.ts` covers that case.

## File Changes

| File | Change |
|---|---|
| `ui/src/styles/base.css:92-98` | The comment and the new rule above |
| `ui/src/styles/device.css:1-9` | The comment and the ink ground of `.device` |
| `ui/src/styles/palette.test.ts:68-72` | Three new tests; the `ink` body test stays as it is |

## Testing Strategy

Strict TDD. In `describe("palette base CSS")`, write tests 1 and 3 and see them fail on the missing rules. Test 2 passes from the start: it guards the class name.

```ts
it("clears the page once the device is in it, and gives html and #root no background", () => {
  const clear = /\}\s*body:has\(\.device\)\s*\{([^}]*)\}/.exec(baseCss)?.[1] ?? "";
  expect(clear).toMatch(/background:\s*transparent;/);

  for (const [, selector = "", declarations = ""] of baseCss.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (/html|:root|#root/.test(selector)) expect(declarations, selector).not.toMatch(/background/);
  }
});

it("looks for the class the device has", () => {
  expect(read("../App.tsx")).toMatch(/<main[^>]*className="device"/);
});

it("gives the device an ink ground that leaves out the corner squares", () => {
  // Test 3. Reads device.css: two ink bands, each short of the window's edge by --corner on one axis.
  // It also reads chassis.png: every clear pixel is inside the 4 x 4 square of a corner, so the ground
  // covers no clear pixel and the size in the CSS follows the art.
});
```

Then run `pnpm -C ui test`, `lint` and `typecheck`, and `cargo test --workspace`. On Windows, check that the fringe test ran and was not skipped.

### USER: live check, before the push

The development copy opens with an empty shelf and logged out. That is expected. **Do not log in there**: nothing in this check needs it.

1. In the worktree, run `pnpm tauri dev`. Open Settings (the gear) and set Window size to 2x.
2. Put a light window behind the app, then a dark one. In all four corners you should see what is behind, in steps, and nothing through the rest of the device. Text should have no coloured edges.
3. Minimise and restore. The corners stay clear.
4. Close the app and start it again at least five times, some over light and some over dark. Watch the first moment: note any flash where the window is see-through.
5. Set Window size to 3x and repeat steps 2 to 4. The screen needs 900 free pixels of height, or the window stays smaller.
6. Close it and run `pnpm tauri dev --config src-tauri/tauri.opaque.conf.json`. The corners should be ink, and dragging the top bar, minimise and close should work.

If step 4 shows a flash, write down what was seen and stop before the push.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS/PR automation, executable-file classification or process-integration boundary.

## Migration / Rollout

No migration required. Reverting the PR restores the ink corners.

## Open Questions

None. The probe in the proposal ran on a build with Tauri 2.12.1, which `main` has since #101.
