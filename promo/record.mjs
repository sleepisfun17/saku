// Records the scenes, on the desktop unless a scene says otherwise. Usage: node promo/record.mjs [short | tour | id-short | id-tour | scene ...]
// Writes promo/clips/<scene>.mp4 and <scene>.json (when and where it tapped).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { openBrowser, sleep } from "./browser.mjs";
import { languageOf, moments, newRun, promo, seedHouseholds, serve } from "./household.mjs";

/** Nearly square, so the whole window fits a vertical video. Any narrower and Saku switches to its phone layout. */
const desktop = { width: 1040, height: 1000, scale: 2 };
/** The window in the wide tour. Width and height times scale must be even numbers, or the video cannot be saved. */
const wide = { width: 1360, height: 848, scale: 1.5 };
const phone = { width: 390, height: 700, scale: 3, mobile: true };
const FPS = 60;

/** Elements are found by CSS selector, and by visible text when given. */
const find = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.getClientRects().length && ${text ? `new RegExp(${JSON.stringify(text)}, "i").test(e.getAttribute("aria-label") + " " + e.textContent)` : "true"})`;

/** What to click and type in each language. The names must match homes.ts and Saku's own labels. */
const english = {
  december: "december", payday: "payday", fill: [["Groceries", "52000"], ["Eating out", "16000"]],
  split: { total: "4,860", payeeLabel: "payee", payee: "Super", categoryLabel: "category", amountLabel: "amount", first: "Groc", part: "3,980", second: "House", names: ["Groceries", "Household items"] },
  nextMonth: "next month", previousMonth: "previous month", seasonalBill: "Electricity", fromPastBills: "from past bills", roundTo: "500", firstBill: "Water",
  repay: "log repayment", repayAmount: "5000", cumulative: "cumulative", cashFlow: "cash flow", dark: "dark", bills: "Bills",
};
const indonesian = {
  december: "id-december", payday: "id-payday", fill: [["Belanja dapur", "2.400.000"], ["Makan di luar", "700.000"]],
  split: { total: "186.500", payeeLabel: "penerima", payee: "Mini", categoryLabel: "kategori", amountLabel: "jumlah", first: "Belanja", part: "142.000", second: "Kebutuhan", names: ["Belanja dapur", "Kebutuhan rumah"] },
  nextMonth: "bulan berikutnya", previousMonth: "bulan sebelumnya", seasonalBill: "Listrik", fromPastBills: "dari tagihan lalu", roundTo: "Rp5\\.000", firstBill: "Air PDAM",
  repay: "catat pembayaran", repayAmount: "200.000", cumulative: "kumulatif", cashFlow: "arus kas", dark: "gelap", bills: "Tagihan",
};

function scenesIn(t) {
const scenes = {
  payday: {
    household: t.payday, path: "/", pointer: [700, 640],
    async act({ rest, move }) {
      await rest(700);
      await move("document.querySelector('.hero-metric strong')", 700);
      await rest(1500);
    },
  },
  fill: {
    household: t.payday, path: "/", pointer: [600, 640],
    async before({ glide }) { await glide("document.querySelector('.metrics')", 24, 1); },
    async act({ click, type, rest, press, until }) {
      await rest(400);
      for (const [name, amount] of t.fill) {
        await click(find(".amount-edit", name));
        await type(amount);
        await press("Enter");
        await until(`!document.querySelector(".allocation-form")`);
        await rest(700);
      }
      await rest(1300);
    },
  },
  split: {
    household: t.december, path: "/", pointer: [420, 420],
    async act({ click, type, rest, press, until }) {
      await rest(300);
      await click("document.querySelector('.sidebar-quick-add')");
      await until("!!document.querySelector('dialog[open] .quick-tx-form')");
      await rest(400);
      await type(t.split.total);
      await click(find("dialog input[role=combobox]", t.split.payeeLabel));
      await type(t.split.payee);
      await press("Enter");
      await rest(200);
      await click(find("dialog input[role=combobox]", t.split.categoryLabel));
      await type("split");
      await press("Enter");
      await until("!!document.querySelector('.split-editor')");
      await rest(500);
      const box = (index, kind) => find(".split-editor input", `split ${index} ${kind}`);
      // The first category is already selected, ready to type over.
      await type(t.split.first);
      await press("Enter");
      await click(box(1, t.split.amountLabel));
      await type(t.split.part);
      await click(box(2, t.split.categoryLabel));
      await type(t.split.second);
      await press("Enter");
      await until(`${box(1, t.split.categoryLabel)}.value === "${t.split.names[0]}" && ${box(2, t.split.categoryLabel)}.value === "${t.split.names[1]}"`);
      await rest(1500);
    },
  },
  calendar: {
    household: t.december, path: "/bills", pointer: [560, 700],
    async act({ click, rest }) {
      await rest(500);
      await click(find("button", t.nextMonth));
      await rest(1000);
      await click(find("button", t.nextMonth));
      await rest(1000);
      await click(find("button", t.previousMonth));
      await rest(800);
      await click(find("button", t.previousMonth));
      await rest(900);
      await click(find(".month-day", t.seasonalBill));
      await rest(1300);
    },
  },
  winter: {
    household: t.december, path: "/bills", pointer: [700, 600],
    async before({ click, until, glide, evaluate }) {
      await click(find(".bill-name", t.seasonalBill));
      await until("!!document.querySelector('dialog[open] [name=byMonth]')");
      await evaluate("document.querySelector('[name=byMonth]').click()");
      await until("!!document.querySelector('.month-rows.compared')");
      await glide("document.querySelector('.month-amounts')", 130, 1);
    },
    async act({ click, rest, glide, until }) {
      await rest(400);
      await click(find("dialog button", t.fromPastBills));
      await until("!!document.querySelector('.month-round')");
      await rest(900);
      await click(find(".month-round button", t.roundTo));
      await rest(1000);
      await glide("document.querySelector('.month-amounts-saving')", 640, 900);
      await rest(1700);
    },
  },
  forecast: {
    household: t.december, path: "/forecast", pointer: [500, 640],
    async act({ rest, glide, move }) {
      await rest(300);
      await move("[...document.querySelectorAll('.metric small')].at(-1)", 600);
      await rest(1400);
      await glide(find("main table", t.firstBill), 190, 1000);
      await rest(1700);
    },
  },
  phone: {
    household: t.december, path: "/bills", screen: phone,
    async before({ glide }) { await glide("document.querySelector('.bills-total')", 78, 1); },
    async act({ tap, rest }) {
      await rest(1100);
      await tap(find("button", t.nextMonth));
      await rest(1900);
    },
  },
};

// The tour shows the same scenes in a wider window, and a few more.
const again = (name, changes) => ({ ...scenes[name], screen: wide, ...changes });
Object.assign(scenes, {
  "tour-payday": again("payday", { pointer: [900, 560] }),
  "tour-fill": again("fill", { pointer: [800, 520] }),
  "tour-split": again("split", { pointer: [560, 380] }),
  "tour-calendar": again("calendar", { pointer: [700, 640] }),
  "tour-winter": again("winter", {
    pointer: [900, 520],
    async before(tools) {
      await scenes.winter.before(tools);
      await tools.glide("document.querySelector('.month-amounts')", 110, 1);
    },
    async act({ click, rest, glide, until }) {
      await rest(500);
      await click(find("dialog button", t.fromPastBills));
      await until("!!document.querySelector('.month-round')");
      await rest(900);
      await click(find(".month-round button", t.roundTo));
      await rest(1100);
      await glide("document.querySelector('.month-amounts-saving')", 520, 1000);
      await rest(2000);
    },
  }),
  "tour-forecast": again("forecast", { pointer: [700, 560] }),
  "tour-loans": {
    household: t.december, path: "/utang", screen: wide, pointer: [820, 620],
    async act({ click, type, rest, until }) {
      await rest(900);
      await click(find("button", t.repay));
      await until("!!document.querySelector('dialog[open] [name=amount]')");
      await rest(400);
      await click("document.querySelector('dialog[open] [name=amount]')");
      await type(t.repayAmount);
      await rest(400);
      await click("document.querySelector('dialog[open] button[type=submit]')");
      await until("!document.querySelector('dialog[open]')");
      await rest(1900);
    },
  },
  "tour-reports": {
    household: t.december, path: "/analytics", screen: wide, pointer: [820, 700],
    async act({ click, rest }) {
      await rest(1300);
      await click(find("button", t.cumulative));
      await rest(1900);
      await click(find("button", t.cashFlow));
      await rest(2000);
    },
  },
  "tour-dark": {
    household: t.december, path: "/", screen: wide, pointer: [520, 300],
    async act({ click, rest, until }) {
      await rest(500);
      await click("document.querySelector('.theme-control')");
      await rest(400);
      await click(find(".theme-menu [role=option]", t.dark));
      await until("document.documentElement.dataset.theme === 'dark'");
      await rest(1300);
      await click(find("aside a", t.bills));
      await until("location.pathname === '/bills' && !!document.querySelector('.month-calendar')");
      await rest(1900);
    },
  },
  "tour-backup": {
    household: t.december, path: "/settings/backup", screen: wide, pointer: [760, 560],
    // Only points at the button: clicking would save a file on this computer.
    async act({ move, rest }) {
      await rest(600);
      await move("document.querySelector('a[download]')", 700);
      await rest(1800);
    },
  },
});

return scenes;
}

/** Only in Indonesian: saving for the trip home at Lebaran, which takes the place of the winter bills. */
const mudik = {
  household: "id-mudik", path: "/", pointer: [700, 640],
  async before({ click, until, type, evaluate, glide, rest }) {
    // The goal and its date are ready. The video starts where the amount goes in.
    await evaluate(`${find(".row-settings", "Mudik Lebaran")}.click()`);
    await until("!!document.querySelector('dialog[open] [name=fundingGoalType]')");
    await click(find("dialog button", "target dana"));
    await click(find("[role=option]", "sebelum tanggal"));
    await until("!!document.querySelector('dialog[open] [name=fundingGoalAmount]')");
    await glide("document.querySelector('dialog[open] [name=fundingTargetDate]').parentElement", 480, 1);
    await click("document.querySelector('dialog[open] [name=fundingTargetDate]').parentElement.querySelector('input[type=text]')");
    await type("05/03/2027");
    await evaluate("document.activeElement.blur()");
    await glide("document.querySelector('dialog[open] [name=fundingGoalAmount]')", 330, 1);
    await rest(200);
  },
  async act({ click, type, rest, until, glide }) {
    await rest(400);
    await click("document.querySelector('dialog[open] [name=fundingGoalAmount]')");
    await type("5.400.000");
    await rest(500);
    await click(find("dialog button", "simpan kategori"));
    await until("!document.querySelector('dialog[open]')");
    await rest(300);
    await click(find("button", "pintasan anggaran"));
    await until("!!document.querySelector('dialog[open] [name=method]')");
    await rest(700);
    await click(find("dialog button", "terapkan"));
    await until("!document.querySelector('dialog[open]')");
    await rest(1100);
    await glide(find(".envelope-table th", "Mudik Lebaran"), 420, 900);
    await rest(1500);
  },
};
const named = (list) => Object.fromEntries(Object.entries(list).map(([name, scene]) => [`id-${name}`, scene]));
const { winter: _winter, ...shared } = scenesIn(indonesian);
const scenes = { ...scenesIn(english), ...named({ ...shared, mudik, "tour-mudik": { ...mudik, screen: wide, pointer: [820, 560] } }) };

/** The percentage of the screen that clearly differs. The same screen gives up to 0.3 (compression, text cursor), one missed step 0.8 or more. */
async function difference(...pictures) {
  const [a, b] = await Promise.all(pictures.map((picture) => sharp(picture).resize(195, 350, { fit: "fill" }).greyscale().raw().toBuffer()));
  return (a.filter((value, i) => Math.abs(value - b[i]) > 45).length / a.length) * 100;
}

async function record(run, name, index, attempt) {
  const { household, path, before, act, screen = desktop, pointer } = scenes[name];
  const limit = setTimeout(() => { console.error(`${name}: took too long`); process.exit(1); }, 45_000);
  const app = await serve(run, household, `${name}-${attempt}`, 3310 + index);
  const page = await openBrowser({ port: 9510 + index, now: moments[household], language: languageOf(household), ...screen });
  try {
    const { send, evaluate, until } = page;
    await page.theme("light");
    await page.open(app.base + path);
    let started = null;
    const taps = [];
    const moves = [];
    const elapsed = () => (performance.now() - started) / 1000;
    let mouse = pointer;
    const middle = async (element) => {
      await until(`!!(${element})`);
      const [x, y] = await evaluate(`(() => { const r = (${element}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      if (y < 0 || y > screen.height) throw new Error(`Off screen (${Math.round(y)}): ${element}`);
      return [Math.round(x), Math.round(y)];
    };
    /** Glides the mouse to the element. The video draws the pointer itself, with the same easing. */
    const move = async (element, ms = 420) => {
      const [x, y] = await middle(element);
      const [fromX, fromY] = mouse;
      const begin = performance.now();
      if (started) moves.push({ t: elapsed(), length: ms / 1000, x, y });
      for (let p = 0; p < 1;) {
        p = Math.min(1, (performance.now() - begin) / ms);
        const eased = p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2;
        send("Input.dispatchMouseEvent", { type: "mouseMoved", x: fromX + (x - fromX) * eased, y: fromY + (y - fromY) * eased });
        await sleep(16);
      }
      mouse = [x, y];
    };
    const click = async (element, ms) => {
      await move(element, ms);
      const [x, y] = mouse;
      if (started) taps.push({ t: elapsed(), x, y });
      send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await sleep(60);
      send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
      await sleep(180);
    };
    const tap = async (element) => {
      const [x, y] = await middle(element);
      if (started) taps.push({ t: elapsed(), x, y });
      // Not awaited: the browser can hold back its answer while it is recording.
      send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await sleep(60);
      send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(220);
    };
    const tools = {
      evaluate, until, tap, click, move, rest: sleep,
      type: async (text) => { for (const letter of text) { await send("Input.insertText", { text: letter }); await sleep(85); } },
      press: async (key) => {
        for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
        await sleep(150);
      },
      /** Scrolls until the element is `top` pixels below the top of the screen. */
      glide: (element, top, ms) => evaluate(`new Promise((done) => {
        const target = ${element};
        let box = target.parentElement;
        while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        box ??= document.scrollingElement;
        const from = box.scrollTop, by = target.getBoundingClientRect().top - ${top}, start = performance.now();
        // An idle headless browser can stop drawing. The timer keeps the scroll going, and scrolling makes it draw again.
        const soon = (next) => { const timer = setTimeout(run, 50); const frame = requestAnimationFrame(run); function run() { clearTimeout(timer); cancelAnimationFrame(frame); next(); } };
        soon(function step() {
          const p = Math.max(0, Math.min(1, (performance.now() - start) / ${ms}));
          box.scrollTo({ top: from + by * (p < .5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2), behavior: "instant" });
          p < 1 ? soon(step) : done(true);
        });
      })`),
    };
    await before?.(tools);
    mouse = pointer;
    await sleep(500);

    const folder = join(run, `${name}-frames-${attempt}`);
    mkdirSync(folder);
    const frames = [];
    /** `until`: only for a screenshot, when it was ready. */
    const keep = (data, time, until) => {
      const file = `${String(frames.length).padStart(5, "0")}.jpg`;
      frames.push({ file, time, until });
      writeFileSync(join(folder, file), Buffer.from(data, "base64"));
    };
    page.onFrame(({ data, metadata }) => keep(data, metadata.timestamp));
    const cast = () => send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
    await cast();
    while (!frames.length) await sleep(10);
    const clockStart = Date.now() / 1000;
    started = performance.now();
    // The stream sometimes goes quiet while the page still moves. A screenshot fills the hole and makes the browser draw again.
    let looking = false;
    const watchdog = setInterval(async () => {
      if (looking || Date.now() / 1000 - frames.at(-1).time < 0.15) return;
      looking = true;
      const time = Date.now() / 1000;
      await send("Page.captureScreenshot", { format: "jpeg", quality: 92 }).then(({ data }) => keep(data, time, Date.now() / 1000), () => {});
      looking = false;
    }, 50);
    await act(tools);
    const length = (performance.now() - started) / 1000;
    clearInterval(watchdog);
    while (looking) await sleep(10);
    await send("Page.stopScreencast");
    // When the stream woke up during a screenshot, the screenshot may show a later moment than the frame after it: a jump back. The stream is enough then.
    const streamed = frames.filter(({ until }) => !until);
    frames.splice(0, frames.length, ...frames.filter(({ time, until }) => !until || !streamed.some((frame) => frame.time > time && frame.time <= until)));
    frames.sort((a, b) => a.time - b.time);
    const gap = Math.max(...frames.map(({ time }, i) => (frames[i + 1]?.time ?? clockStart + length) - time));
    // Quiet moments are photographed too, so a long gap means the recording froze.
    if (gap > 0.6) throw new Error(`the recording froze for ${gap.toFixed(1)} seconds, record it again`);
    const off = await difference(join(folder, frames.at(-1).file), await page.screenshot());
    if (off > 0.6) throw new Error(`the recording stopped before the scene did (${off.toFixed(1)}% differs)`);

    // Frames only arrive when something moves, so each one is held until the next.
    const at = frames.map(({ time }, i) => (i ? Math.max(0, time - clockStart) : 0));
    const list = frames.map(({ file }, i) => `file '${file}'\nduration ${Math.max(0.001, (at[i + 1] ?? length) - at[i]).toFixed(4)}`).join("\n");
    writeFileSync(join(folder, "frames.txt"), `${list}\nfile '${frames.at(-1).file}'\n`);
    mkdirSync(join(promo, "clips"), { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-i", join(folder, "frames.txt"), "-vf", `fps=${FPS},tpad=stop_mode=clone:stop_duration=5`, "-t", length.toFixed(3),
      "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-g", String(FPS / 2), "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(promo, "clips", `${name}.mp4`)]);
    writeFileSync(join(promo, "clips", `${name}.json`), JSON.stringify({ length, ...screen, pointer, moves, taps }, null, 1));
    console.log(`${name}: ${length.toFixed(1)}s, ${frames.length} frames, longest gap ${Math.round(Math.max(...[...at.slice(1), length].map((time, i) => time - at[i])) * 1000)}ms, ${taps.length} taps${page.errors.length ? `, page errors: ${page.errors.join("; ")}` : ""}`);
  } catch (error) {
    writeFileSync(join(run, `${name}-failed.png`), await page.screenshot());
    throw new Error(`${name}: ${error.message}\nSee ${join(run, `${name}-failed.png`)}`);
  } finally {
    clearTimeout(limit);
    page.close();
    app.stop();
  }
}

process.setMaxListeners(200);
const groupOf = (name) => `${name.startsWith("id-") ? "id-" : ""}${/^(id-)?tour-/.test(name) ? "tour" : "short"}`;
const wanted = process.argv.slice(2).flatMap((name) => (scenes[name] ? [name] : Object.keys(scenes).filter((other) => groupOf(other) === name)).concat(scenes[name] || ["short", "tour", "id-short", "id-tour"].includes(name) ? [] : [name]));
const unknown = wanted.filter((name) => !scenes[name]);
if (unknown.length) throw new Error(`Unknown scene: ${unknown.join(", ")}. Choose from ${Object.keys(scenes).join(", ")}.`);
const names = wanted.length ? wanted : Object.keys(scenes);
const run = newRun();
await seedHouseholds(run, [...new Set(names.map((name) => scenes[name].household))]);
let failed = false;
// One at a time: recordings side by side make each other stall for seconds.
for (const [index, name] of names.entries()) {
  // A freeze is bad luck, so the scene gets three tries.
  for (let attempt = 1; ; attempt += 1) {
    const error = await record(run, name, index, attempt).then(() => null, (reason) => reason);
    if (!error) break;
    console.error(error.message);
    if (attempt === 3 || !/recording/.test(error.message.split("\n")[0])) { failed = true; break; }
  }
}
process.exit(failed ? 1 : 0);
