import { useMemo } from "react";

import { labelFor, type RecordNumber, type Shape } from "../label/archetypes";
import { coverPalette, type PaletteSource } from "../label/coverPalette";
import { useCoverPalette } from "../label/useCoverPalette";

export interface CenterLabelProps {
  albumId: string;
  /** The cover to take the colours from; without one the label stays plain. */
  imageUrl: string | null;
  /** Replaces the app's palette source (tests). */
  source?: PaletteSource;
  /** The physical record whose label this is (R4-7): 1 for A and B, 2 for C and D. */
  record?: RecordNumber;
  /**
   * This is the label of the record that is leaving. It is drawn before the arriving one, and the stylesheet shows it
   * until the motion says the record has gone.
   */
  outgoing?: boolean;
}

function ShapeView({ shape }: { shape: Shape }) {
  if (shape.type === "circle") {
    return (
      <circle
        cx={shape.cx}
        cy={shape.cy}
        r={shape.r}
        fill={shape.fill ?? "none"}
        stroke={shape.stroke}
        strokeWidth={shape.strokeWidth}
      />
    );
  }
  return <polygon points={shape.points.map(([x, y]) => `${x},${y}`).join(" ")} fill={shape.fill} />;
}

/**
 * The record's centre label: the seeded design in the cover's own colours,
 * drawn as vector shapes in a unit disc so its edges stay crisp while it
 * turns, with its faint wear over it. While the palette loads, or if the cover cannot be read, it is a
 * plain `shade` disc. Decorative, with no text. The label belongs to the
 * physical record (R4-7): the second record of an album has its own, from the
 * same cover.
 */
export function CenterLabel({ albumId, imageUrl, source = coverPalette, record = 1, outgoing = false }: CenterLabelProps) {
  const palette = useCoverPalette(source, albumId, imageUrl);
  const label = useMemo(() => (palette ? labelFor(albumId, palette, record) : null), [albumId, palette, record]);

  return (
    <svg
      className={outgoing ? "center-label center-label--out" : "center-label"}
      viewBox="-1 -1 2 2"
      aria-hidden="true"
      focusable="false"
      data-archetype={label?.archetype ?? "plain"}
    >
      {label ? (
        <>
          {label.shapes.map((shape, index) => (
            <ShapeView key={index} shape={shape} />
          ))}
          {label.wear.map(({ fill, opacity, grains }) => (
            <g key={fill} fill={fill} opacity={opacity}>
              {grains.map(({ x, y, r }, index) => (
                <circle key={index} cx={x} cy={y} r={r} />
              ))}
            </g>
          ))}
        </>
      ) : (
        <circle className="center-label__plain" cx={0} cy={0} r={1} />
      )}
    </svg>
  );
}
