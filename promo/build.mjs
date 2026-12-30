// Cuts the recorded scenes and renders a video. Usage: node promo/build.mjs <short | tour | id-short | id-tour> [--draft] [--ja]
import { execFile, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { newRun, promo } from "./household.mjs";

const draft = process.argv.includes("--draft");
/** Japanese captions for the short and the tour. Saku has no Japanese, so the scenes stay English, with the household in yen. */
const japanese = process.argv.includes("--ja");
const FPS = 30;
const OUTRO = 3.6;
/** How long a scene stays under the next one while that slides in. */
const TAIL = 0.4;

/**
 * from, to: seconds of the recording. speed: how much faster it plays. hold: extra seconds on the last picture.
 * camera: [seconds of the recording, zoom, x, y]. x and y are places on the recorded screen: 1040 x 1000 in the short, 1360 x 848 in the tour.
 */
const short = [
  { id: "payday", heading: "Your month starts<br>on payday.", detail: "Not on the 1st.", hold: 0.3, camera: [[0, 1, 520, 500], [0.5, 1.9, 390, 330]] },
  { id: "fill", heading: "Give every yen<br>a job.", detail: "Fill your envelopes until nothing is left over.", hold: 0.4, camera: [[0, 1.28, 640, 410], [3.7, 1.9, 390, 110]] },
  { id: "split", heading: "One receipt,<br>two categories.", detail: "Type one part. Saku works out the rest.", speed: 1.3, hold: 0.4, camera: [[0, 1, 520, 500], [0.8, 1.55, 515, 600]] },
  { id: "calendar", heading: "See every bill,<br>month by month.", detail: "Click a day to see what is due.", speed: 1.25, camera: [[0, 1.75, 470, 380], [6.1, 1.28, 640, 410]] },
  { id: "winter", heading: "Winter bills,<br>no surprise.", detail: "Fill each month from what you paid before.", camera: [[0, 1.6, 518, 330], [3.5, 1.6, 518, 560]] },
  { id: "forecast", heading: "Know what is<br>safe to spend.", detail: "Before the next payday comes.", camera: [[0, 1.28, 640, 410], [0.3, 1.9, 900, 300], [2.1, 1.28, 640, 410]] },
  { id: "phone", heading: "On your phone,<br>too.", detail: "The same budget, away from your desk.", camera: [[0, 1, 195, 350]] },
];
const tour = [
  { id: "tour-payday", heading: "Your month starts on payday.", detail: "Not on the 1st.", hold: 1, camera: [[0, 1, 680, 425], [0.7, 1.6, 480, 290]] },
  { id: "tour-fill", heading: "Give every yen a job.", detail: "Fill your envelopes until nothing is left over.", hold: 1, camera: [[0, 1.2, 800, 355], [3.7, 1.6, 480, 120]] },
  { id: "tour-split", heading: "One receipt, two categories.", detail: "Type one part. Saku works out the rest.", hold: 0.6, camera: [[0, 1, 680, 425], [0.9, 1.22, 680, 500]] },
  { id: "tour-calendar", heading: "See every bill, month by month.", detail: "Click a day to see what is due.", hold: 0.6, camera: [[0, 1.15, 800, 400], [0.6, 1.45, 600, 380], [6.2, 1.15, 800, 400]] },
  { id: "tour-winter", heading: "Winter bills, no surprise.", detail: "Fill each month from what you paid before, and know how much to set aside.", hold: 0.6, camera: [[0, 1.4, 680, 330], [3.6, 1.4, 680, 480]] },
  { id: "tour-forecast", heading: "Know what is safe to spend.", detail: "Before the next payday comes.", hold: 0.8, camera: [[0, 1.1, 800, 425], [0.4, 1.6, 1100, 300], [2.1, 1.15, 800, 425]] },
  { id: "tour-loans", heading: "Remember who owes whom.", detail: "Money lent and borrowed, with every repayment.", hold: 0.4, camera: [[0, 1.15, 800, 370]] },
  { id: "tour-reports", heading: "See where it went.", detail: "By day, as a running total, or money in and out.", camera: [[0, 1.15, 800, 480]] },
  { id: "tour-dark", heading: "Light or dark.", detail: "Or let it follow your system.", camera: [[0, 1.5, 300, 200], [1.9, 1, 680, 425]] },
  { id: "tour-backup", heading: "Your data stays yours.", detail: "It lives on your own computer. Save a copy whenever you like.", hold: 0.3, camera: [[0, 1, 680, 425], [0.6, 1.25, 800, 340]] },
  { id: "phone", heading: "On your phone, too.", detail: "The same budget, away from your desk.", hold: 0.6, camera: [[0, 1, 195, 350]] },
];
// The same scenes with Indonesian captions. The winter bills make way for the trip home at Lebaran.
const indonesian = {
  "id-payday": { heading: "Bulanmu mulai<br>saat gajian.", detail: "Bukan tanggal 1." },
  "id-fill": { heading: "Setiap rupiah<br>ada tugasnya.", detail: "Isi amplop sampai tidak ada yang tersisa." },
  "id-split": { heading: "Satu struk,<br>dua kategori.", detail: "Ketik satu bagian. Saku hitung sisanya." },
  "id-calendar": { heading: "Semua tagihan,<br>bulan demi bulan.", detail: "Klik tanggalnya untuk lihat tagihannya." },
  "id-forecast": { heading: "Tahu berapa yang<br>aman dibelanjakan.", detail: "Sebelum gajian berikutnya." },
  "id-phone": { heading: "Di HP<br>juga bisa.", detail: "Anggaran yang sama, di mana saja." },
  "id-tour-winter": { heading: "AC nyala terus? Tenang.", detail: "Isi tiap bulan dari tagihan lalu, dan tahu berapa yang perlu disisihkan." },
  "id-tour-loans": { heading: "Siapa utang ke siapa.", detail: "Uang yang dipinjam dan dipinjamkan, lengkap dengan cicilannya." },
  "id-tour-reports": { heading: "Uangnya ke mana saja?", detail: "Per hari, total berjalan, atau arus kas." },
  "id-tour-dark": { heading: "Terang atau gelap.", detail: "Bisa juga ikut sistemmu." },
  "id-tour-backup": { heading: "Datamu tetap milikmu.", detail: "Tersimpan di komputermu sendiri. Cadangkan kapan saja." },
};
/** [heading, line below it]. A tour heading fits about 8 letters on a line. */
const translated = {
  payday: ["1か月は<br>給料日から。", "1日始まりではありません。"],
  fill: ["すべてのお金に<br>役割を。", "残りがゼロになるまで、封筒に振り分けます。"],
  split: ["レシート1枚、<br>カテゴリは2つ。", "片方を入力すれば、残りはSakuが計算します。"],
  calendar: ["支払い予定を<br>月ごとに。", "日付を選ぶと、その日の支払いがわかります。"],
  winter: ["冬の光熱費も<br>慌てない。", "過去の支払いをもとに、月ごとの金額を入力。"],
  forecast: ["使っていい金額が<br>わかる。", "次の給料日が来る前に。"],
  phone: ["スマホでも。", "デスクを離れても、同じ予算を。"],
  "tour-winter": ["冬の光熱費も<br>慌てない。", "過去の支払いから月ごとの金額を入力。給料日ごとの積立額もわかります。"],
  "tour-loans": ["お金の貸し借りを<br>忘れない。", "貸したお金も借りたお金も、返済の記録つき。"],
  "tour-reports": ["お金の行き先が<br>見える。", "日別、累計、収支で表示。"],
  "tour-dark": ["ライトでも<br>ダークでも。", "システムの設定に合わせることもできます。"],
  "tour-backup": ["データは<br>自分の手元に。", "自分のPCに保存。バックアップはいつでも。"],
};
if (japanese) for (const scene of [...short, ...tour]) [scene.heading, scene.detail] = translated[scene.id] ?? translated[scene.id.replace("tour-", "")];
/** Rupiah amounts are longer, so these scenes need another view. */
const cameras = {
  "id-payday": [[0, 1, 520, 500], [0.5, 1.8, 400, 415]],
  "id-calendar": [[0, 1.5, 560, 380], [6.1, 1.28, 640, 410]],
};
const flat = (heading) => heading.replaceAll("<br>", " ");
const translate = (list) => list.map((scene) => {
  const id = `id-${scene.id}`;
  const own = indonesian[id];
  const { heading, detail } = own ?? indonesian[id.replace("tour-", "")];
  return { ...scene, ...(cameras[id] && { camera: cameras[id] }), id, heading: list === tour ? flat(heading) : heading, detail };
});
const mudik = { heading: "Mudik Lebaran,<br>tanpa panik.", detail: "Pasang target, Saku bagi rata tiap gajian." };
const shortId = translate(short.filter(({ id }) => id !== "winter"));
shortId.splice(4, 0, { id: "id-mudik", ...mudik, hold: 0.4, camera: [[0, 1.6, 518, 560], [2.9, 1.28, 640, 410], [7.2, 1.28, 640, 800]] });
const tourId = translate(tour);
tourId.splice(4, 0, { id: "id-tour-mudik", heading: flat(mudik.heading), detail: mudik.detail, hold: 0.8, camera: [[0, 1.35, 680, 425], [2.9, 1.2, 800, 355], [7.2, 1.2, 800, 425]] });

/** frames: the size of each kind of screen in the video. leave, arrive: where they move when the phone takes over. */
const phone = { width: 500, height: 897 };
const [, prefix = "", format] = /^(id-)?(.+)$/.exec(process.argv[2] ?? "") ?? [];
const name = prefix + format;
const formats = {
  short: { scenes: prefix ? shortId : short, size: [1080, 1920], frames: { desktop: { width: 1000, height: 962 }, phone }, leave: { x: -1100 }, arrive: { x: 860 } },
  tour: { scenes: prefix ? tourId : tour, size: [1920, 1080], frames: { desktop: { width: 1360, height: 848 }, phone }, leave: { x: 1500 }, arrive: { y: 1050 } },
};
if (!Object.hasOwn(formats, format)) throw new Error("Choose what to build: short, tour, id-short or id-tour.");
if (japanese && prefix) throw new Error("--ja is for short and tour.");
const end = japanese
  ? { line: "給料日から始まる<br>家計管理。", more: "無料・オープンソース。<br>Windowsでも自分のサーバーでも。<br>アプリの表示は英語とインドネシア語です。" }
  : prefix
  ? { line: "Anggaran yang mulai<br>dari gajianmu.", more: "Gratis dan open source,<br>untuk Windows atau server sendiri." }
  : { line: "Budgeting built around<br>your payday.", more: "Free and open source,<br>for Windows or your own server." };
const { scenes, size: fullSize, frames, leave, arrive } = formats[format];

const run = newRun();
const folder = join(run, name);
cpSync(join(promo, "video"), folder, { recursive: true });
mkdirSync(join(folder, "assets"), { recursive: true });
cpSync(join(promo, "node_modules/gsap/dist/gsap.min.js"), join(folder, "assets/gsap.min.js"));

const frame = (seconds) => Math.round(seconds * FPS) / FPS;
let clock = 0;
const plan = scenes.map((scene) => {
  const { from = 0, speed = 1, hold = 0 } = scene;
  const info = JSON.parse(readFileSync(join(promo, "clips", `${scene.id}.json`), "utf8"));
  const to = Math.min(scene.to ?? info.length, info.length);
  const start = clock;
  clock = frame(start + (to - from) / speed + hold);
  return {
    ...scene, from, to, speed, start, end: clock, kind: info.mobile ? "phone" : "desktop", size: [info.width, info.height], pointer: info.pointer,
    moves: info.moves.filter(({ t }) => t >= from && t < to).map(({ t, length, x, y }) => ({ t: (t - from) / speed, length: length / speed, x, y })),
    camera: scene.camera.map(([t, ...rest]) => [(t - from) / speed, ...rest]),
    taps: info.taps.filter(({ t }) => t >= from && t <= to).map(({ t, x, y }) => ({ t: (t - from) / speed, x, y })),
  };
});
const outro = clock;
const total = frame(outro + OUTRO);

await Promise.all(plan.map(({ id, from, to, speed, start, end }) => promisify(execFile)("ffmpeg", ["-v", "error", "-y", "-ss", String(from), "-t", String(to - from), "-i", join(promo, "clips", `${id}.mp4`),
  "-vf", `setpts=(PTS-STARTPTS)/${speed},fps=${FPS},tpad=stop_mode=clone:stop_duration=6`, "-t", (end - start + TAIL).toFixed(3),
  "-an", "-c:v", "libx264", "-crf", "12", "-g", String(FPS), "-pix_fmt", "yuv420p", join(folder, "assets", `${id}.mp4`)])));

const time = (seconds) => seconds.toFixed(4);
const shot = ({ id, kind, size, pointer, taps, start, end }, index) => {
  const pixel = frames[kind].width / size[0];
  return `<div class="shot" id="shot-${id}"><div class="camera" style="width:${frames[kind].width}px;height:${size[1] * pixel}px">
  <video id="video-${id}" class="clip" src="assets/${id}.mp4" data-start="${time(start)}" data-duration="${time(end - start + TAIL)}" data-track-index="${1 + (index % 2)}" muted playsinline></video>
  ${taps.map(({ x, y }) => `<span class="tap" style="left:${(x * pixel).toFixed(1)}px;top:${(y * pixel).toFixed(1)}px"></span>`).join("")}
  ${pointer ? '<svg class="pointer" viewBox="0 0 24 24"><path d="M5 2.5v16.2l4.3-4 2.7 6.3 3-1.3-2.7-6.1h5.9z" /></svg>' : ""}</div></div>`;
};
const shots = (kind) => plan.map((scene, index) => (scene.kind === kind ? shot(scene, index) : "")).join("\n");
const captions = plan.map(({ id, heading, detail, start, end }) => `<section id="caption-${id}" class="clip caption" data-start="${time(start)}" data-duration="${time(end - start)}" data-track-index="3"><span class="heading">${heading}</span><span class="detail">${detail}</span></section>`);
const sounds = [
  ...plan.slice(1).map(({ start }) => ["page", start, 0.34, 0.12]),
  ...plan.flatMap(({ start, taps }) => taps.map(({ t }) => ["tap", start + t, 0.06, 0.16])),
  ["envelope", outro, 0.42, 0.17],
].map(([sound, start, length, volume], index) => `<audio id="sound-${index}" class="clip" src="assets/${sound}.wav" data-start="${time(start)}" data-duration="${length}" data-volume="${volume}" data-track-index="${sound === "tap" ? 6 : 5}"></audio>`);

const [width, height] = draft ? fullSize.map((side) => side / 2) : fullSize;
const data = JSON.stringify({ outro, frames, leave, arrive, scenes: plan.map(({ id, start, end, kind, size, pointer, camera, moves, taps }) => ({ id, start, end, kind, size, pointer, camera, moves, taps })) });
writeFileSync(join(folder, "index.html"), `<!doctype html>
<html lang="${japanese ? "ja" : prefix ? "id" : "en"}">
<head><meta charset="utf-8"><title>Saku</title><link rel="stylesheet" href="style.css">${draft ? "<style>:root { --canvas-scale: .5; } main#saku { width: ${width}px; height: ${height}px; }</style>" : ""}</head>
<body>
<main id="saku" class="${format}" data-composition-id="saku-${name}" data-start="0" data-duration="${time(total)}" data-width="${width}" data-height="${height}" data-fps="${FPS}" data-plan='${data}'>
<div class="canvas">
<div class="steps" aria-hidden="true">${plan.map(() => "<i><b></b></i>").join("")}</div>
${captions.join("\n")}
<div class="desktop"><div class="screen">
${shots("desktop")}
</div></div>
<div class="phone"><div class="screen">
${shots("phone")}
</div></div>
<section id="outro" class="clip outro" data-start="${time(outro)}" data-duration="${time(OUTRO)}" data-track-index="4">
<img src="assets/saku.svg" alt=""><div class="name">Saku</div>
<div class="line">${end.line}</div>
<div class="more">${end.more}<br><b>github.com/sleepisfun17/saku</b></div>
</section>
${sounds.join("\n")}
</div>
</main>
<script src="assets/gsap.min.js"></script><script src="timeline.js"></script>
</body>
</html>
`);

mkdirSync(join(promo, "out"), { recursive: true });
const file = join(promo, "out", `saku-${name}${japanese ? "-ja" : ""}${draft ? "-draft" : ""}.mp4`);
console.log(`${total.toFixed(1)} seconds: ${plan.map(({ id, start }) => `${id} ${start.toFixed(1)}`).join(", ")}, outro ${outro.toFixed(1)}`);
// Fast capture is off because it leaves single empty frames where a scene should be.
const { status } = spawnSync(process.execPath, [join(promo, "node_modules/hyperframes/bin/hyperframes.mjs"), "render", folder, "-o", file, "--fps", String(FPS),
  "--quality", draft ? "draft" : "delivery", "--video-frame-format", "png", "--experimental-fast-capture=false", "--quiet"], { stdio: "inherit", env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1" } });
if (status) process.exit(status);
console.log(file);
