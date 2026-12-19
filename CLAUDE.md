# Dead Signal

A Survivor.io-style sci-fi zombie survivor (auto-aim, level-up picks, gun evolutions, gear meta,
Ascension) for phones and PC, built with Vite + TypeScript + Three.js. Live at
https://deadsignal.info. Owner: Brian (BShack).

## Ground rules

- **All editions show the same UI** (website, iPhone, Android, CrazyGames). Never hide a feature on one edition because its ads or payments aren't live yet: show it and make it free or "opens at launch" instead.

- **Test first, prod when Brian says.** Work branches off `test`; open the PR into `test` and merge it. That
  redeploys the preview at **https://deadsignal.info/test/** (own save, no cloud sync, no stats, red TEST BUILD
  tag). Always give Brian that link (plus `?playtest=N` or other test params). Only when Brian says "push to prod"
  do you PR `test` into `main` (tests + build first). Keep `test` up to date with `main` (merge `main` into `test`
  after any hotfix that goes straight to `main`). Phone apps (Play/App Store builds) are built from `main`.
- **Every change goes through a PR.** Branch from `test`, open a PR, merge it. A push to `main`
  auto-deploys to GitHub Pages (`.github/workflows/deploy.yml` runs `npm test` and `npm run build`
  first; CI does not run on PRs, so run both locally before merging).
- **Don't break gameplay.** Test balance and progression changes with the bots (below), not by feel.
- **Ads must never interrupt gameplay.** Rewarded and opt-in only, on screens where the run is
  already stopped (lobby, results, and the two in-run pauses Brian approved: the revive offer and
  the level-up reroll when out of rerolls, max 2 per run). No interstitials, no banners, no ads
  between runs, nothing while the player is moving.
- **Always give Brian the play link** (https://deadsignal.info, or a `?playtest=N` link) when
  reporting work.
- Players' saves are sacred: any save-format change needs a migration in `normalizeSave`
  (`src/meta/profile.ts`) and a test.

## Commands

```bash
npm run dev          # local dev server
npm test             # vitest (all tests must pass)
npm run build        # tsc --noEmit + vite build
npm run progression -- 140 1   # bot plays the whole campaign (env: NAIVE=1, COACH=1, ECON=free|ads)
npm run ascension    # Ascension climb bot
npm run pacing / sim / weapons / builds   # other balance sims
npm run stats -- --days 30     # live stats report (read-only; needs DATABASE_URL, e.g. in .env.local)
```

Headless browser checks use Playwright (`scripts/*.mjs`). Use the 2D renderer (`?r=2d` or
`settings.graphics='2d'`) for speed; 3D under software GL is very slow. Set test saves with
`addInitScript`, click via DOM `evaluate`, and use `window.__ds.advance(seconds)` to fast-forward
a run on the autopilot.

## Test / dev URLs

- `?playtest=N`: drop into sector N on a separate test save (`&gun=smg|flamer|mg|bazooka|pistol`,
  `&atk=`, `&hp=`). Real save untouched.
- `?fresh`: brand-new player every load. `?profile=name`: separate named save.
- `?ads=demo|test|off`: fake ads / Google test ads / no ads. `?nostats`, `?nosync`.
- `?utm_source=…`: tags a launch channel in stats.
- `?shop=1`: show the web shop before Stripe is live (test card 4242 4242 4242 4242).

## Layout

- `src/sim/`: deterministic fixed-step game sim (`game.ts`, `weapons.ts`, `bosses.ts`,
  `chapters.ts` difficulty curve, `bot.ts` autopilot). No DOM here.
- `src/meta/`: progression and save (`profile.ts` is the save + economy; `gear.ts`, `talents.ts`,
  `ascension.ts`, `pass.ts`, `login.ts`, `missions.ts`, `sync.ts`).
- `src/render3d/` (default) and `src/render/` (classic 2D) renderers.
- `src/ui/`: lobby (`hub.ts`), in-run HUD (`hud.ts`), modals (`screens.ts`), tutorial.
- `src/net/`: Supabase leaderboards, cloud save, Google Drive backup (`drive.appdata` scope only),
  anonymous stats (`stats.ts`).
- `src/ads/ads.ts`: rewarded-ad providers. `LIVE_ADS = false` until Google approves AdSense +
  H5 Games Ads; then flip it in a PR. Until then the website shows every ad button labelled "Free" (FreeAds), so all editions have the same UI. Base gold/scrap are the same with ads on or off
  (`FREE_ECON` = 1): rewarded ads are a pure bonus, never a penalty for skipping them.
- Web shop (Stripe Checkout): `src/meta/shop.ts` (catalog + `applyPurchases`), `src/net/shop.ts`,
  `supabase/functions/shop-checkout` (prices live here; creates the Checkout session) and
  `supabase/functions/stripe-webhook` (records paid checkouts/refunds in `public.purchases`).
  The game picks purchases up with the `shop_claim` RPC. The shop is always shown on the web
  (same UI as the apps); checkout opens only with a **live** Stripe key (`?shop=1` opens it with a
  test key), otherwise it says "opens at launch". Off in portal builds.
  Skip Ads is only sold while ads are on. Sales report: `stats.sales`. Terms/refunds:
  `public/legal.html` (keep prices in sync).
- `src/main.ts`: app loop, run lifecycle, stats wiring, test hooks (`window.__ds`), and the ad
  recorder hook (`filmFrame`).
- `supabase/migrations/`: SQL for the `dead-signal` Supabase project (tables are locked; clients
  only call RPCs). Reporting views live in the `stats` schema (`stats.retention`, `stats.sectors`,
  `stats.funnel`, `stats.ads`, `stats.playtime`, `stats.exits`, `stats.features`, `stats.perf`,
  `stats.sources`, `stats.run_quits`, `stats.first_session`, `stats.traffic`, `stats.sales`,
  `stats.channels` (web vs iPhone/Android app vs portals), `stats.ftue` (first-run funnel)). Views count
  only real people (`stats.humans`: sent a real tap/key, or played 5+ s of a run). Instant start
  auto-starts a run for every page load, so `run_start` alone is NOT a person; crawlers that load the
  page are in `stats.traffic` only. Until the apps are public, app rows are App Review, Google's
  pre-launch robots and TestFlight, not players.
- `src/portal.ts`: web-portal editions. `npm run build:crazygames` builds the same game with
  `__PORTAL__ = 'crazygames'` (CrazyGames SDK for rewarded ads, saves and gameplay events; our
  cloud sync, Drive backup, install offer and Google ads are off) into `dist-crazygames/` and
  `dead-signal-crazygames.zip`. See `marketing/CRAZYGAMES.md`. The site build is unaffected.
- `marketing/`: ad videos and kit. `scripts/admovie.mjs` records scenes; `scripts/admovie.py`
  edits them (see `marketing/README.md`).
- `public/privacy.html`: keep it in sync with anything new the game collects.

## Privacy promises (don't break these)

Stats are anonymous (random player id, no IP, no names), off under Global Privacy Control / DNT,
and switchable in Settings. No third-party trackers or pixels. Never put personal data in URLs.
