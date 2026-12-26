// Photographs every page with the sample household, light and dark, in English with yen and Indonesian with rupiah.
// Usage: node promo/screenshots.mjs   Writes promo/out/screenshots/<page>-<theme>[-idr].webp and the README's PNGs.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { openBrowser } from "./browser.mjs";
import { languageOf, moments, newRun, promo, seedHouseholds, serve } from "./household.mjs";

const size = { width: 1360, height: 875 };
const pages = [["budget", "/"], ["bills", "/bills"], ["ledger", "/ledger"], ["forecast", "/forecast"], ["utang", "/utang"], ["analytics", "/analytics"], ["backups", "/settings/backup"]];
const readme = { "budget-light": "budget", "ledger-light": "transactions", "analytics-dark": "analytics-dark" };
const out = join(promo, "out/screenshots");
mkdirSync(join(out, "readme"), { recursive: true });

const run = newRun();
const errors = [];
await seedHouseholds(run, ["shots", "id-shots"]);
await Promise.all(["shots", "id-shots"].map(async (household, index) => {
  const app = await serve(run, household, `shots-${household}`, 3330 + index);
  const page = await openBrowser({ port: 9530 + index, now: moments[household], language: languageOf(household), ...size });
  try {
    for (const theme of ["light", "dark"]) {
      await page.theme(theme, true);
      for (const [name, path] of pages) {
        // The backup page shows no money, so one currency is enough.
        if (name === "backups" && household === "id-shots") continue;
        await page.open(app.base + path);
        // Saku hides this button when no money is left to budget, so check that the sample still shows it.
        if (name === "budget" && !await page.evaluate("!!document.querySelector('.saving-add')")) throw new Error(`No Add button on Budget for ${household}.`);
        const picture = await page.screenshot();
        const file = `${name}-${theme}${household === "id-shots" ? "-idr" : ""}`;
        await sharp(picture).webp({ quality: 88 }).toFile(join(out, `${file}.webp`));
        if (readme[file]) await sharp(picture).png({ compressionLevel: 9 }).toFile(join(out, "readme", `${readme[file]}.png`));
      }
    }
    errors.push(...page.errors);
  } finally {
    page.close();
    app.stop();
  }
}));
console.log(`Screenshots are in ${out}${errors.length ? `\n${errors.length} page errors: ${[...new Set(errors.map((error) => error.split("\n")[0]))].join("; ")}` : ""}`);
process.exit(errors.length ? 1 : 0);
