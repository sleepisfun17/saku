import logos from "./brand-logos.json";

// Shapes and colors come from Simple Icons 16.41.0 (CC0). They ship with Saku, so bill names never leave the server.
export type BrandLogo = { path: string; background: string; foreground: "#ffffff" | "#17202e" };

const brands: Record<string, { color: string; path: string }> = logos;
const aliases: Record<string, string> = {
  "google one": "google", "playstation plus": "playstation", "ps plus": "playstation", nyt: "new york times",
};
// Everyday words and names: only a bill called exactly this is the brand.
const exactOnly = new Set(["line", "medium", "steam", "wise", "linear", "zoom", "cursor", "ea", "apple", "claude", "grab", "tuta", "proton", "plex", "tidal", "notion", "honda", "toyota", "nissan"]);

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function readableOn(color: string): BrandLogo["foreground"] {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#17202e" : "#ffffff";
}

/** The logo of the longest brand name found in a bill's title, or null. */
export function brandLogo(title: string): BrandLogo | null {
  const text = words(title);
  const match = [...Object.keys(brands), ...Object.keys(aliases)]
    .filter((name) => text === name || (!exactOnly.has(name) && ` ${text} `.includes(` ${name} `)))
    .sort((left, right) => right.length - left.length)[0];
  const brand = match && brands[aliases[match] ?? match];
  return brand ? { path: brand.path, background: brand.color, foreground: readableOn(brand.color) } : null;
}
