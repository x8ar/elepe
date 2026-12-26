/**
 * The drawing of a step: a small page of Spotify in flat boxes of one art pixel and the four tones, the place to act lit
 * and named beside it in the listener's face. Decorative: the words of the page say the same, so it is hidden from a
 * screen reader and holds nothing to press. The places of the boxes are those of the approved screens.
 */
import type { CSSProperties } from "react";

import "./auth.css";
import { useTextMetrics } from "../window/TextMetricsContext";
import { SKETCH_WORDS, type Lit } from "./setupTexts";

/** The height of the drawing, in art pixels. It is as wide as the panel. */
export const SKETCH_HEIGHT = 66;

type Tone = "ink" | "shade" | "sage" | "mist";

/** A place in the drawing, in art pixels. */
const at = (x: number, y: number, more?: Record<string, number>) => ({ "--x": x, "--y": y, ...more }) as CSSProperties;

/** One flat box. */
function Box({ x, y, w, h, c }: { x: number; y: number; w: number; h: number; c: Tone }) {
  return <i data-c={c} style={at(x, y, { "--w": w, "--h": h })} />;
}

/** An outline one pixel wide. */
function Frame({ x, y, w, h, c }: { x: number; y: number; w: number; h: number; c: Tone }) {
  return (
    <>
      <Box x={x} y={y} w={w} h={1} c={c} />
      <Box x={x} y={y + h - 1} w={w} h={1} c={c} />
      <Box x={x} y={y} w={1} h={h} c={c} />
      <Box x={x + w - 1} y={y} w={1} h={h} c={c} />
    </>
  );
}

/** The small page: x 3 to 61. */
const PAGE = { x: 3, y: 2, w: 58, h: 62 };
const LEFT = PAGE.x + 4;
/** Where the words start. */
const WORDS_X = 70;

/** A line from the words to what they name, with its head at `x`. */
function Arrow({ x, y }: { x: number; y: number }) {
  return (
    <>
      <Box x={x} y={y} w={WORDS_X - 2 - x} h={1} c="mist" />
      <Box x={x + 1} y={y - 1} w={1} h={3} c="mist" />
      <Box x={x + 2} y={y - 2} w={1} h={5} c="mist" />
    </>
  );
}

/** The rows of words centred on `y`, kept inside the drawing. */
function Words({ y, rows, dim }: { y: number; rows: readonly string[]; dim?: boolean }) {
  const { metrics } = useTextMetrics();
  const height = rows.length * metrics.line;
  const top = Math.max(1, Math.min(SKETCH_HEIGHT - height - 1, Math.round(y - height / 2)));
  return (
    <>
      {rows.map((row, line) => (
        <span key={row} className="auth__words" data-dim={dim || undefined} style={at(WORDS_X, top + line * metrics.line)}>
          {row}
        </span>
      ))}
    </>
  );
}

/** The browser window round the page: its bar with three dots. */
function Browser() {
  const { x, y, w, h } = PAGE;
  return (
    <>
      <Frame x={x} y={y} w={w} h={h} c="sage" />
      <Box x={x} y={y} w={w} h={5} c="sage" />
      {[2, 5, 8].map((dot) => (
        <Box key={dot} x={x + dot} y={y + 2} w={2} h={1} c="ink" />
      ))}
    </>
  );
}

/** Spotify's first page: a heading, two keys at the top and an empty list. "Create app" is the last key of the row. */
function Dashboard() {
  return (
    <>
      <Browser />
      <Box x={LEFT} y={12} w={16} h={3} c="sage" />
      <Box x={LEFT + 20} y={10} w={12} h={7} c="shade" />
      <Box x={LEFT + 35} y={10} w={15} h={7} c="mist" />
      {[0, 1, 2].map((row) => (
        <Frame key={row} x={LEFT} y={23 + row * 13} w={50} h={10} c="shade" />
      ))}
      <Arrow x={LEFT + 51} y={13} />
      <Words y={13} rows={SKETCH_WORDS.create} />
    </>
  );
}

/** The steps done on the form, in order. */
const ON_THE_FORM = ["name", "address", "save"] as const;
/** The row of each field of the form: its label, then its box, 5 high. */
const fieldY = (field: number) => 9 + field * 9;
/** The middle of a field's box. */
const middle = (field: number) => fieldY(field) + 4;
/** The row with the box to tick, and the box in it. "Save" is under that row, at the left. */
const AGREE_Y = 46;
const CHECK = { x: LEFT + 2, y: AGREE_Y + 1 };
const SAVE_Y = 56;
/** The tick in the box of the last step, pixel by pixel. */
const TICK = [
  [1, 3],
  [2, 4],
  [3, 3],
  [4, 2],
] as const;

