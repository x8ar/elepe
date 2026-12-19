# Proposal: The needle lands where it was dropped (side-start-reliability)

After every needle drop and every resume, Elepé checks which track Spotify actually started. When Spotify started another track of the same side, Elepé corrects it once: a short album-context "prime" on the requested track, then the normal exact-URI side request again. The side still plays from its own URIs, in order, and still stops by itself at runout.

## Intent

**Problem.** For some tracks, Spotify answers `PUT /me/player/play` with 2xx but starts a different track of the side. Verified live on 2026-12-18 (see `exploration.md`):

- "NO se XQ" (FILIPENSES, side A, offset 5) started track 0. "All Of The Lights" (MBDTF, side B, offset 0) started Monster.
- A scan of 24 albums (41 requests) found 3 more genuine wrong starts. Each time Spotify played another track of the same side.
- The failure is per track and heals after one album-context play of that track.

**Why it matters.** The listener drops the needle on a track and hears another one. Today nothing notices: `play_side` trusts the 2xx, the first poll comes up to 10 s later, and `clock.rs::read()` accepts any on-side URI as "the listener moved the needle". A wrong start can also be logged as a skip, which wrongly disqualifies "heard in full".

**Why now.** Elepé is about to be distributed (1.1). Every listener will hit this on some tracks, and it reads as a broken turntable.

**What success looks like.** The requested track is heard within about one second of the drop, on the tracks that fail today, with no change for tracks that start right.

## Scope

### In Scope

