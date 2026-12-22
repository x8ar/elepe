# Proposal: Panels over a loaded record

[V] is read in the code. [A] is an assumption to check. Paths are under `ui/src/` unless they start with another folder. A panel that "ends at row 295" paints row 294 last.

## Intent

With a record on the platter, an open panel leaves loose pieces of the deck around it.

- Settings stops at row 234, so half a cover and the lower deck show under it. The ink edge of a strip key shows at column 9, beside the panel.
- The sleeve back sits on a deck that looks usable and is not.

A tour of every screen found four smaller faults, fixed here too.

## What changes for the listener

1. **Settings** has one size, down to row 295, with or without a record.
2. **Sleeve back**: the trip's lines cover the background, the counter included. The display and the sleeve stay clear. The lines come in as the sleeve pulls out and leave as it returns.
3. **Settings over the sleeve back** shows only Settings on a plain chassis.
4. **Login**: the key no longer touches the text.
5. **History**: dates end on their line in the accessible font, and "Try again" takes its own width.
6. **Display**: it has its own text while Spotify is not connected.

## Scope

### Out of scope

- Player reads, `local-log`, new settings, a new border or shadow for covers.
- A clear counter, "Page 1 of 1" and the joined keys. All three are settled.
- The trips. Their lines still show beside Settings if it is open during one.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-shell`: "Settings panel", "Track list on the back of the sleeve", "Layout spacing" (Settings may cover the fader; text and keys never touch) and "Observable states" (display text).
- `listening-history`: "History paging" (column width as drawn, width of "Try again").

The main spec still describes the trip's dimming as an `ink` Bayer pattern (`openspec/specs/app-shell/spec.md:412`), but the code draws `shade` lines [V `features/turntable/scene/tripOverlay.css:20`]. The new delta must describe the lines itself.

## Approach

**Settings.** The 275-high rect exists and is used with no record [V `features/turntable/scene/layout.ts:59`]. Use it always, with its `mist` edges, and drop the `recordOn` switch. The layout validator must stop holding Settings above row 234 [V `ui/scripts/art/layout.mjs:55`].

A taller panel does not hide column 9. The strip starts at column 10 [V `design/art/layout.json:15`] and each key has a 1 px ink edge outside its box [V `components/atoms.css:26`]. So the strip and the sleeve's shadow are hidden while Settings is open. The device is already marked `inert` then [V `App.tsx:127`].

**Lines.** One still layer above the deck and below the sleeve, with the trip's rows and colour. It has holes for the display and the platter, and none for the empty bay.

- The platter hole keeps the record clear while the sleeve moves, as in a trip. At rest the sleeve covers it.
- The box is the approved still's: columns 1 to 198, from row 18. The trip also draws over row 16 and columns 0 and 199, the body's ink edges [V `features/turntable/scene/dimMask.ts:85-101`, `ui/scripts/art/sheets/chassis.mjs:64`]. A trip is brief; the sleeve can stay open, so those edges stay whole here.

**Small fixes.**

- Login: the style sheet asks for a 2 px gap [V `features/auth/auth.css:9`], but the general rule for paragraphs wins and sets 0 [V `styles/device.css:47`]. Make the gap apply.
- Dates: measure digits as they are drawn. Today the width is proportional [V `features/history/HistoryView.tsx:74`] and the digits are tabular [V `styles/device.css:72`].
- "Try again": its column stretches it [V `features/history/history.css:5`]. Stop that for this key.

**Display text.** Room is 171 art px. Widths come from the advance tables at 2x, the same as 4x; 3x is narrower.

| | Row 1 | Row 2 | Widest row, pixel / accessible |
|---|---|---|---|
| A (recommended) | The platter is empty | Connect to Spotify first. | 152 / 148 |
| B | Not connected to Spotify | Connect to see your shelf. | 163 / 162 |
| C | The shelf is closed | Connect to Spotify first. | 152 / 148 |

A is true, echoes "Lift the needle first." and changes one row. While the session is still being checked at launch, today's text stays, so a connected listener sees no flash. The heading keeps its key, so focus does not move when the session connects.

## Use while a panel is open

| | Settings | Sleeve back |
|---|---|---|
| Inert | The whole device [V `App.tsx:127`] | Display, Drop key, strip, fader, bay [V `features/turntable/TurntableView.tsx:390-466`] |
| Reachable | Top bar, then the panel's rows | The sleeve, where Tab wraps; the top bar by pointer |
| Focus on open | "Settings" heading | The sleeve |
| Focus on close | Settings button | The bay |

- **Playback.** A side keeps playing behind Settings, which covers the display and now the counter too. The sleeve back cannot be open while a side plays [V `features/turntable/TurntableView.tsx:319`]. If playback starts elsewhere, the sleeve goes at once and the lines go with it. The display above the sleeve keeps updating.
- **Clicks.** A click on the lined background does nothing, as today. The lines take no pointer events. A click on the moving sleeve still closes it.
- **Screen readers.** The lines are hidden from them and nothing new is announced.
- **Escape.** With both panels open, one press closes both, because each listens on the document [V `features/window/TopBarContainer.tsx:94`, `features/turntable/TurntableView.tsx:352`]. If the sleeve is asking a question, the press cancels that hidden question and Settings stays open [V `features/turntable/SleeveBack.tsx:185-191`]. See decision 4.

## Motion

The pull-out has 8 steps at 12 per second [V `features/turntable/motion/sleeveSteps.ts:44`]. The lines depend only on the step on screen:

Unless a trip is waiting for the sleeve (decision 3):

| Step | Lines |
|---|---|
| 1 | Interlaced, one row in four |
| 2 to 8, and at rest | Whole, one row in two |
| In the bay | None |

One interlaced step is what the approved trip has [V `features/turntable/motion/trip.ts:44`, `features/turntable/scene/tripOverlay.css:70`]. Closing runs the same steps backwards.

- **Interrupted:** the sleeve reverses from its current step, and the lines with it.
- **Then a flip or a disc change:** it waits until the sleeve is in the bay [V `features/turntable/TurntableContainer.tsx:94`], so the lines are gone first.
- **Then "Put back in the sleeve":** the eject waits too [V `features/turntable/TurntableView.tsx:371`]. In the moving prototype the lines leave, one clear step shows, and the trip's own lines come in: a blink of the whole background. So the lines stay whole until the trip draws its own (decision 3).
- **Record removed elsewhere:** the sleeve goes at once. The lines stay whole until the trip draws its own (decision 3).
- **Reduced motion:** whole lines at once, and gone at once.

**CRT, font, sizes.** The CRT lines stay on the display and the counter's glass; the new lines cross that glass. Neither font changes the pattern. It scales in whole pixels at 2x, 3x and 4x.

## Performance

No record spins under the lines, except while the platter slows down, at most 0.9 s after a lift [V `features/turntable/motion/spin.ts:8`]. After that the frame loop stops [V `features/turntable/motion/motionEngine.ts:385`]. The layer changes twice per opening and is still at rest. During the slow-down I expect only extra compositing, no redraw of the pattern [A]. Slice 4 records it.

## Affected Areas

| Area | Change |
|------|--------|
| `design/art/layout.json`, `ui/scripts/art/layout.mjs` | Settings rect and its rule |
| `features/window/`, `App.tsx` | One Settings size, Escape |
| `features/turntable/` (`scene/dimMask.ts`, `TurntableView.tsx`, `turntable.css`, `displayLine.ts`) | Lines, strip, shadow, display text |
| `features/auth/auth.css`, `features/history/` | Small fixes |
| `bounds.test.ts` and the tests beside each file | New limits |
| `design/brief/brand.md` | Settings size, sleeve lines |

## Slices

Authored lines with tests, without `openspec/`. The ranges already allow for recent changes growing two to three times.

| Slice | Content | Forecast |
|---|---|---|
| 1 | Settings to row 295, strip and shadow hidden, Escape | 250 to 400 |
| 2 | Login gap, dates, "Try again" | 100 to 200 |
| 3 | Display text | 80 to 180 |
| 4 | Lines behind the sleeve back | 250 to 400 |

Total: 680 to 1,180. Each slice ships alone. If slice 1 passes 400, Escape becomes its own PR. If slice 4 does, the mask and its tests go first, with no visible change.

## Prototypes for the maintainer

| Before | Kind | Shows |
|---|---|---|
| Slice 1 | None new | The approved still, compared with the real screen |
| Slice 2 | Still | Login, dates and "Try again", before and after |
| Slice 3 | Still | The three texts, both fonts, 2x, 3x and 4x |
| Slice 4 | **Moving** | Open, close, reverse halfway, close then flip, close then put back, Settings on top, CRT on and off |

## Risks

| Risk | Likelihood | How it is seen in time |
|------|------------|------------------------|
| Lines leaving and returning before an eject read as a flicker | Seen in the moving prototype | Decision 3: the lines stay on |
| New lines and CRT lines clash on the counter | Medium | Moving prototype at three sizes |
| The pattern misses its first step while the mask loads | Low | First opening after a cold start |
| A piece of the deck still shows beside Settings | Low | Pixel check of the margins, in every phase with a record |
| Dropping the size switch also drops its focus tests | Low | Keep the test that a record arriving moves no focus |

## Rollback Plan

Revert the slice's PR. No data, IPC, preference or sprite changes. Slices 1 to 3 are independent. Slice 4 relies on slice 1 to hide the margins, so revert 4 before 1.

## Dependencies

None. This change goes before `local-log` Phase 2.

## Success Criteria

At 2x, 3x and 4x, in both fonts, measured on screen:

- [ ] Settings covers columns 10 to 189 and rows 20 to 294, with and without a record, with its right and bottom edges in `#dde3cf`.
- [ ] With Settings open and no trip running, columns 0 to 9 and 190 to 199 match the bare chassis, also over the sleeve back.
- [ ] With the sleeve back at rest, column 5 is `#4b5747` on every even row from 18 to 296 and `#8e9a82` on the odd rows between them.
- [ ] No line falls on rows 0 to 17, on columns 0 and 199, on the display (columns 10 to 189, rows 20 to 59) or on the sleeve.
- [ ] Step 1 out and the last step back show one line in four rows; reduced motion shows neither.
- [ ] With the sleeve at rest and the platter still, a 5 s recording shows no scene repaint.
- [ ] At least one clear art row lies between the login text and the key's ink edge.
- [ ] No date passes the end of its line, and "Try again" is as wide as its text needs.
- [ ] Both rows of the new display text fit 171 art px with no marquee.
- [ ] `pnpm -C ui test`, `lint`, `typecheck`, `art:check` and `cargo test --workspace` pass.
- [ ] USER: the maintainer approves the moving prototype before slice 4 and each slice live.

## Decisions

The maintainer approved all of them on 2026-12-21, after seeing the moving prototype.

1. **Entry and exit of the lines:** one interlaced step, then whole; the reverse on closing.
2. **Display text:** A, "The platter is empty / Connect to Spotify first."
3. **An action that brings the lines back anyway:** the lines do not leave in between. When "Put back in the sleeve" is pressed while the sleeve returns, they stay whole until the trip's own lines are whole. The same holds for any other action that follows the sleeve and draws the lines itself. The maintainer's reason: the whole movement stays connected.
4. **Escape with Settings over the sleeve back:** it closes only Settings; a second press acts on the sleeve.
5. **The record while the sleeve moves:** clear, as in the trip.
