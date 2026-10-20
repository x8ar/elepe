import manifest from "../../../assets/sprites/manifest.json";

export type SheetName = keyof typeof manifest.sheets;

const urls = import.meta.glob<string>("../../../assets/sprites/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

/** A sprite sheet: frames side by side in one row. */
export interface Sheet {
  url: string;
  frame: { w: number; h: number };
  count: number;
  anchor: { x: number; y: number };
}

export function sheet(name: SheetName): Sheet {
  const url = urls[`../../../assets/sprites/${name}.png`];
  if (url === undefined) throw new Error(`Missing sprite sheet "${name}"`);
  return { url, ...manifest.sheets[name] };
}
