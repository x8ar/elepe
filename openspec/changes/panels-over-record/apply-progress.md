# Apply progress: panels over a loaded record

Mode: Strict TDD (`pnpm -C ui test`, vitest). Branch `feat/panels-over-record`.

## Phase 1: Settings and Escape (tasks 1.1 to 1.8 done)

1.9 (on screen), 1.10 and 1.11 (USER) are pending.

### Commits

| Commit | Content | Lines outside `openspec/` (added + deleted) |
|---|---|---|
| `30aec31` | 1.1, tick of the archived task 6.3 | 0 |
| `42630c6` | 1.2 to 1.5, Settings | 506 (284 + 222) |
| `121f205` | 1.6 and 1.7, Escape | 331 (324 + 7) |
| Total (`git diff --numstat main...HEAD`) | | 837 (608 + 229) |

The forecast was 340 to 500. The split into PR 1a (`30aec31`, `42630c6`) and PR 1b (`121f205`) applies. 1a alone is over 400: it needs `size:exception` or a maintainer decision. Nothing was cut to fit.

### TDD evidence

| Task | RED (observed) | GREEN | Refactor |
|---|---|---|---|
| 1.1 | Not code | Committed alone | None |
| 1.2, 1.3 | 21 failed, 328 passed (349), 8 files: rect still 214, the old end rule, the `settings--over-shelf` edges | 349 of 349, `art:check` ok, no sprite changed | None needed |
| 1.4 | 4 failed, 192 passed (196): strip visible, no `data-settings`, no shadow rule | 383 of 383 (13 files), typecheck clean | None needed |
| 1.5 | Docs | Committed with 1.2 to 1.4 | None |
| 1.6 | `App.escape.test.tsx`: 28 failed, 3 passed (31), the 3 being "Settings alone"; `escape.test.ts`: "is the press of Escape" failed on an empty signature | See 1.7 | None |
| 1.7 | From 1.6 | 472 of 472 (18 files), typecheck and lint clean | None needed |
| 1.8 | Gates | Below | |

The open-sleeve case of 1.4 in `TurntableView.test.tsx` passed before the code (the strip is already hidden at rest): it is a pin, not a RED.

The first RED run of 1.6 failed the moving-sleeve rows for a wrong reason (motion was on from launch, so the load never ended and the sleeve never opened). The test now turns motion on after the record has landed, and RED was run again against the old handlers.

No separate safety-net run was made before editing. In the RED runs, every failure was a new or changed expectation; the other tests in those files passed. The REFACTOR column says "None needed" where no code was touched after GREEN.

### Work unit evidence

| Unit | Focused test and result | Runtime harness | Rollback boundary |
|---|---|---|---|
| Settings | `vitest run TurntableView turntable.css App.panels TurntableContainer`: 383 passed | Not run: it is task 1.9 | Revert `42630c6`, after `121f205` |
| Escape | `vitest run App.escape window/escape ...`: 472 passed | Not run: it is task 1.9 | Revert `121f205` alone |

### Gates (1.8)

| Gate | Result |
|---|---|
| `pnpm -C ui test` | 194 files, 4656 passed, 4 skipped (`it.runIf` in `tonearm.geometry.test.ts`) |
| `lint`, `typecheck` | Clean |
| `tokens:check`, `art:check`, `metrics:check` | Pass |
| `build` | Pass |
| `cargo test --workspace` | 28 suites, 966 passed, 0 failed, 1 ignored |

### Files

- Settings: `design/art/layout.json`, `design/art/README.md`, `design/brief/brand.md`, `CHANGELOG.md`, `ui/scripts/art/layout.mjs`, `ui/src/App.tsx`, `features/turntable/{TurntableContainer.tsx,TurntableView.tsx,turntable.css,scene/layout.ts}`, `features/window/{SettingsView.tsx,TopBarContainer.tsx,settings.css}`, and their tests.
- Escape: `features/window/escape.ts` (new), `TopBarContainer.tsx`, `features/turntable/{SleeveBack.tsx,TurntableView.tsx}`, `features/shelf/SleeveView.tsx`, `CHANGELOG.md`, `ui/src/App.escape.test.tsx`, `features/window/escape.test.ts` (new).

### Deviations

- `closeKeys.test.tsx` is `ui/src/closeKeys.test.tsx`, as `tasks.md` says; the `components/` path in the design is wrong.
- `turntable.css.test.ts` already existed; the shadow rule was added to it.
- `design/art/README.md` "Counted rows" also changed: it said every view reads the 162 art px panel.
- In `layout.test.ts`, the assertions that Settings ends by row 234 and keeps clear of the fader are gone, because those rules no longer apply to it. The sleeve back keeps them.
- `SettingsView` and `TopBarContainer` no longer take a record input, so "a record arriving moves no focus" is now a new render with focus kept. The App test emits the record and checks that nothing is mounted again; jsdom cannot check focus there (the device is `inert` only in a browser).

### On screen (1.9)

Browser harness with a stand-in shell and invented records.

- **Margins:** with Settings open and no trip running, columns 0 to 9 and 190 to 199 equal the bare chassis, pixel by pixel, in all 40 screens taken: empty, cued and needle up at 2x, 3x and 4x, playing and runout at 3x, and over the sleeve back at the three sizes. 2x and 4x were taken with the pixel face and CRT off, and with the accessible face and CRT on; 3x with the four combinations.
- **Panel:** its edges are on columns 10 and 189 and rows 20 and 294, with the right and bottom ones in `#dde3cf`.
- **Moving sleeve and question:** the margins are bare with Settings over a sleeve that is moving and over one that asks a question.
- **Escape:** one press closes only Settings, focus goes to its button and the sleeve is as before, its question included. The next press closes the sleeve, or cancels the question.
- **A record that arrives** with focus on "Accessible font" leaves focus there.
- **A trip's lines** still show beside the panel.
- Settings over the history and over the shelf's open sleeve was not captured. Their rect is the shelf's, and the Escape test covers the open sleeve.

### Delivery

837 authored lines, so the approved fallback applies: PR 1a is Settings (506 lines, 222 of them deletions) and PR 1b is Escape (331, of which 298 are tests).
