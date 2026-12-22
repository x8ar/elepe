# Proposal: Clear corners around the device

## Intent

The maintainer sees dark, square corners around the device. On 2026-12-21 the maintainer chose to fix them in their own change.

The design already asks for clear corners. `design/brief/brand.md` (section 3) says the body has stepped pixel corners and the area outside it is transparent, and the "Frameless window" requirement says that area SHOULD be transparent.

The cause is one line. The window is transparent, but the `body` rule in `ui/src/styles/base.css` paints the whole page `ink`. That ink shows through the 40 clear pixels of `chassis.png`, 10 in each corner.

Success: the desktop shows through those 40 art pixels, nothing else changes, and the maintainer approves it live.

## Evidence

Probe on 2026-12-21 in the real window (Tauri 2.12.1, 2x), with a transparent `body` and a coloured window behind: 40 of 40 clear pixels showed what was behind, and no body pixel let anything through. The probe was undone. It did not cover the launch, 3x or the opaque fallback.

## Scope

### In Scope

- The page keeps its `ink` until the device is on it, and paints no background from then on, so the corners are clear.
- The comment on the `body` rule, and its test in `palette.test.ts`.
- Scenarios for the corners in `app-shell`.

### Out of Scope

- The art, the 1 px `ink` outline of the body and the bevel.
- Rounded corners by Windows, a window shadow and the Tauri version.
- Clicks on the clear pixels. The window still takes them. This is accepted: it is 40 art pixels.
- The opaque fallback's config. `src-tauri/tauri.opaque.conf.json` keeps its `#1c211d` background.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-shell`, "Frameless window". The requirement keeps its SHOULD, because a platform may lack transparency. Recommended scenarios:
  - New: where transparency is supported, what is behind the window shows through the clear corner pixels, and the body is fully opaque.
  - "Unsupported capability": also say that the corners are `ink`.

No new "(Previously: ...)" note.

## Approach

Keep the `body` rule as it is and add one rule that clears the background once the device is on the page: `body:has(.device) { background: transparent; }`. Before the first render the window looks as it does today. The device also gets its own `ink` ground, with the corners left out, for the frames before its picture is painted (see the design). No script, Rust, config, token or sprite change.

Rejected: removing the background outright. It is one line less, but the UI renders only after the preferences load, so the launch would show a see-through window, and a UI that never rendered would leave an invisible one.

**What text sits on.** The comment and the test say "mist text on an ink body", but no text in the app needs the page's ink. The wordmark sits on the `ink` bar drawn in the chassis. All other text sits on the chassis or on the fill of a display, panel or key. The clear pixels are inside the 4 x 4 art px square at each corner, and the nearest text, the wordmark, starts at (4, 4). The allowed colour pairs do not change. The new comment should say that text sits on the device and never on the transparent area.

**Tests first.** `palette.test.ts` gains the rule that clears the page, and fails before the code changes. Its existing check of the `ink` body stays. `fringe.test.ts` needs no change: its fixture has no `.device`, so its text still sits on `ink`. The `#root` rule stays as it is, on its own layer with no background.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `ui/src/styles/base.css` | Modified | One rule that clears the page under the device; the comment |
| `ui/src/styles/device.css` | Modified | The device's ink ground, corners left out |
| `ui/src/styles/palette.test.ts` | Modified | Requires both rules |
| `openspec/specs/app-shell/spec.md` | Modified (delta) | Corner scenarios |

Size: about 30 to 60 authored lines of code and tests, one PR. 400-line budget risk: Low.

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| A see-through moment at launch, between the device entering the page and its chassis image being painted | Low | Live check of several cold starts at 2x and 3x, over a light and a dark background |
| Colour fringes on text | Low | `#root` does not change; the fringe test and a live look at the text |
| The opaque fallback loses its ink corners, because they now come from the window's `backgroundColor` and not from the page | Low | Live check of the opaque build: ink corners, and the top bar, minimize and close work |

## Rollback Plan

Revert the PR. There are no data, IPC, config, token or sprite changes, so the revert restores the ink corners exactly.

## Dependencies

None.

## Success Criteria

- [ ] The page is `ink` before the device is on it and has no background after, and `mist` stays the default text colour.
- [ ] The fringe test still measures text on `ink` and on `shade`, and finds no coloured pixel.
- [ ] `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck` and `cargo test --workspace` pass.
- [ ] USER: before the push, the maintainer approves live the corners and the launch at 2x and 3x, and the ink corners of the opaque fallback.