1. **Landing check.** After every side start (drop from cued, resume from needle up, and the correction's own re-send), read the player and decide: right, wrong, or inconclusive.
2. **One correction per start.** On a wrong landing: prime with the album context (`context_uri` = the track's album URI, `offset.uri` = requested track, the requested position), reset shuffle and repeat again, then re-send the exact side request.
3. **Stale-read tolerance.** Only an on-side URI that differs from the requested track counts as wrong. Off-side, paused or absent reads are inconclusive and re-read until a bound; past the bound the normal poll takes over.
4. **Skip accounting.** A corrected landing MUST NOT count as a skip by the listener.
5. **Cancellation.** A lift, eject, side or track choice before the check or correction completes cancels it.
6. **Spec delta** for `turntable-playback` (see Capabilities).
7. **Test seams:** `PlaybackCall::Prime` in `FakePlayback`, a stubborn-track mode in `SimPlayer`.
8. **Maintainer-owned live gate** for the timing constants and the sound of a corrected drop.

### Out of Scope

- **Problem 2, hidden or unplayable tracks** (`is_playable`, `market`, relinking). Follow-up change: `hidden-track-filter`. The two changes share no files.
- **Always playing through an album context** (approach b). Rejected: the next side bleeds in at runout, and the context brings its own shuffle.
- **A plain re-send without a prime** (approach d1). Ruled out by the probe: the identical request started the same wrong track again.
- **Offset by URI** (approach c). The probe showed it does not help.
- **Remembering failing tracks for the session** (d2). A possible follow-up; the failure already heals after one prime.
- **Cross-album pressings (M2).** The port takes the album context explicitly, so they will fit later, but they are not built or tested here.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `turntable-playback`:
  - **"Play a side"** and **"Choose a track"**: keep "exact URIs, in order" and "an album context MUST NOT be the side's queue". Add a narrow exception: an album context MAY be used for one priming request when the player started another track of the side than the requested one.
  - **New requirement "The needle lands where it was dropped"**: after a drop or a resume the system MUST check the track the player started, MUST correct a wrong landing at most once, MUST treat stale (off-side, paused, absent) reads as inconclusive, and a corrected landing MUST NOT count as a skip. Scenarios: right landing sends nothing extra; wrong landing gets one correction; stale reads are ignored; resume is corrected at the same position; a lift cancels the check; the outcome of a failed correction (per open decision D1).
  - Unchanged: "No autoplay", "Clock", "Runout", "Flip".

**Where the base text lives.** `openspec/specs/` is empty: the current `turntable-playback` text is still inside the open change, at `openspec/changes/surco-v1-foundation/specs/turntable-playback/spec.md` (lines 11 and 94). The decision being narrowed is `openspec/changes/surco-v1-foundation/design.md:72` (port row, "Album context with offset" rejected). `design.md:496` (Spotify stops by itself after the `uris` list) stays true, because the side still plays from its URIs.

`listening-history` "Heard in full" is not modified: its rule ("no forward jump") is unchanged; the new turntable requirement only says a corrected landing is not a jump.

## Approach

Approach (a) with placement P3 from the exploration: pure decision in the core, timer in the driver, the HTTP prime in the adapter.

| Layer | Change |
|---|---|
| `elepe-core` (pure, no I/O) | A pure `landed_on(snapshot, side, requested)` next to `read()`: right, wrong, or inconclusive. `start()` arms a landing check. A new `Observation::Landed(snapshot)` feeds it. On wrong, the machine returns `[Effect::Prime{..}, Effect::PlaySide{..}]` once, guarded by a per-start flag, and keeps the run's skip flag clean. |
| Port (`ports/playback.rs`) | One new method, `prime(context_uri, track_uri, position_ms)`, with a default implementation so existing fakes compile. |
| `elepe-spotify` | `prime`: `PUT play` with `context_uri` and `offset.uri`, no `uris`, then `reset_modes` again. Update module docs and the `play_body` comment that say "never a context". |
| `src-tauri` driver | A `check_at` timer next to `tick_at`: after a `PlaySide`, read `state()` at the first check delay and feed `Landed`; re-read while inconclusive until the bound. Execute `Prime`, then wait for the prime to take before the re-send. |

**Why this placement.** The decision is property-testable with `Rig` and needs no I/O, so the core stays hexagonal. The core already knows the album URI. A normal drop adds one `GET /me/player` and nothing audible. Reverting the driver slice alone makes the rest dormant.

**Proposed timing (tunable, confirmed by the live gate).**

| Constant | Proposed | Evidence |
|---|---|---|
| First check after `play_side` returns | 300 ms | Wrong on-side items were readable at 150 to 300 ms and stayed wrong |
| Re-read interval while inconclusive | 250 ms | Stale off-side items lasted 150 to 800 ms |
| Give-up bound for the check | 2 s after the request | Stale once lasted the whole 1.5 s sample |
| Prime to re-send | Re-send when a read shows the requested track, earliest 300 ms, at most 1.5 s | The right track was playing 300 to 800 ms after the prime |

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-core/src/turntable/types.rs` | Modified | `Observation::Landed`, `Effect::Prime` |
| `crates/elepe-core/src/turntable/machine.rs` | Modified | Landing state armed in `start()`, handled in `observe`, one-correction flag, skip accounting |
| `crates/elepe-core/src/turntable/clock.rs` | Modified | Pure `landed_on` |
| `crates/elepe-core/src/ports/playback.rs` | Modified | New `prime` method (port contract change) |
| `crates/elepe-core/src/testing/playback.rs` | Modified | `PlaybackCall::Prime` |
| `crates/elepe-spotify/src/playback.rs` | Modified | `prime`, mode re-reset, docs |
| `src-tauri/src/runtime/driver.rs` | Modified | Check timer, `Prime` execution |
| `src-tauri/src/runtime/tests/sim.rs` | Modified | Stubborn-track mode |
| Tests | Modified | `clock/tests.rs`, `turntable/tests/observation.rs`, driver tests, `crates/elepe-spotify/tests/playback.rs`; `src-tauri/tests/drop_needle_args.rs` stays green unchanged |
| `openspec/changes/side-start-reliability/specs/turntable-playback/spec.md` | New (spec phase) | Delta spec |

No IPC, bindings, UI, store or migration changes, unless D1 picks "surface a fault".

## One-way doors

| Door | Reversible? | Note |
|---|---|---|
| New `PlaybackPort::prime` method | Yes | All implementers are in this repo. Taking `context_uri` explicitly, not "the record's album", keeps M2 pressings open |
| Writing to the listener's Spotify account (a primed start, extra starts) | **No** | Anything Spotify records in the listener's history cannot be undone. Needs the live check in D2 before release |
| Persisted state | None | Nothing is stored. A session memory of failing tracks (d2) is out of scope |
| A new `Fault` variant | Only if D1 picks it | Changes ts-rs bindings and UI text |

## Decisions needed (maintainer)

| # | Decision | Options | Recommended |
|---|---|---|---|
| D1 | The correction also fails (still another on-side track after prime and re-send) | (a) accept with a `warn!` log, the side plays on; (b) retry once more; (c) surface a fault to the listener | **(a)**. No evidence that a second retry helps, and a loop risk. (c) is honest but changes IPC and UI text; it can follow if (a) proves common |
| D2 | Does a primed start show in Spotify's history or recently played? Elepé's own recently-played polling would import it too | (a) a live check before release: prime a failing track, then read recently played after a few minutes; (b) accept unverified | **(a)**, as a USER live task. Spotify usually records plays after about 30 s, so a sub-second prime likely does not count, but it is unverified |
| D3 | Timing constants | Values in the table above, or others | **The table above**, flagged tunable, confirmed by a maintainer-owned live gate on fresh failing tracks |
| D4 | Shuffle and repeat after a prime | (a) reset both again after every prime; (b) reset only if read back on | **(a)**. The FILIPENSES context came back with `shuffle_state=true`. Design confirms the order of calls |

**Resolved (maintainer, 2026-12-18):** all four recommendations are approved: D1 (a), D2 (a), D3 the table values, D4 (a). On D2, the maintainer notes that short plays seen so far did not appear in Spotify's history; the USER live check stays to confirm it.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Spotify changes or fixes the undocumented behavior | Med | The check costs one read; with no wrong landing, nothing else happens |
| A stale read triggers an unneeded restart | Low | Only an on-side URI other than the requested one counts; one correction per start |
| The wrong track is still audible for about 300 ms, plus a short restart | High (by design) | Shorter than today's up to 10 s; accepted in the live gate |
| The prime brings shuffle back | Med | Reset modes after every prime (D4); adapter test pins the order |
| A primed start lands in the listener's history (one-way) | Low to Med | D2 live check before release |
| A hidden first track always looks wrong | Low | One-correction bound; `hidden-track-filter` removes the cause |
| Timing differs on other devices or networks | Med | Constants tunable; bound falls back to today's normal poll |
| Size above the 400-line budget | High | Chained PRs, see the forecast |

## Rollback Plan

- Nothing is persisted and no IPC changes, so a revert is clean.
- Reverting only the driver slice disables the behavior: the core never receives `Landed` and never emits `Prime`, so the adapter's `prime` is never called.
- Full rollback: revert the chain's merge commits in reverse order. The spec delta is reverted with them.

## Dependencies

- `surco-v1-foundation` should be archived first, so that `openspec/specs/turntable-playback/spec.md` exists as the base for this delta. Otherwise the archive phase must merge into the open change's spec.
- Live gate needs the maintainer's account and the Spotify desktop app; fresh failing tracks must be found by a scan, since a track heals after one prime.

## Size forecast

About 850 authored changed lines, tests included (the exploration said about 750; core tests for stale reads and cancellation add more). Over the 400-line budget, so a chain of 3 slices is recommended:

| Slice | Content | Lines |
|---|---|---|
| 1 | Port method, adapter `prime` and mode reset, `FakePlayback`, wiremock tests | about 220 |
| 2 | Core: `landed_on`, `Observation::Landed`, `Effect::Prime`, machine state, skip accounting, tests | about 350 |
| 3 | Driver timer and `Prime` execution, `SimPlayer` stubborn mode, driver tests, spec delta | about 280 |

Delivery strategy is `ask-on-risk`: the maintainer picks the chain strategy at the tasks phase.

## Success Criteria

- [ ] On a track that starts wrong, the requested track is heard and the side then plays in order from it (SimPlayer stubborn test, plus the live gate).
- [ ] A right landing sends no request beyond one `GET /me/player`; `drop_needle_args.rs` stays green unchanged.
- [ ] At most one correction per start, in all core tests and property tests.
- [ ] Off-side, paused and absent reads never trigger a correction.
- [ ] A corrected landing on the first track keeps the run "played through".
- [ ] After a primed drop, shuffle and repeat are off, and the side stops by itself at runout with no bleed into the next side (live gate).
- [ ] D2 answered by a live check before release.
- [ ] `cargo test --workspace`, `pnpm -C ui test`, `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` pass.
