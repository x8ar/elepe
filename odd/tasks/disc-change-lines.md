# The background lines on a change of disc

Objective: the lines that dim the deck while a record crosses the screen also show when one disc of an album takes the place of another.
Branch: `feat/disc-change-lines`, into `main`. Tests: `pnpm -C ui test` and the gates of `docs/development.md`.

This replaces what `openspec/specs/app-shell/spec.md` says of a disc change ("no dimming", 48 ticks, "gone before the change starts"), decided on 2026-12-13, before the lines behind the sleeve existed.

## Specs

- **S1.** The lines are whole for as long as a disc is in flight. They come in before the old record lifts, as in an eject, and go once the new one is on its seat, as in a load. The change takes 60 ticks: the same 48 of the flight, and 6 at each end.
- **S2.** With the side chosen on the back of the sleeve, the lines of the sleeve stay whole until those of the change are: no interlaced step and no bare frame between them, also while the arm goes back to rest.
- **S3.** With no sleeve out (the key of the next disc at the runout) the change draws its own lines.
- **S4.** A flip shows no lines: the record turns in its own place (maintainer, 2026-12-30).
- **S5.** If the choice is refused, another change takes its place or motion is reduced, the lines go with the sleeve. The deck is never left lined with nothing moving.

## Tasks

- [x] **T1** (S1 to S5) The trip, the hold of the lines and the tests. Inline.
- [x] **T2** USER: live look at the change of disc, from the sleeve and from the key at the runout.

## Log

- 2026-12-30, maintainer: "estamos viendo una animación de discos pasando por la interfaz y sí o sí hay que desenfocar el fondo". On the flip: "no se mueve a través de la interfaz, lo hace [...] sobre su propio espacio".
- 2026-12-30, T2, maintainer, after the live look: "Dale, me gustó".
- Known: if the backend took longer to answer than the sleeve takes to go back (about 0.7 s), the lines would go with the sleeve and come back with the change.