/** Spotify's form: four fields, "Add", the box to tick and "Save". What is done has a line written in it. */
function Form({ lit }: { lit: (typeof ON_THE_FORM)[number] }) {
  /** A field, filled by the step `by` if any. */
  const field = (index: number, w: number, by?: (typeof ON_THE_FORM)[number]) => {
    const y = fieldY(index);
    const on = by === lit;
    const done = by !== undefined && ON_THE_FORM.indexOf(by) < ON_THE_FORM.indexOf(lit);
    return (
      <>
        <Box x={LEFT} y={y} w={14 + ((index * 5) % 9)} h={1} c={on ? "mist" : "shade"} />
        {on ? <Box x={LEFT} y={y + 2} w={w} h={5} c="mist" /> : <Frame x={LEFT} y={y + 2} w={w} h={5} c="sage" />}
        {done && <Box x={LEFT + 3} y={y + 4} w={Math.round(w * 0.5)} h={1} c="sage" />}
      </>
    );
  };
  const saving = lit === "save";
  return (
    <>
      <Browser />
      {field(0, 50, "name")}
      {field(1, 50, "name")}
      {field(2, 50)}
      {field(3, 36, "address")}
      <Box x={LEFT + 39} y={fieldY(3) + 2} w={11} h={5} c={lit === "address" ? "mist" : "shade"} />
      <Box x={LEFT} y={AGREE_Y} w={50} h={8} c="shade" />
      <Box x={CHECK.x} y={CHECK.y} w={6} h={6} c={saving ? "mist" : "ink"} />
      {!saving && <Frame x={CHECK.x} y={CHECK.y} w={6} h={6} c="sage" />}
      {saving && TICK.map(([x, y]) => <Box key={x} x={CHECK.x + x} y={CHECK.y + y - 1} w={1} h={2} c="ink" />)}
      <Box x={LEFT + 11} y={AGREE_Y + 4} w={34} h={1} c={saving ? "mist" : "sage"} />
      <Box x={LEFT} y={SAVE_Y} w={16} h={6} c={saving ? "mist" : "shade"} />
      {lit === "name" && (
        <>
          <Arrow x={LEFT + 51} y={middle(0)} />
          <Arrow x={LEFT + 51} y={middle(1)} />
          <Words y={(middle(0) + middle(1)) / 2} rows={SKETCH_WORDS.name} />
        </>
      )}
      {lit === "address" && (
        <>
          <Arrow x={LEFT + 51} y={middle(3)} />
          <Words y={middle(3)} rows={SKETCH_WORDS.address} />
        </>
      )}
      {saving && (
        <>
          <Arrow x={LEFT + 51} y={AGREE_Y + 4} />
          <Arrow x={LEFT + 18} y={SAVE_Y + 3} />
          <Words y={(AGREE_Y + SAVE_Y + 7) / 2} rows={SKETCH_WORDS.save} />
        </>
      )}
    </>
  );
}

/** The copy sign: two sheets, one over the other. */
function CopySign({ x, y, c }: { x: number; y: number; c: Tone }) {
  return (
    <>
      <Frame x={x + 2} y={y} w={6} h={7} c={c} />
      <Box x={x} y={y + 2} w={6} h={7} c="ink" />
      <Frame x={x} y={y + 2} w={6} h={7} c={c} />
    </>
  );
}

/** The page of the listener's app: the Client ID with its copy sign, and the secret under it, dimmed. */
function AppPage() {
  return (
    <>
      <Browser />
      <Box x={LEFT} y={9} w={18} h={3} c="sage" />
      <Box x={LEFT} y={19} w={16} h={1} c="mist" />
      <Box x={LEFT} y={22} w={37} h={7} c="mist" />
      <CopySign x={LEFT + 41} y={21} c="mist" />
      <Box x={LEFT} y={39} w={20} h={1} c="shade" />
      <Frame x={LEFT} y={42} w={37} h={7} c="shade" />
      <Arrow x={LEFT + 51} y={25} />
      <Words y={25} rows={SKETCH_WORDS.id} />
      <Words y={45} rows={SKETCH_WORDS.secret} dim />
    </>
  );
}

export function SpotifySketch({ lit }: { lit: Lit }) {
  return (
    <div className="auth__sketch" aria-hidden="true" style={{ "--sketch-h": SKETCH_HEIGHT } as CSSProperties}>
      {lit === "create" ? <Dashboard /> : lit === "id" ? <AppPage /> : <Form lit={lit} />}
    </div>
  );
}
