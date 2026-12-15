// Generates every Saku icon from one drawing. Run with `npm run icons` and commit the output.
//
// - rounded: indigo tile with rounded corners and a transparent margin (browser, desktop, PWA "any")
// - maskable: full-bleed indigo square with the wallet inside the safe zone (Android, iOS)
//
// Small icons use a thicker stroke so the wallet stays legible at 16-32 px.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indigo = "#1f4e8c";

function wallet(stroke) {
  return `<g fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">
    <rect x="144" y="196" width="224" height="164" rx="32" />
    <polyline points="164,188 320,148 344,190" />
    <line x1="302" y1="271" x2="366" y2="271" />
  </g>
  <circle cx="302" cy="271" r="${Math.max(14, stroke * 0.7)}" fill="#fff" />`;
}

// Tiny icons get less margin and a bigger, bolder wallet; large ones get the full rounded-tile look.
function detailFor(size) {
  if (size <= 24) return { margin: 8, radius: 110, scale: 1.3, stroke: 30 };
  if (size <= 32) return { margin: 12, radius: 110, scale: 1.25, stroke: 28 };
  if (size <= 64) return { margin: 20, radius: 105, scale: 1.12, stroke: 24 };
  return { margin: 32, radius: 100, scale: 1, stroke: 20 };
}

export function iconSvg({ variant, size = 512 }) {
  const { margin, radius, scale, stroke } = detailFor(size);
  const glyph = `<g transform="translate(256 254) scale(${scale}) translate(-256 -254)">${wallet(stroke)}</g>`;
  const body = variant === "rounded"
    ? `<rect x="${margin}" y="${margin}" width="${512 - margin * 2}" height="${512 - margin * 2}" rx="${radius}" fill="${indigo}" />${glyph}`
    : `<rect width="512" height="512" fill="${indigo}" />${wallet(20)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`;
}

function png(variant, size) {
  return sharp(Buffer.from(iconSvg({ variant, size })), { density: 288 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// ICO container with PNG-encoded frames (supported since Windows Vista).
function ico(frames) {
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach(({ size, data }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt8(0, entry + 2);
    header.writeUInt8(0, entry + 3);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...frames.map(({ data }) => data)]);
}

async function main() {
  const write = (relative, data) => {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, data);
    console.log(`wrote ${relative}`);
  };
  write("assets/icon/saku.svg", iconSvg({ variant: "rounded" }));
  write("assets/icon/saku-maskable.svg", iconSvg({ variant: "maskable" }));
  write("public/icons/saku-192.png", await png("rounded", 192));
  write("public/icons/saku-512.png", await png("rounded", 512));
  write("public/icons/saku-maskable-512.png", await png("maskable", 512));
  write("public/icons/saku-apple-180.png", await png("maskable", 180));
  write("desktop/build/icon.png", await png("rounded", 512));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  write("desktop/build/icon.ico", ico(await Promise.all(sizes.map(async (size) => ({ size, data: await png("rounded", size) })))));
}

await main();
