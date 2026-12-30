# Saku promo media

Makes the vertical short, the wide tour and the screenshots from made-up households: one in Japan (English, yen) and one in Jakarta (Indonesian, rupiah). It never opens your own budget: every run creates new databases in `promo/.work`.

Needs Node 22+, FFmpeg, Microsoft Edge (or set `CHROME_PATH`), and a current build of Saku.

```sh
npm run deploy:build            # in the project folder
npm --prefix promo ci
npm --prefix promo run record       # films every scene; add -- short, -- tour, -- id-short, -- id-tour or -- calendar for less
npm --prefix promo run short:draft  # half size, for checking
npm --prefix promo run short        # 1080 x 1920
npm --prefix promo run tour         # 1920 x 1080, or tour:draft
npm --prefix promo run id-short     # the same videos in Indonesian; also id-tour. Add -- --draft for half size
npm --prefix promo run short -- --ja  # Japanese captions, also for the tour. The scenes are the English ones
npm --prefix promo run screenshots
```

| File | What it does |
| --- | --- |
| `homes.ts` | The two households: salary, envelopes, bills and spending |
| `seed.ts` | Turns a household into two years of transactions |
| `clock.cjs` | Keeps Saku on a fixed date, so a new recording matches the old one |
| `record.mjs` | The scenes: what gets clicked and typed, in a desktop window or on a phone |
| `build.mjs` | The order, captions, speed and camera moves |
| `video/` | The look and motion of both videos, rendered with [HyperFrames](https://github.com/heygen-com/hyperframes) |
| `screenshots.mjs` | Every page in light and dark, English with yen and Indonesian with rupiah |

Check every new recording and video for flicker: compare each frame with the ones around it, because sampled stills miss single empty frames. The Japanese captions use Noto Sans JP, which comes with Windows 11.

`clips`, `out` and `.work` stay out of git. Close other heavy programs while recording: a busy computer makes the recording stutter.

The caption font is [IBM Plex Sans](https://github.com/IBM/plex) (SIL Open Font License 1.1). `sounds.mjs` makes the three paper sounds.
