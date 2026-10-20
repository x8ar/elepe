import { useEffect, useMemo, useState } from "react";

import { labelFor, type Shape } from "../label/archetypes";
import { coverPalette, type PaletteSource } from "../label/coverPalette";
import type { Palette } from "../label/palette";

export interface CenterLabelProps {
  albumId: string;
  /** The cover to take the colours from; without one the label stays plain. */
  imageUrl: string | null;
  /** Replaces the app's palette source (tests). */
  source?: PaletteSource;
}

/** The palette of the cover once read; null while loading or when it cannot be read. */
function useCoverPalette(source: PaletteSource, albumId: string, imageUrl: string | null) {
  const [loaded, setLoaded] = useState<{ albumId: string; palette: Palette | null } | null>(null);

  useEffect(() => {
    if (imageUrl === null) return;
    let active = true;
    void source.palette(albumId, imageUrl).then((palette) => {
      if (active) setLoaded({ albumId, palette });
    });
    return () => {
      active = false;
    };
  }, [source, albumId, imageUrl]);

  if (loaded?.albumId === albumId) return loaded.palette;
  return source.peek(albumId) ?? null;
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
 * turns. While the palette loads, or if the cover cannot be read, it is a
 * plain `shade` disc. Decorative, with no text.
 */
export function CenterLabel({ albumId, imageUrl, source = coverPalette }: CenterLabelProps) {
  const palette = useCoverPalette(source, albumId, imageUrl);
  const label = useMemo(() => (palette ? labelFor(albumId, palette) : null), [albumId, palette]);

  return (
    <svg
      className="center-label"
      viewBox="-1 -1 2 2"
      aria-hidden="true"
      focusable="false"
      data-archetype={label?.archetype ?? "plain"}
    >
      {label ? (
        label.shapes.map((shape, index) => <ShapeView key={index} shape={shape} />)
      ) : (
        <circle className="center-label__plain" cx={0} cy={0} r={1} />
      )}
    </svg>
  );
}
