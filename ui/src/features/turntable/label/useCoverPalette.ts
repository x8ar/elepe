import { useEffect, useState } from "react";

import type { PaletteSource } from "./coverPalette";
import type { Palette } from "./palette";

/** The palette of the cover once read; null while loading or when it cannot be read. */
export function useCoverPalette(
  source: PaletteSource,
  albumId: string,
  imageUrl: string | null,
): Palette | null {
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
