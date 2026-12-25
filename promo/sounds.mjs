// Makes the videos' own sounds, soft paper and envelope noises, from filtered noise. Usage: node promo/sounds.mjs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { promo } from "./household.mjs";

const RATE = 44_100;
const PEAK = 0.9;
/** The last part fades out, so no sound ends in a click. */
const FADE = 0.012;

let seed = 7;
const noise = () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
  return seed / 2_147_483_648 - 1;
};
/** Noise through a band-pass filter. `hz` and `level` get how far along the sound is (0 to 1) and the seconds so far. */
function rustle(seconds, hz, width, level) {
  let low = 0, band = 0;
  return Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => {
    const t = i / RATE;
    const f = 2 * Math.sin((Math.PI * hz(t / seconds)) / RATE);
    band += f * (noise() - low - band / width);
    low += f * band;
    return band * level(t / seconds, t);
  });
}
const swell = (part) => Math.sin(Math.PI * part ** 0.6) ** 2;
const tap = (length) => (_, t) => Math.exp(-t / length);
/** parts: [seconds from the start, volume, sound][] */
function mix(seconds, parts) {
  const out = new Float32Array(Math.round(RATE * seconds));
  for (const [at, volume, sound] of parts) sound.forEach((value, i) => { const k = Math.round(at * RATE) + i; if (k < out.length) out[k] += value * volume; });
  return out;
}
function save(name, sound) {
  const peak = sound.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const data = Buffer.alloc(44 + sound.length * 2);
  data.write("RIFF", 0); data.writeUInt32LE(36 + sound.length * 2, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(sound.length * 2, 40);
  sound.forEach((value, i) => data.writeInt16LE(Math.round((value / peak) * PEAK * Math.min(1, (sound.length - 1 - i) / (FADE * RATE)) * 32_767), 44 + i * 2));
  writeFileSync(join(promo, "video/assets", `${name}.wav`), data);
  console.log(`${name}: ${(sound.length / RATE).toFixed(2)}s`);
}

save("tap", rustle(0.06, () => 2600, 1.2, tap(0.007)));
save("page", rustle(0.34, (part) => 900 + 2600 * part, 1.1, swell));
save("envelope", mix(0.42, [[0, 0.8, rustle(0.3, (part) => 3200 - 1800 * part, 1.1, swell)], [0.27, 1, rustle(0.12, () => 700, 1.4, tap(0.018))]]));
