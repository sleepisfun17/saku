// Starts the clock at SAKU_PROMO_NOW so every recording shows the same dates. Load with `node --require`.
const start = Date.parse(process.env.SAKU_PROMO_NOW ?? "");
if (Number.isNaN(start)) throw new Error("Set SAKU_PROMO_NOW to a date and time, such as 2026-12-09T10:00:00+09:00.");
const RealDate = Date;
const offset = start - RealDate.now();
globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + offset);
  }
  static now() { return RealDate.now() + offset; }
  // Next.js copies only the functions defined on Date itself, not inherited ones.
  static parse(text) { return RealDate.parse(text); }
  static UTC(...parts) { return RealDate.UTC(...parts); }
};
