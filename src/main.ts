// Fonts are self-hosted (bundled) so the game looks right offline, in app wrappers and in previews.
import { GEAR, RARITIES, RARITY_COLORS, type GearItem } from './meta/gear';
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/chakra-petch/latin-700-italic.css';
import '@fontsource/saira-stencil-one/latin-400.css';
import './style.css';
import './theme.css';
import { Audio, audio } from './audio';
import { Input } from './input';
import { KEY, Profile, RELAY_CAP_H } from './meta/profile';
import { Renderer } from './render/renderer';
import { Renderer3D } from './render3d/renderer3d';
import { botChoose, botMove } from './sim/bot';
import { CHAPTER_COUNT, getChapter } from './sim/chapters';
import { romanRank } from './meta/ascension';
import { GUN_IDS, type WeaponId } from './sim/data';
import { dailyChallenge, defaultMods, modsFor, outbreakMods, outbreakWeek, type AppMode } from './sim/modes';
import { mutate } from './sim/mutations';
import { DT, Game } from './sim/game';
import { Interp } from './render/interp';
import { CloudSync } from './meta/sync';
import { cloudModal, protectModal, statusText } from './ui/cloud';
import type { BaseStats, FxEvent } from './sim/types';
import { h, haptic, setHaptics, toast, fmtNum, moveHint } from './ui/dom';
import { Hub, useSkin } from './ui/hub';
import { LEVELUP_TIP, LEVELUP_TIP_FIRST, Tutorial } from './ui/tutorial';
import { adAudio, adListeners, adSkip, ads, adsOn } from './ads/ads';
import { PRODUCTS, applyPurchases, cardDaysLeft, claimCard, price, priceOverride, type Granted, type ProductId } from './meta/shop';
import { NATIVE, STORE_RELEASE, nativeBackedStorage, restoreNativeSaves, initBilling, initNativeAds, onNativeBack, playBuy, playOwned, playPrices, reminderPermission, requestNativeReview, setNativeReminders } from './native';
import { RATE_KEY, REMIND_KEY, REMINDER_IDS, planReminders, rateGate, readRate, readRemind, remindAskGate, type RemindState } from './engage';
import { rateUrl, shareGame } from './support';
import { seasonOf } from './meta/pass';
import { FOUNDER_PACK, founderStep } from './meta/founder';
import { claimPurchases, shopStatus, startCheckout } from './net/shop';
adAudio.mute = () => audio.muteForAd(true);
adAudio.unmute = () => audio.muteForAd(false);
import { Stats, browserSaysNo } from './net/stats';
import { PORTAL, initPortal, portal } from './portal';
import { framedByOtherSite, showFramedNotice } from './framing';
import { tooSlowFor3d, earlyTooSlowFor3d, EARLY_PROBE_MS } from './perf';
import { backAction } from './backbutton';
import { closeDoc } from './ui/dom';
import { ftueEnd, ftueReached } from './ftue';
import { TEST_BUILD, showTestTag } from './testbuild';
import { Hud, chestModal, levelUpModal, lobbyCtx, pauseModal, reviveModal, showSkillInfo } from './ui/hud';
import { androidBetaModal, installModal, rateCardModal, remindAskModal, resultsModal, settingsModal, starterOfferModal, welcomeBackModal } from './ui/screens';

type Mode = 'hub' | 'run';

// Three r170 requires WebGL 2. Create the real renderer once. A disposable probe can
// succeed even when the browser refuses the second, high-performance context.
function createRenderer(canvas: HTMLCanvasElement, game: Game, graphics: '2d' | '3d' | undefined) {
  const url = new URL(location.href);
  const q = url.searchParams.get('r');
  if (url.searchParams.has('auto2d')) {
    // One-shot fallback, so a later graphics change still works.
    url.searchParams.delete('auto2d');
    try { history.replaceState(history.state, '', url.href); } catch { /* restricted WebView */ }
    return new Renderer(canvas, game);
  }
  if (q !== '2d' && (q === '3d' || graphics !== '2d') && typeof WebGL2RenderingContext !== 'undefined') {
    try {
      return new Renderer3D(canvas, game);
    } catch (error) {
      document.getElementById('game3d')?.remove();
      canvas.classList.remove('overlay3d');
      console.warn('3D unavailable. Starting in 2D.', error);
    }
  }
  return new Renderer(canvas, game);
}

function gameStorage() {
  try {
    return portal.storage() ?? (typeof localStorage !== 'undefined' ? nativeBackedStorage(localStorage) : null);
  } catch {
    // A WebView can throw SecurityError even on reading the localStorage property.
    return null;
  }
}

/** Cloud save is for the real save only (not ?fresh, ?playtest or ?profile=name test saves). */
/** The stats server knows three modes; Outbreak runs report as 'daily' tagged outbreak:1. */
const statMode = (m: AppMode): 'campaign' | 'daily' | 'endless' => (m === 'outbreak' ? 'daily' : m);

function syncAllowed() {
  const q = new URLSearchParams(location.search);
  // portal editions save through the portal's own account sync instead
  return !TEST_BUILD && !PORTAL && playtestSector() === null && !q.has('fresh') && !q.get('profile') && !q.has('nosync');
}

/** ?playtest=N (1-based sector), or null. */
function playtestSector(): number | null {
  const v = new URLSearchParams(location.search).get('playtest');
  if (v === null) return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(CHAPTER_COUNT - 1, n - 1)) : 0;
}

/**
 * ?fresh plays as a brand-new player every load (great for trying the first-time experience)
 * without touching your real save; ?profile=name keeps a separate named save.
 */
function makeProfile() {
  const q = new URLSearchParams(location.search);
  const store = gameStorage();
  if (!store) setTimeout(() => toast('Storage blocked. Progress is temporary in this browser.', '#ffd34d'), 1200);
  const pt = playtestSector();
  if (pt !== null) {
    // ?playtest=8 drops straight into Sector 8 on a separate test save (your real save is untouched):
    // everything up to that sector unlocked, every primary gun, and gear power to match.
    // Optional: &gun=smg|flamer|mg|bazooka|pistol, &atk=, &hp=
    const p = new Profile(store, KEY + ':playtest');
    p.data.unlocked = Math.max(p.data.unlocked, pt, 8);
    p.data.seenIntro = true;
    for (let i = 0; i < pt; i++) p.data.stars[i] = (p.data.stars[i] ?? 0) | 7;
    const gun = q.get('gun') as WeaponId | null;
    if (gun && GUN_IDS.includes(gun)) p.data.gun = gun;
    const num = (k: string, d: number) => {
      const v = Number(q.get(k));
      return Number.isFinite(v) && v > 0 ? v : d;
    };
    p.boost = { atk: num('atk', 70 + pt * 11), hp: num('hp', 560 + pt * 100) };
    p.save();
    return p;
  }
  if (q.has('fresh')) {
    try {
      store?.removeItem(KEY + ':fresh');
    } catch {
      /* ignore */
    }
    return new Profile(store, KEY + ':fresh');
  }
  const name = q.get('profile');
  if (name && /^[\w-]{1,24}$/.test(name)) return new Profile(store, `${KEY}:${name}`);
  // the preview site shares the real site's origin: its own save, never the real one
  if (TEST_BUILD) return new Profile(store, KEY + ':test');
  return new Profile(store);
}

/** Where a player came from, for launch-channel comparisons: ?utm_source=… or ?src=… (short, lowercase). */
function utmSource(): string {
  if (PORTAL) return PORTAL;
  if (NATIVE) return NATIVE === 'ios' ? 'appstore' : 'play';
  const q = new URLSearchParams(location.search);
  return (q.get('utm_source') ?? q.get('src') ?? '').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 32);
}

/** Chrome's deferred "Add to Home screen" offer. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}
const INSTALL_KEYS = 2;
/** Running from the home screen (installed) rather than in a browser tab. */
function isStandalone(): boolean {
  try {
    return !!(navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
  } catch {
    return false;
  }
}

class App {
  canvas = document.getElementById('game') as HTMLCanvasElement;
  ui = document.getElementById('ui')!;
  profile = makeProfile();
  sync = new CloudSync(this.profile, syncAllowed());
  /** Anonymous gameplay stats (same rule as cloud save: never from test saves). */
  stats = new Stats(() => this.profile.playerId(), (syncAllowed() || (!!PORTAL && playtestSector() === null && !new URLSearchParams(location.search).has('fresh'))) && !new URLSearchParams(location.search).has('nostats'));
  input = new Input(this.canvas);
  mode: Mode = 'hub';
  /** Web checkout is open (live Stripe key, or the ?shop=1 preview). */
  shopLive = false;
  game: Game;
  renderer: Renderer | Renderer3D;
  hud: Hud;
  hub: Hub;
  sector = 0;
  paused = false;
  modal: HTMLElement | null = null;
  modalFor = '';
  private acc = 0;
  private interp = new Interp();
  private last = performance.now();
  /** Early slow-device probe (see earlyTooSlowFor3d): measured from 1.5 s after boot. */
  private readonly bootAt = performance.now();
  private probe = { frames: 0, ms: 0, done: false };
  private endT = -1;
  private hitStop = 0;

  /** Real frame time spent in live runs, for the run_end frame-rate figure. */
  private runFrames = 0;
  private runMs = 0;
  /** This device was too slow for 3D: switch to 2D when the player returns to the lobby. */
  private gfxSwitched = false;
  /** Active time since the last 'leave' event (the tab being visible counts, background doesn't). */
  private activeFrom = performance.now();
  private retreated = false;
  /** First-run funnel milestones already reported (null outside a player's very first run). */
  private ftue: Set<string> | null = null;

  statsOn() {
    const s = this.profile.data.settings.stats;
    return s ?? !browserSaysNo();
  }

  constructor() {
    this.profile.adEcon = adsOn();
    this.stats.setOptOut(!this.statsOn());
    useSkin(this.profile.data.character);
    this.input.mode = this.profile.data.settings.controls ?? 'drag';
    this.profile.flushScores();
    const s = this.profile.data.settings;
    audio.setSfx(s.sfx);
    audio.setMusic(s.music);
    setHaptics(s.haptics);

    this.game = this.demoGame(this.profile.data.unlocked);
    this.renderer = createRenderer(this.canvas, this.game, s.graphics);
    this.hud = new Hud(() => this.pause(), () => this.toggleSpeed());
    // tapping a gun or skill in the in-run HUD pauses and opens its stats over the pause screen
    this.hud.onSkillTap = (kind, id) => {
      this.pause();
      if (this.paused) showSkillInfo(this.game, kind, id);
    };
    this.hub = new Hub(
      this.profile,
      (sec, mode) => this.startRun(sec, mode),
      () => this.openSettings(),
    );
    this.hub.onFeature = (name) => this.stats.feature(name);
    this.hub.onAscended = (rank, cores) => this.stats.track('unlock', { s: 0, d: { ascend: rank, cores } });
    this.ui.append(this.hub.el);

    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.renderer.resize(), 250));
    window.visualViewport?.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'run') {
        this.stashRun();
        this.pause();
      }
    });
    // Browsers require a gesture before audio can start.
    const unlock = () => {
      audio.unlock();
      audio.startMusic();
    };
    window.addEventListener('pointerdown', unlock, { once: false, passive: true });
    window.addEventListener('keydown', unlock);
    // the first real tap or key press marks this visitor as a person (crawlers load the page too)
    const human = (e: Event) => e.isTrusted && this.stats.feature('input');
    window.addEventListener('pointerdown', human, { passive: true });
    window.addEventListener('keydown', human);
    // Android/desktop Chrome offers "install" through this event; keep it for after a first win
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installEvt = e as InstallPromptEvent;
    });
    window.addEventListener('appinstalled', () => {
      this.installEvt = null;
      this.stats.feature('installed');
      this.rewardInstall();
    });
    if (!PORTAL && isStandalone()) setTimeout(() => this.rewardInstall(), 1500);
    try {
      if (sessionStorage.getItem('ds.auto2d')) {
        sessionStorage.removeItem('ds.auto2d');
        setTimeout(() => toast('Switched to classic 2D graphics for smoother play. Change it any time in Settings.', '#5ef2ff'), 900);
      }
    } catch {
      /* private mode */
    }
    setTimeout(() => this.mode === 'hub' && this.checkFounder(), 2000);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.mode === 'run') this.paused ? this.resume() : this.pause();
    });
    void onNativeBack(() => this.onBack());

    const pt = playtestSector();
    const recovered = pt === null && this.recoverRun();
    // A brand-new player goes straight into the training run: no story screen to read, no lobby to
    // figure out. The run waits for their first move, and the in-run tips teach the rest. Anyone
    // who has never finished a run gets the same treatment on their next visit.
    const firstTime = pt === null && this.profile.data.stats.runs === 0 && this.profile.data.unlocked === 0 && this.profile.rank() === 0;
    if (firstTime) {
      this.profile.data.seenIntro = true;
      this.profile.save();
      setTimeout(() => {
        if (this.mode !== 'hub' || this.modalFor) return; // e.g. a cloud save arrived first
        this.startRun(0, 'campaign');
        // the "drag to move" tip owns the screen until they move; the story line follows it
        this.renderer.fx.banners.length = 0;
        this.storyPending = true;
        this.stats.feature('instant-start');
      }, 250);
    } else {
      this.profile.data.seenIntro = true;
      if (!recovered) setTimeout(() => this.mode === 'hub' && this.hub.maybeCalendar(), 700);
      this.queueWelcomeBack();
    }
    if (pt !== null) setTimeout(() => this.startRun(pt, 'campaign'), 400);
    portal.loaded();
    // the page's loading splash goes once the game can draw
    const boot = document.getElementById('boot');
    if (boot) {
      requestAnimationFrame(() =>
        setTimeout(() => {
          boot.style.opacity = '0';
          setTimeout(() => boot.remove(), 400);
        }, firstTime ? 320 : 60),
      );
    }
    this.trackSession();
    this.initShop();
    // cloud save: take a further-along save from another device (only between runs), else back up
    this.sync.onAdopted = () => this.reloadSynced();
    // ask the browser not to evict our storage under pressure (Chrome/Android honor this)
    try {
      void navigator.storage?.persist?.();
    } catch {
      /* ignore */
    }
    if (this.profile.loadedFrom === 'backup') setTimeout(() => toast('Your save was damaged, so it was restored from a backup', '#ffd34d'), 800);
    void this.sync.startup(() => this.mode === 'hub');
    // website on a phone turned sideways: a full-screen "turn your phone" card covers the game,
    // so pause the run under it (the store apps lock portrait and never match this)
    const rot = h('div.rotate-ask', h('div.phone'), 'Turn your phone upright', h('small', 'Final Transmission plays in portrait'));
    document.body.append(rot);
    const sideways = matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
    const onTurn = () => {
      if (sideways.matches) this.pause();
    };
    sideways.addEventListener?.('change', onTurn);
    onTurn();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.syncReminders(true);
        this.trackLeave();
        void this.sync.pushNow();
        void this.stats.flush(true);
      } else {
        this.activeFrom = performance.now();
        this.syncReminders(false);
        // back on this tab/app: another device may have played on meanwhile
        void this.sync.startup(() => this.mode === 'hub');
      }
    });
    try {
      if (sessionStorage.getItem('ds.synced')) {
        sessionStorage.removeItem('ds.synced');
        setTimeout(() => toast('Progress loaded from the cloud', '#43ffa4'), 600);
      }
    } catch {
      /* ignore */
    }
    requestAnimationFrame(this.frame);
  }

  /** Attract mode behind the hub: an autopiloted courier fighting in the selected sector. */
  private demoGame(sector: number) {
    const base: BaseStats = {
      atk: 60, hp: 99999, def: 0.5, crit: 0.1, critMul: 1.5, moveSpeed: 92, pickup: 60, healMul: 1, goldMul: 1,
      rerolls: 0, revives: 0, startWeapon: 'pistol', startLevels: 0, regen: 0.05,
    };
    const g = new Game({ ...getChapter(sector), hpMul: 1, dmgMul: 1 }, base, Math.floor(Math.random() * 1e9));
    // fast-forward a bit so the screen is busy
    g.time = 30;
    g.allowDistress = false;
    return g;
  }

  runMode: AppMode = 'campaign';
  tutorial = new Tutorial();
  tutorialOn = false;
  private stashAt = 0;

  /** Keep a copy of the run so far, so closing the tab mid-run doesn't lose what was earned. */
  private stashRun() {
    this.stashAt = performance.now();
    const g = this.game;
    if (this.mode !== 'run' || g.state === 'won' || g.state === 'dead' || this.modalFor === 'results') return;
    this.profile.stashRun({ sector: this.sector, mode: this.runMode, r: { ...g.result(), won: false, killedBy: undefined, killedByBoss: undefined }, at: Date.now() });
  }

  /** Last session ended mid-run: pay out what that run had earned and show its results. */
  /**
   * Web shop. Hidden in portal builds (portals sell through their own stores) and until a live
   * Stripe key is set on the server; `?shop=1` shows it early (with a test key) for checking.
   * Returning from Stripe lands on `?shop=done`, which is removed from the address bar at once.
   */
  private initShop() {
    if (PORTAL) return;
    adSkip.on = () => this.profile.adFree();
    if (NATIVE) return this.initPlayShop();
    let q: string | null = null;
    try {
      q = new URLSearchParams(location.search).get('shop');
      if (q === '1') sessionStorage.setItem('ds.shop', '1');
      if (q === 'done' || q === 'cancel') {
        const u = new URL(location.href);
        u.searchParams.delete('shop');
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      }
    } catch {
      /* no storage: fine */
    }
    let preview = q === '1';
    try {
      preview ||= sessionStorage.getItem('ds.shop') === '1';
    } catch {
      /* private mode */
    }
    this.hub.onBuy = (id) => this.buy(id);
    // The website shows the same shop as the apps. Checkout only opens with a live Stripe key
    // (a test key would hand out items for Stripe's test card), or on the ?shop=1 preview.
    this.hub.shopOn = true;
    this.shopLive = preview;
    this.hub.refresh(); // the lobby has already drawn once without the shop
    void shopStatus().then((st) => {
      if (!st?.ready) return;
      this.shopLive = st.live || preview;
      // anyone who has bought before (or just did) gets their things checked on every visit
      if (q === 'done') void this.deliver(10);
      else if (this.profile.data.shop || this.hub.shopOn) void this.deliver(1);
    });
    if (q === 'done') toast('Payment received · delivering…', '#43e08a');
    if (q === 'cancel') setTimeout(() => toast('Checkout cancelled · nothing was charged', '#8d97ab'), 400);
  }

  /** Google Play app: AdMob, Play Billing, and a restore of owned items on every launch. */
  private initPlayShop() {
    void initNativeAds();
    this.hub.onBuy = async (id) => {
      const r = await playBuy(id, this.profile.playerId(), seasonOf().n);
      if (r === 'cancelled') return;
      if (r === 'error') return toast('The purchase didn’t go through. You weren’t charged', '#8d97ab');
      this.stats.feature(`checkout:${id}`);
      this.thank(applyPurchases(this.profile, [r]));
    };
    this.hub.onRestore = async () => {
      toast('Checking your purchases…', '#8d97ab');
      const owned = await playOwned();
      const got = applyPurchases(this.profile, owned);
      this.stats.feature('restore');
      if (got.length) this.thank(got);
      else toast(owned.length ? 'Your purchases are already in your account' : 'No purchases to restore on this account', '#8d97ab');
      this.hub.refresh();
    };
    void initBilling().then(async (ok) => {
      if (!ok) return;
      Object.assign(priceOverride, playPrices);
      this.hub.shopOn = true;
      this.hub.refresh();
      const owned = await playOwned();
      if (owned.length) this.thank(applyPurchases(this.profile, owned));
    });
  }

  private async buy(id: ProductId) {
    if (!this.shopLive) {
      toast('Web checkout opens at launch. Everything you earn now carries over!', '#8d97ab');
      return;
    }
    toast('Opening secure checkout…', '#8d97ab');
    const r = await startCheckout(id, this.profile.playerId());
    if ('url' in r) {
      this.stats.feature(`checkout:${id}`);
      this.profile.save();
      location.href = r.url;
      return;
    }
    if (r.error === 'owned') {
      toast('You already own this · restoring it', '#43e08a');
      void this.deliver(1);
    } else toast(r.error === 'offline' ? 'You’re offline · connect to buy' : r.error === 'not_ready' ? 'Shop preview: checkout opens once Stripe is connected' : 'The shop is unavailable right now. Try again in a bit', '#8d97ab');
  }

  /** Pick up purchases (the webhook can lag a few seconds behind Stripe's redirect, so retry). */
  private async deliver(tries: number) {
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise((r) => setTimeout(r, 2000));
      const rows = await claimPurchases(this.profile.buyerIds());
      if (!rows) continue;
      const got = applyPurchases(this.profile, rows);
      if (got.length) return this.thank(got);
      if (tries === 1) return;
    }
    if (tries > 1) toast('Still processing · your purchase will appear shortly. Contact deadsignalsupportchannel@gmail.com if it doesn’t', '#ffd34d');
  }

  private thank(got: Granted[]) {
    for (const g of got) {
      this.stats.feature(`bought:${g.product}`);
      audio.pickup('chest');
      toast(`${PRODUCTS[g.product].name} ${g.product === 'supply' || g.product === 'card' ? 'delivered' : 'unlocked'} · thank you!`, '#43e08a');
      if (g.item && this.mode === 'hub') this.hub.revealItem(g.item);
    }
    if (got.length) this.hub.refresh();
  }

  private recoverRun(): boolean {
    const st = this.profile.takeStashedRun();
    if (!st) return false;
    const rw = st.mode === 'outbreak' ? this.profile.applyOutbreak(st.r) : st.mode === 'daily' ? this.profile.applyDaily(st.r) : st.mode === 'endless' ? this.profile.applyEndless(st.sector, st.r) : this.profile.applyRun(st.sector, st.r);
    this.stats.track('run_end', { s: st.sector, m: statMode(st.mode), d: { won: false, ...(st.mode === 'outbreak' ? { outbreak: 1 } : {}), time: Math.round(st.r.time), level: st.r.level, kills: st.r.kills, score: st.r.score ?? 0, interrupted: true } });
    const where = st.mode === 'campaign' ? `Sector ${st.sector + 1} · ${getChapter(st.sector).name}` : st.mode === 'daily' ? 'Daily Challenge' : st.mode === 'outbreak' ? 'Outbreak' : 'Endless';
    setTimeout(() => {
      if (this.mode !== 'hub' || this.modalFor) return;
      this.showModal(
        resultsModal(st.r, rw, `${where} · run interrupted, rewards saved`, () => this.closeModal(), this.profile.coach()?.label ?? null, () => this.closeModal(), undefined, (id) => showSkillInfo(lobbyCtx(this.profile.baseStats().atk), 'weapon', id, undefined, true)),
        'results',
      );
    }, 500);
    return true;
  }

  /** First-ever run: show the one-line story once the player starts moving. */
  private storyPending = false;

  startRun(sector: number, mode: AppMode = 'campaign') {
    audio.unlock();
    this.sector = sector;
    this.runMode = mode;
    this.mode = 'run';
    this.endT = -1;
    this.hitStop = 0;
    this.tutorialOn = false;
    this.tutorial.reset();
    this.hud.el.classList.toggle('pad', this.input.mode !== 'drag');
    this.hud.setHintText(moveHint(this.input.mode));
    let title = getChapter(sector).name.toUpperCase();
    let sub = `Sector ${sector + 1} · survive 5:00`;
    if (mode === 'daily') {
      const ch = dailyChallenge();
      const chapter = { ...getChapter(ch.sector), name: 'Daily Challenge', midBoss: ch.midBoss, finalBoss: ch.finalBoss };
      this.game = new Game(chapter, this.profile.standardKit(), ch.seed, modsFor(ch));
      this.hud.startRun(0, 'daily', this.profile.dailyState().best);
      title = 'DAILY CHALLENGE';
      sub = ch.mods.map((m) => m.name).join(' + ');
    } else if (mode === 'outbreak') {
      const ob = outbreakWeek();
      const chapter = { ...getChapter(ob.sector), name: 'Outbreak', midBoss: ob.midBoss, finalBoss: ob.finalBoss };
      this.game = new Game(chapter, this.profile.standardKit(), ob.seed, outbreakMods(ob));
      this.hud.startRun(0, 'campaign');
      title = `OUTBREAK · ${ob.name.toUpperCase()}`;
      sub = ob.mods.map((m) => m.name).join(' + ');
    } else if (mode === 'endless') {
      this.game = new Game(getChapter(sector), this.profile.baseStats(), Math.floor(Math.random() * 1e9), defaultMods('endless'));
      this.hud.startRun(this.profile.data.endless.best, 'endless');
      title = 'ENDLESS';
      sub = 'How long can you last?';
    } else {
      const base = this.profile.baseStats();
      // Sector 1 is the training ground: one free revive so first-timers can bank a win.
      if (sector === 0) base.revives += 1;
      // ...and until it's cleared once, a guided tutorial run
      this.tutorialOn = sector === 0 && !((this.profile.data.stars[0] ?? 0) & 4) && this.profile.rank() === 0;
      this.game = new Game(getChapter(sector, this.profile.rank()), base, Math.floor(Math.random() * 1e9), { ...defaultMods(), tutorial: this.tutorialOn });
      sub = `Sector ${sector + 1} · survive ${this.game.runLength >= 120 ? Math.round(this.game.runLength / 60) + ':00' : this.game.runLength + 's'}`;
      if (this.tutorialOn) sub = 'Training run · 2 minutes · follow the tips';
      if (this.profile.rank()) sub += ` · Ascension ${romanRank(this.profile.rank())}`;
      this.hud.startRun(this.profile.data.best[sector] ?? 0, 'campaign', 0, this.game.runLength);
    }
    this.profile.stashRun(null);
    this.stashAt = performance.now();
    this.profile.adEcon = adsOn();
    this.speedOk = !adsOn() || this.profile.speedActive();
    this.hud.setSpeed(this.speed, !this.tutorialOn, this.speedOk);
    // Preview-only encounter for checking the two tells without waiting for a full wave.
    if (TEST_BUILD && playtestSector() !== null && new URLSearchParams(location.search).has('mutants')) {
      const g = this.game;
      mutate(g.spawnEnemyAt('shambler', -106, -108, false), 'signal');
      mutate(g.spawnEnemyAt('brute', 108, 152, false), 'bone');
      g.spawnEnemyAt('runner', -120, -155, false);
      g.spawnEnemyAt('shambler', -70, -148, false);
    }
    this.game.adRevive = adsOn();
    this.game.damageNumbers = this.profile.data.settings.damageNumbers;
    this.game.autoBonus = !!this.profile.data.settings.autoBonus;
    this.runFrames = this.runMs = 0;
    this.retreated = false;
    this.stats.track('run_start', { s: sector, m: statMode(mode), d: { ...(mode === 'outbreak' ? { outbreak: 1 } : {}), gun: this.game.weapons[0]?.id, power: this.profile.power(), char: this.profile.data.character } });
    const runsBefore = this.profile.data.stats.runs;
    this.ftue = mode === 'campaign' && runsBefore === 0 ? new Set() : null;
    if (this.ftue) this.stats.feature('ftue:start');
    else if (runsBefore === 1) this.stats.feature('ftue:run2');
    this.renderer.setGame(this.game);
    this.renderer.fx.reset();
    this.renderer.fx.banners.push({ text: title, sub, color: mode === 'daily' ? '#ffd34d' : '#5ef2ff', t: 2.6 });
    this.hub.el.remove();
    this.hub.closeModal();
    this.ui.append(this.hud.el);
    this.input.enabled = true;
    this.input.moved = false;
    this.input.presses = 0;
    audio.bossMode = false;
    audio.intensity = 0;
    audio.danger = 0;
  }

  /** Say which drops replaced weaker gear on their own, so a stronger courier is no mystery. */
  private announceAutoEquip() {
    const p = this.profile;
    const items = p.autoEquipped.splice(0).map((u) => p.item(u)).filter((it): it is GearItem => !!it && p.isEquipped(it.uid));
    if (!items.length) return;
    const best = items[items.length - 1];
    const more = items.length > 1 ? ` and ${items.length - 1} more` : '';
    setTimeout(() => toast(`Auto-equipped ${RARITIES[best.rarity]} ${GEAR[best.def].name}${more}`, RARITY_COLORS[best.rarity]), 600);
  }

  /** Pre-launch players become Founders; at launch their Founder's Pack is paid out once. */
  private checkFounder() {
    const d = this.profile.data;
    const step = founderStep(d);
    if (!step) return;
    if (step === 'reward') {
      d.founder = { ...d.founder!, claimed: true };
      this.profile.grant({ keys: FOUNDER_PACK.keys, gold: FOUNDER_PACK.gold, scrap: FOUNDER_PACK.scrap });
      this.stats.feature('founder-pack');
    }
    this.profile.save();
    this.hub.refresh();
    // App Store / Play release builds are the launch for those players: no "before launch" wording there.
    if (step === 'marked' && STORE_RELEASE) return;
    const msg =
      step === 'reward'
        ? `🏅 Founder's Pack! +${FOUNDER_PACK.keys} crate keys, +${fmtNum(FOUNDER_PACK.gold)} gold, +${FOUNDER_PACK.scrap} scrap. Thanks for testing!`
        : "🏅 You're a Founder! Your progress carries into the full release, plus a Founder's Pack at launch.";
    setTimeout(() => toast(msg, '#ffcf4a'), 1100);
  }

  /**
   * Slow phone on its first look at the game: switch to the 2D art right away instead of after a
   * 15 s run, but only while nothing is lost by reloading (in the lobby, or a run still waiting
   * for its first move). Otherwise the after-run check (tooSlowFor3d) still applies.
   */
  private earlyProbe(now: number) {
    const pr = this.probe;
    if (pr.done) return;
    const st = this.profile.data.settings;
    if (!(this.renderer instanceof Renderer3D) || st.graphics !== undefined || this.filming || document.hidden) {
      if (!(this.renderer instanceof Renderer3D) || st.graphics !== undefined) pr.done = true;
      return;
    }
    const step = now - this.last;
    if (now - this.bootAt < 1500 || step >= 250 || this.paused) return;
    pr.frames++;
    pr.ms += step;
    if (pr.ms < EARLY_PROBE_MS) return;
    pr.done = true;
    if (!earlyTooSlowFor3d(true, st.graphics, pr.frames, pr.ms)) return;
    // Never reload into the same slow renderer when preferences cannot be saved.
    if (!gameStorage() || new URLSearchParams(location.search).get('r') === '3d') return;
    const safe = this.mode === 'hub' ? !this.modalFor : this.mode === 'run' && this.game.waitingForMove;
    if (!safe) return; // the after-run check catches it
    st.graphics = '2d';
    this.profile.save();
    this.stats.feature('auto-2d-early');
    void this.stats.flush();
    try {
      sessionStorage.setItem('ds.auto2d', '1');
    } catch {
      /* the reload still happens; only the explainer toast is lost */
    }
    const next = new URL(location.href);
    next.searchParams.set('auto2d', '1');
    setTimeout(() => location.replace(next.href), 150);
  }

  private backToHub(goNext = false) {
    if (this.gfxSwitched) {
      try {
        sessionStorage.setItem('ds.auto2d', '1');
      } catch {
        /* the reload still happens; only the explainer toast is lost */
      }
      location.reload();
      return;
    }
    // the cloud was ahead when we launched mid-run: take it now that the run is over
    if (this.sync.behind) void this.sync.startup(() => this.mode === 'hub');
    if (this.sync.needsReminder()) this.queueProtect();
    this.closeModal();
    this.hud.el.remove();
    this.mode = 'hub';
    this.paused = false;
    if (this.runMode === 'campaign') this.hub.sector = goNext ? this.profile.data.unlocked : Math.min(this.profile.data.unlocked, Math.max(this.sector, this.hub.sector));
    this.hub.tab = 'deploy';
    this.hub.refresh();
    this.ui.append(this.hub.el);
    this.announceAutoEquip();
    this.checkFounder();
    this.game = this.demoGame(this.hub.sector);
    this.renderer.setGame(this.game);
    audio.bossMode = false;
    audio.intensity = 0.2;
    audio.danger = 0;
    setTimeout(() => this.mode === 'hub' && this.hub.maybeCalendar(), 500);
    // one ask per return to the lobby, at most: offers first, then the rating ask (wins only), then reminders
    const won = this.lastWon;
    this.lastWon = false;
    if (this.queueAndroidBeta() || (goNext && this.queueStarterOffer()) || this.queueInstall()) return;
    if (!this.queueRating(won)) this.queueRemindAsk();
  }

  /** Android Back: returns false when the app should close. */
  private onBack(): boolean {
    const act = backAction({ mode: this.mode === 'run' ? 'run' : 'hub', modalFor: this.modalFor, modalOpen: !!this.ui.querySelector('.modal'), docOpen: !!document.querySelector('.modal.doc'), hubTab: this.hub.tab });
    switch (act) {
      case 'closeDoc':
        closeDoc();
        return true;
      case 'pause':
        this.pause();
        return true;
      case 'resume':
        this.resume();
        return true;
      case 'closeModal': {
        const top = [...this.ui.querySelectorAll<HTMLElement>('.modal')].pop();
        top?.click(); // sheets close on a backdrop tap
        return true;
      }
      case 'tabHome':
        this.hub.tab = 'deploy';
        this.hub.refresh();
        return true;
      case 'exit':
        return false;
      default:
        return true;
    }
  }

  pause() {
    if (this.mode !== 'run' || this.paused || this.game.state !== 'play') return;
    // first-run funnel: was the training run paused (app sent to the background, a system prompt)
    // before it ever started?
    if (this.ftue && this.game.waitingForMove) this.stats.feature('ftue:paused-early');
    this.paused = true;
    this.input.release();
    const s = this.profile.data.settings;
    this.showModal(
      pauseModal(
        this.game,
        s,
        () => this.resume(),
        (k) => {
          s[k] = !s[k];
          this.profile.save();
          audio.setSfx(s.sfx);
          audio.setMusic(s.music);
        },
        () => {
          this.closeModal();
          this.paused = false;
          this.retreated = true;
          this.finishRun();
        },
        s.controls ?? 'drag',
        (m) => this.setControls(m),
      ),
      'pause',
    );
  }

  resume() {
    this.paused = false;
    this.closeModal();
    this.last = performance.now();
  }

  private setControls(m: 'drag' | 'left' | 'right') {
    this.profile.data.settings.controls = m;
    this.profile.save();
    this.input.mode = m;
    this.input.release();
  }

  private openSettings() {
    this.stats.feature('settings');
    const s = this.profile.data.settings;
    this.showModal(
      settingsModal(
        s,
        (k) => {
          s[k] = !s[k];
          this.profile.save();
          audio.setSfx(s.sfx);
          audio.setMusic(s.music);
          setHaptics(s.haptics);
        },
        () => {
          this.profile.reset(); // remembers the old code: Settings → Cloud save → Undo a reset
          this.sync.fresh(); // new code: old cloud backups stay safe and can't sync this back
          location.reload();
        },
        () => this.closeModal(),
        (m) => this.setControls(m),
        {
          on3d: this.renderer instanceof Renderer3D,
          toggle: () => {
            s.graphics = this.renderer instanceof Renderer3D ? '2d' : '3d';
            this.profile.save();
            location.reload();
          },
        },
        this.sync.enabled ? { status: statusText(this.sync), open: () => this.openCloud() } : undefined,
        this.stats.allowedHere
          ? {
              on: this.statsOn(),
              toggle: () => {
                s.stats = !this.statsOn();
                this.profile.save();
                this.stats.setOptOut(!s.stats);
              },
            }
          : undefined,
        PORTAL ? undefined : { on: !!NATIVE && this.remind().on, native: !!NATIVE, toggle: () => this.setReminders(!this.remind().on) },
      ),
      'settings',
    );
  }

  private trackSession() {
    const d = this.profile.data;
    let ref = '';
    try {
      ref = document.referrer ? new URL(document.referrer).hostname : '';
    } catch {
      /* ignore */
    }
    const ua = navigator.userAgent;
    this.stats.track('session', {
      d: {
        unlocked: d.unlocked,
        level: d.accountLevel,
        runs: d.stats.runs,
        isNew: d.stats.runs === 0,
        r: this.renderer instanceof Renderer3D ? '3d' : '2d',
        touch: typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches,
        w: window.innerWidth,
        h: window.innerHeight,
        inApp: /FBAN|FBAV|FB_IAB|Messenger|Instagram/i.test(ua) ? 'facebook' : /; wv\)|WebView/i.test(ua) ? 'webview' : '',
        os: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(ua) ? 'android' : 'other',
        pwa: isStandalone(),
        ref,
        src: utmSource(),
        days: this.profile.daysPlayed(),
      },
    });
    adListeners.push((_p, ok) => {
      if (!ok) return;
      if (this.profile.noteAdWatched()) setTimeout(() => toast('3 of 3 ads watched today · +1 crate key', '#5ef2ff'), 900);
    });
    adListeners.push((placement, ok, secs, prov) => this.stats.track('ad', { d: { placement, stage: 'result', ok, ...(secs >= 1 ? { secs: Math.min(secs, 300) } : {}), prov } }));
    window.addEventListener('error', (e) => this.stats.error(e.message, `${(e.filename || '').split('/').pop()}:${e.lineno}`));
    window.addEventListener('unhandledrejection', (e) => this.stats.error(String((e as PromiseRejectionEvent).reason?.message ?? (e as PromiseRejectionEvent).reason), 'promise'));
  }

  /** Show "Protect your progress" once nothing else is open (it waits behind the calendar etc.). */
  private installEvt: InstallPromptEvent | null = null;

  /** One-time thank-you for adding the game to the home screen. */
  private rewardInstall() {
    const d = this.profile.data;
    if (d.install?.rewarded) return;
    d.install = { ...(d.install ?? { asked: 0, n: 0 }), rewarded: true };
    this.profile.grant({ keys: INSTALL_KEYS });
    this.profile.save();
    toast(`Installed! +${INSTALL_KEYS} crate keys`, '#43ffa4');
  }

  /**
   * Android players on the website: after a win, invite them into the Google Play beta (at most
   * twice, a week apart). Every opted-in tester counts toward the 12 Google needs before a public
   * launch, and the app keeps players better than a browser tab. Kept outside the save on purpose.
   */
  private queueAndroidBeta(tries = 0): boolean {
    if (PORTAL || NATIVE || !/Android/i.test(navigator.userAgent) || this.profile.data.stats.wins < 1) return false;
    let ask = { asked: 0, n: 0 };
    try {
      ask = { ...ask, ...JSON.parse(localStorage.getItem('ds.androidBeta') || '{}') };
    } catch {
      /* private mode or bad JSON: treat as never asked */
    }
    if (ask.n >= 2 || Date.now() - ask.asked < 7 * 864e5) return false;
    setTimeout(() => {
      if (this.mode !== 'hub') return;
      if (this.modal || this.hub.busy) return tries < 30 && this.queueAndroidBeta(tries + 1);
      try {
        localStorage.setItem('ds.androidBeta', JSON.stringify({ asked: Date.now(), n: ask.n + 1 }));
      } catch {
        /* private mode */
      }
      this.stats.feature('android-beta-offer');
      this.showModal(
        androidBetaModal(
          () => {
            this.stats.feature('android-beta-open');
            window.open('./android.html', '_blank', 'noopener');
            this.closeModal();
          },
          () => this.closeModal(),
        ),
        'android-beta',
      );
    }, tries ? 1000 : 1600);
    return true;
  }

  /**
   * After a sector clear, offer the one-time Starter Pack to players who are into the game (3+
   * sectors cleared): at most 3 times, 3 days apart, only where the shop can actually sell it,
   * and never during a run. Remembered in localStorage, not the save.
   */
  private queueStarterOffer(tries = 0): boolean {
    const d = this.profile.data;
    if (!this.hub.shopOn || d.shop?.starter || d.unlocked < 3) return false;
    if (NATIVE ? !priceOverride.starter : !this.shopLive) return false; // no price from the store yet / web checkout not open
    let ask = { asked: 0, n: 0 };
    try {
      ask = { ...ask, ...JSON.parse(localStorage.getItem('ds.starterOffer') || '{}') };
    } catch {
      /* private mode or bad JSON: treat as never asked */
    }
    if (ask.n >= 3 || Date.now() - ask.asked < 3 * 864e5) return false;
    setTimeout(() => {
      if (this.mode !== 'hub') return;
      if (this.modal || this.hub.busy) return tries < 30 && this.queueStarterOffer(tries + 1);
      if (this.profile.data.shop?.starter) return;
      try {
        localStorage.setItem('ds.starterOffer', JSON.stringify({ asked: Date.now(), n: ask.n + 1 }));
      } catch {
        /* private mode */
      }
      this.stats.feature('starter-offer');
      this.showModal(
        starterOfferModal(
          PRODUCTS.starter.lines,
          price(PRODUCTS.starter),
          () => {
            this.stats.feature('starter-offer-buy');
            this.closeModal();
            void this.hub.buy('starter');
          },
          () => this.closeModal(),
        ),
        'starter-offer',
      );
    }, tries ? 1000 : 1600);
    return true;
  }

  /**
   * After a win, offer to put the game on the home screen (only where the browser can do it in
   * one tap, and never more than twice, a week apart). Players who install come back far more.
   */
  private queueInstall(tries = 0): boolean {
    const d = this.profile.data;
    const ask = d.install ?? { asked: 0, n: 0 };
    if (PORTAL || !this.installEvt || isStandalone() || ask.n >= 2 || Date.now() - ask.asked < 7 * 864e5 || d.stats.wins < 2) return false;
    setTimeout(() => {
      if (this.mode !== 'hub' || !this.installEvt) return;
      if (this.modal || this.hub.busy) return tries < 30 && this.queueInstall(tries + 1);
      d.install = { ...ask, asked: Date.now(), n: ask.n + 1 };
      this.profile.save();
      this.stats.feature('install-offer');
      this.showModal(
        installModal(
          INSTALL_KEYS,
          async () => {
            const evt = this.installEvt;
            this.installEvt = null;
            this.closeModal();
            try {
              await evt?.prompt();
            } catch {
              /* the browser withdrew the offer */
            }
          },
          () => this.closeModal(),
        ),
        'install',
      );
    }, tries ? 1000 : 1600);
    return true;
  }

  /** Last run was a win (set at the results screen, read once back in the lobby). */
  private lastWon = false;

  private store(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // private mode
    }
  }

  private keep(key: string, v: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* private mode: the ask may come back once; harmless */
    }
  }

  /**
   * After a win, ask players who keep coming back for a store rating (rules in engage.ts). The
   * phone apps open the OS review sheet directly; the website shows a small Rate / Share card.
   * Remembered in localStorage (per device), not in the save.
   */
  private queueRating(won: boolean, tries = 0): boolean {
    const d = this.profile.data;
    const state = readRate(this.store(RATE_KEY));
    if (!rateGate({ now: Date.now(), state, won, wins: d.stats.wins, since: d.since, otherOffer: false, portal: !!PORTAL })) return false;
    setTimeout(() => {
      if (this.mode !== 'hub') return;
      if (this.modal || this.hub.busy) return tries < 30 && this.queueRating(won, tries + 1);
      const asked = [...state.asked, Date.now()];
      if (NATIVE) {
        // the OS decides whether the sheet really shows; after 3 asks we stop trying for good
        this.keep(RATE_KEY, { asked, ...(asked.length >= 3 ? { done: true } : {}) });
        this.stats.feature('rate-ask', { native: NATIVE });
        void requestNativeReview();
        return;
      }
      this.keep(RATE_KEY, { asked });
      this.stats.feature('rate-ask', { native: 'web' });
      this.showModal(
        rateCardModal(
          () => {
            this.keep(RATE_KEY, { asked, done: true });
            this.stats.feature('rate-tap');
            window.open(rateUrl(NATIVE, navigator.userAgent), '_blank', 'noopener');
            this.closeModal();
          },
          async () => {
            this.stats.feature('rate-share');
            const r = await shareGame();
            if (r === 'copied') toast('Link copied. Paste it to a friend', '#43ffa4');
            this.closeModal();
          },
          () => this.closeModal(),
        ),
        'rate',
      );
    }, tries ? 1000 : 1600);
    return true;
  }

  private remind(): RemindState {
    return readRemind(this.store(REMIND_KEY));
  }

  /** Phone apps: ask once (a day or more in, after a few runs) whether they want reminders. */
  private queueRemindAsk(tries = 0): boolean {
    const d = this.profile.data;
    if (!remindAskGate({ native: !!NATIVE, state: this.remind(), runs: d.stats.runs, since: d.since, now: Date.now() })) return false;
    setTimeout(() => {
      if (this.mode !== 'hub') return;
      if (this.modal || this.hub.busy) return tries < 30 && this.queueRemindAsk(tries + 1);
      this.keep(REMIND_KEY, { ...this.remind(), asked: true });
      this.stats.feature('remind-ask');
      this.showModal(
        remindAskModal(
          () => {
            this.closeModal();
            void this.setReminders(true);
          },
          () => {
            this.stats.feature('remind-no');
            this.closeModal();
          },
        ),
        'remind',
      );
    }, tries ? 1000 : 1600);
    return true;
  }

  /** Turn reminders on or off. Returns whether they're on afterwards (the phone may refuse). */
  private async setReminders(on: boolean): Promise<boolean> {
    if (!NATIVE) {
      toast('Reminders work in the iPhone and Android apps', '#8d97ab');
      return false;
    }
    if (on) {
      const p = await reminderPermission(true);
      if (p !== 'granted') {
        this.keep(REMIND_KEY, { ...this.remind(), on: false, asked: true });
        this.stats.feature('remind-denied');
        toast(p === 'denied' ? 'Notifications are off for Final Transmission. Turn them on in your phone’s settings.' : 'Reminders aren’t available on this phone', '#8d97ab');
        return false;
      }
    }
    this.keep(REMIND_KEY, { ...this.remind(), on, asked: true });
    this.stats.feature(on ? 'remind-on' : 'remind-off');
    if (on) toast('Reminders on. At most one a day, never at night.', '#43ffa4');
    else void setNativeReminders([], REMINDER_IDS);
    return on;
  }

  /** Leaving the app: schedule the next reminders. Back in it: clear them (they're playing). */
  private syncReminders(leaving: boolean) {
    if (!NATIVE || !this.remind().on) return;
    void setNativeReminders(leaving ? planReminders(Date.now(), this.profile.data.relayAt, RELAY_CAP_H) : [], REMINDER_IDS);
  }

  /** Back after a few hours: hand over what the relay earned, front and centre. */
  private queueWelcomeBack(tries = 0) {
    setTimeout(() => {
      if (this.mode !== 'hub') return;
      // Supply Card: today's payout, paid quietly on launch / return
      const card = claimCard(this.profile);
      if (card) {
        audio.pickup('gold');
        toast(`Supply Card · +${card.gold} gold, +${card.keys} key, +${card.sp} Pass SP (${cardDaysLeft(this.profile)} days left)`, '#5ef2ff');
        this.hub.refresh();
      }
      const r = this.profile.relayPending();
      if (r.hours < 2 || r.gold < 1 || this.profile.data.stats.runs < 1) return;
      if (this.modal || this.hub.busy) return tries < 40 && this.queueWelcomeBack(tries + 1);
      const collect = (mult: number) => {
        const got = this.profile.claimRelay(Date.now(), mult);
        audio.pickup('gold');
        toast(`+${fmtNum(got.gold)} gold, +${got.scrap} scrap`, '#ffd34d');
        this.stats.feature('relay');
        this.closeModal();
      };
      if (adsOn()) this.adOffer('relay');
      this.showModal(
        welcomeBackModal(r.hours, r.gold, r.scrap, () => collect(1), adsOn() ? () => ads.showRewarded('relay').then((ok) => (ok && collect(2), ok)) : undefined),
        'welcome',
      );
    }, tries ? 1000 : 1500);
  }

  private queueProtect(tries = 0) {
    setTimeout(() => {
      if (this.mode !== 'hub' || !this.sync.needsReminder()) return;
      if (this.modal || this.hub.busy) return tries < 60 && this.queueProtect(tries + 1);
      this.showModal(protectModal(this.sync, () => this.closeModal()), 'protect');
    }, tries ? 1000 : 1200);
  }

  /** The player left (tab hidden or closed): how long they were active and where they stopped. */
  private trackLeave() {
    const secs = Math.round((performance.now() - this.activeFrom) / 1000);
    this.activeFrom = performance.now();
    if (secs < 2) return;
    this.stats.track('leave', {
      s: this.mode === 'run' ? this.sector : undefined,
      m: this.mode === 'run' ? statMode(this.runMode) : undefined,
      d: {
        secs: Math.min(secs, 6 * 3600),
        at: this.modalFor === 'results' ? 'results' : this.mode === 'run' ? 'run' : this.modalFor || this.hub.tab,
        runT: this.mode === 'run' && this.modalFor !== 'results' ? Math.round(this.game.time) : undefined,
      },
    });
  }

  /** A rewarded-ad button was shown (for offer → watch rates). */
  private adOffer(placement: string) {
    this.stats.track('ad', { d: { placement, stage: 'offer' } });
  }

  private openCloud() {
    this.showModal(
      cloudModal(this.sync, () => this.openSettings(), () => this.reloadSynced()),
      'cloud',
    );
  }

  /** A save from the cloud replaced this device's: restart cleanly on it. */
  private reloadSynced() {
    try {
      sessionStorage.setItem('ds.synced', '1');
    } catch {
      /* ignore */
    }
    location.reload();
  }

  private showModal(el: HTMLElement, key: string) {
    if (this.modal === el) {
      this.modalFor = key;
      return;
    }
    this.closeModal();
    this.modal = el;
    this.modalFor = key;
    this.ui.append(el);
  }

  private closeModal() {
    this.modal?.remove();
    this.modal = null;
    this.modalFor = '';
  }

  private finishRun() {
    this.profile.stashRun(null);
    const g = this.game;
    if (g.state !== 'won') g.state = 'dead';
    const r = g.result();
    if (this.retreated && !r.won) {
      // a retreat is not a death: no "downed by" on the results screen or in stats
      r.retreated = true;
      r.killedBy = undefined;
      r.killedByBoss = undefined;
    }
    const mode = this.runMode;
    const rw = mode === 'outbreak' ? this.profile.applyOutbreak(r) : mode === 'daily' ? this.profile.applyDaily(r) : mode === 'endless' ? this.profile.applyEndless(this.sector, r) : this.profile.applyRun(this.sector, r);
    this.stats.track('run_end', {
      s: this.sector,
      m: statMode(mode),
      d: {
        ...(mode === 'outbreak' ? { outbreak: 1 } : {}),
        won: r.won, time: Math.round(r.time), level: r.level, kills: r.kills, killedBy: r.killedBy ?? null, gun: g.weapons[0]?.id, evos: r.evolutions ?? 0, score: r.score ?? 0, revives: g.revivesUsed,
        retreat: this.retreated,
        fps: this.runMs > 0 ? Math.round((this.runFrames * 1000) / this.runMs) : null,
        r: this.renderer instanceof Renderer3D ? '3d' : '2d',
        speed: this.speed,
        power: this.profile.power(),
        distress: g.distress?.phase,
        combatSeconds: Math.round(g.time),
        bossSeconds: [...g.bossDurations, ...(g.boss ? [g.time - g.bossStartedAt] : [])].map(Math.round),
        bossHpPct: g.boss ? Math.ceil(100 * g.boss.hp / g.boss.maxHp) : undefined,
      },
    });
    if (this.ftue) this.stats.feature('ftue:' + ftueEnd(r.won, this.retreated), { t: Math.round(r.time) });
    this.ftue = null;
    this.retreated = false;
    // Slow device: a 3D run (15+ s of measured play) under 25 fps switches to the classic 2D art, unless the
    // player picked 3D themselves in Settings. Applied on the way back to the lobby (needs a reload:
    // a canvas that has had a WebGL context can't draw 2D).
    {
      const st = this.profile.data.settings;
      if (tooSlowFor3d(this.renderer instanceof Renderer3D, st.graphics, this.runFrames, this.runMs)) {
        st.graphics = '2d';
        this.profile.save();
        this.gfxSwitched = true;
        this.stats.feature('auto-2d');
      }
    }
    if (rw.unlockedSector) this.stats.track('unlock', { s: this.profile.data.unlocked, d: { gun: rw.newGun ?? null, char: rw.newCharacter ?? null } });
    // portal celebration for the two big ones only: finishing Act I and finishing the campaign
    if (rw.unlockedSector && this.runMode === 'campaign' && (this.sector === 9 || this.sector === CHAPTER_COUNT - 1)) portal.happy();
    if (adsOn()) this.adOffer('double');
    void this.stats.flush();
    void this.sync.driveAuto();
    this.input.release();
    // After a first clear, land on the newly unlocked sector, ready to go.
    const goNext = rw.unlockedSector;
    this.lastWon = r.won;
    this.hud.el.remove();
    const coach = !r.won ? this.profile.coach() : null;
    this.showModal(
      resultsModal(r, rw, mode === 'campaign' ? `Sector ${this.sector + 1} · ${g.chapter.name}` : mode === 'daily' ? `Daily Challenge · ${dailyChallenge().mods.map((m) => m.name).join(' + ')}` : mode === 'outbreak' ? `Outbreak · ${outbreakWeek().name}` : 'Endless', () => this.backToHub(goNext), coach?.label ?? null, () => this.backToHub(false), adsOn() ? () => ads.showRewarded('double').then((ok) => (ok && this.profile.grantRunDouble(rw), ok)) : undefined, (id) => showSkillInfo(lobbyCtx(this.profile.baseStats().atk), 'weapon', id, undefined, true),
        !r.won && !r.retreated && mode === 'campaign' ? () => {
          if (this.game !== g || this.modalFor !== 'results') return;
          this.closeModal();
          this.paused = false;
          this.acc = 0;
          this.last = performance.now();
          this.startRun(this.sector, mode);
        } : undefined),
      'results',
    );
    if (r.won) audio.victory();
    if (mode === 'daily' || mode === 'endless') {
      const label = mode === 'daily' ? "today's board" : 'the Endless board';
      this.profile.postScore(mode, r.score ?? 0, r.time).then((rank) => {
        if (rank) toast(`#${rank} on ${label}`, '#ffd34d');
        else if (!this.profile.data.online.name) toast('Set a call sign in Ranks to join the leaderboard', '#8d97ab');
      });
    }
  }

  /** Run-state driven modals: level-ups, chests, revive, end of run. */
  private syncRunUi() {
    const g = this.game;
    if (this.paused) return;
    switch (g.state) {
      case 'levelup': {
        const key = 'lvl' + g.level + ':' + g.pendingLevels + ':' + g.offers.map((o) => (o as any).id ?? o.type).join() + g.rerolls + ':' + g.adRerolls;
        if (this.modalFor !== key) {
          this.input.release();
          this.showModal(
            levelUpModal(
              g,
              (i) => {
                audio.click();
                haptic(10);
                g.choose(i);
                if (g.state === 'play') this.closeModal();
                else this.syncRunUi();
              },
              () => {
                if (g.reroll()) audio.click();
              },
              this.tutorialOn && g.level <= 4 && !this.tutorial.levelTipOff ? (g.level <= 2 ? LEVELUP_TIP_FIRST : LEVELUP_TIP) : undefined,
              () => (this.tutorial.levelTipOff = true),
              adsOn() && !this.tutorialOn
                ? () =>
                    ads.showRewarded('reroll').then((ok) => {
                      if (ok && g.adReroll()) audio.click();
                      return ok;
                    })
                : undefined,
              // a new player's first pick: no pairing lines yet, those come with the next tip
              this.tutorialOn && g.level <= 2,
              this.modal?.classList.contains('lvlup') ? this.modal : undefined,
            ),
            key,
          );
        }
        break;
      }
      case 'chest':
        if (this.modalFor !== 'chest') {
          this.input.release();
          audio.pickup('chest');
          this.showModal(
            chestModal(g, () => {
              g.closeChest();
              this.closeModal();
            }),
            'chest',
          );
        }
        break;
      case 'revive':
        if (this.modalFor !== 'revive') {
          this.input.release();
          this.showModal(
            reviveModal(
              () => {
                g.revive(true);
                this.closeModal();
              },
              () => {
                g.revive(false);
                this.closeModal();
              },
              g.revives,
              g.revives <= 0 && g.adRevive && (this.adOffer('revive'), true)
                ? () =>
                    ads.showRewarded('revive').then((ok) => {
                      g.revive(ok, ok);
                      this.closeModal();
                    })
                : undefined,
            ),
            'revive',
          );
        }
        break;
      case 'dead':
      case 'won':
        if (this.endT < 0) this.endT = g.state === 'won' ? 0.6 : 1.4;
        break;
      case 'play':
        if (['pause', 'settings', 'results', 'intro'].includes(this.modalFor)) break;
        if (this.modal) this.closeModal();
        break;
    }
  }

  private playSounds(events: FxEvent[]) {
    if (this.mode !== 'run') return;
    for (const e of events) {
      switch (e.t) {
        case 'shoot':
          audio.shoot(e.weapon, (e.weapon === 'pistol' && this.game.previewTime > 0) ||
            this.game.weapons.some(w => w.id === e.weapon && w.evolved));
          break;
        case 'hit':
          audio.hit();
          break;
        case 'radio':
          audio.radio(e.reply);
          break;
        case 'death':
          if (e.elite) {
            this.hitStop = 0.045;
            audio.eliteDown();
          } else audio.kill();
          break;
        case 'explode':
          audio.explode();
          break;
        case 'pickup':
          audio.pickup(e.kind);
          break;
        case 'playerHit':
          audio.hurt();
          haptic(8);
          break;
        case 'levelup':
          audio.levelUp();
          break;
        case 'emp':
          audio.emp();
          haptic(40);
          break;
        case 'evolve':
          audio.evolve();
          haptic(60);
          break;
        case 'banner':
          if (e.text === 'HORDE INCOMING' || e.text === 'ELITE DETECTED') audio.warn();
          else if (e.text && e.color === '#ff3b5c' && e.text !== 'ENRAGED') audio.bossRoar(this.game.boss?.boss);
          break;
        case 'bossDown':
          this.hitStop = 0.06;
          audio.explode();
          haptic(80);
          break;
        case 'toast':
          this.hud.toast(e.text, e.color, e.big);
          if (e.big) {
            audio.pickup('chest');
            haptic(30);
          } else audio.pickup('gold');
          break;
      }
    }
  }

  /** Sim speed for the current run: the 1×/2× setting (never during the guided tutorial). */
  private get speed() {
    return this.mode === 'run' && !this.tutorialOn && this.speedOk && this.profile.data.settings.speed === 2 ? 2 : 1;
  }
  /**
   * 2× is free while ads are off. With ads on it's earned in the lobby (never mid-run), and it's
   * decided at the start of each run so it can't run out in the middle of one.
   */
  private speedOk = true;

  private toggleSpeed() {
    this.stats.feature('speed');
    const s = this.profile.data.settings;
    if (!this.speedOk) {
      audio.click();
      toast('Unlock 2× speed in the lobby: one short ad = 30 minutes', '#ffd34d');
      return;
    }
    s.speed = s.speed === 2 ? 1 : 2;
    this.profile.save();
    audio.click();
    haptic(10);
    this.hud.setSpeed(this.speed, !this.tutorialOn, this.speedOk);
  }

  /** Recording mode (scripts/admovie.mjs): the live loop stands still and filmFrame() drives it. */
  filming = false;

  /** While recording: per-frame sound events and kill count, for the ad soundtrack and counter. */
  filmLog: { t: number; kills: number; fx: Record<string, unknown>[] }[] | null = null;
  private filmT = 0;

  /**
   * Advance the run by exactly `dt` on the autopilot and draw one frame (for recording videos).
   * `hold` draws without advancing the sim (e.g. while the level-up card is on screen).
   */
  filmFrame(dt: number, hold = false) {
    const g = this.game;
    if (!hold) {
      this.acc += dt;
      while (this.acc >= DT) {
        this.acc -= DT;
        if (g.state === 'levelup') g.choose(botChoose(g, g.offers));
        else if (g.state === 'chest') g.closeChest();
        else if (g.state === 'revive') g.revive(true);
        if (g.state !== 'play') continue;
        const [mx, my] = botMove(g);
        this.interp.capture(g);
        g.step(mx, my);
      }
    }
    if (this.filmLog) {
      const fx = g.fx
        .filter((e) => e.t !== 'dmg' && e.t !== 'arc' && e.t !== 'slash' && e.t !== 'shake' && e.t !== 'heal')
        .map((e) => ({ t: e.t, weapon: (e as { weapon?: string }).weapon, kind: (e as { kind?: string }).kind, text: (e as { text?: string }).text, color: (e as { color?: string }).color, big: (e as { big?: boolean }).big }));
      this.filmLog.push({ t: this.filmT, kills: g.kills, fx });
    }
    this.filmT += dt;
    this.interp.apply(g, hold ? 1 : Math.min(1, this.acc / DT));
    try {
      this.renderer.render(hold ? 0 : dt);
    } finally {
      this.interp.restore(g);
    }
    if (this.mode === 'run') this.hud.update(g, this.renderer.fx.banners);
  }

  private frame = (now: number) => {
    if (this.filming) {
      this.last = now;
      requestAnimationFrame(this.frame);
      return;
    }
    // rAF timestamps can predate a performance.now() stored mid-frame (e.g. on resume): never step backwards
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    if (this.mode === 'run' && !this.paused && this.game.state === 'play') {
      this.renderer.adapt(now - this.last);
      if (now - this.last < 250) (this.runFrames++, (this.runMs += now - this.last));
    }
    this.earlyProbe(now);
    this.last = now;
    const g = this.game;

    if (this.mode === 'hub') {
      // attract mode
      this.acc += dt;
      while (this.acc >= DT) {
        this.acc -= DT;
        if (g.state === 'levelup') g.choose(botChoose(g, g.offers));
        else if (g.state === 'chest') g.closeChest();
        else if (g.state !== 'play' || g.time > 280) {
          this.game = this.demoGame(this.hub.sector);
          this.renderer.setGame(this.game);
          break;
        }
        const [mx, my] = botMove(g);
        this.interp.capture(g);
        g.step(mx, my);
      }
      this.hub.tick(dt);
      audio.intensity = 0.15;
    } else if (!this.paused) {
      if (g.state === 'play') {
        // Training run: a tap on the play field starts the world too. Some first-time players tap
        // and wait instead of dragging (iPhone app players mostly never got past this screen).
        if (g.waitingForMove && this.input.presses > 0) {
          g.startTraining();
          this.stats.feature('ftue:tapstart');
        }
        // 2× speed just runs the same fixed-step sim twice as often: same rules, same results
        const sp = this.speed;
        const held = Math.min(dt, this.hitStop);
        this.hitStop -= held;
        this.acc += (dt - held) * sp;
        let n = 0;
        while (this.acc >= DT && n < 6 * sp && g.state === 'play') {
          this.acc -= DT;
          const [mx, my] = this.input.read();
          this.interp.capture(g);
          g.step(mx, my);
          n++;
        }
        if (n >= 6 * sp) this.acc = 0;
      } else this.acc = 0;
      const danger = g.state === 'play' ? Math.max(0, 1 - g.hp / (g.maxHp * 0.4)) : 0;
      audio.intensity = Math.min(1, Math.max(g.time / 240, danger * 1.6));
      audio.danger = danger;
      audio.bossMode = !!g.boss;
      this.syncRunUi();
      if (this.endT >= 0) {
        this.endT -= dt;
        if (this.endT < 0 && this.modalFor !== 'results') this.finishRun();
      }
    }

    this.playSounds(this.game.fx);
    this.renderer.joystick = this.mode === 'run' ? this.input.stick : null;
    const padMode = this.input.mode !== 'drag' && this.mode === 'run';
    this.renderer.joystickFixed = padMode;
    this.renderer.padIdle = padMode && !this.input.stick ? this.input.padCenter() : null;
    const frozen = this.mode === 'run' && (this.paused || this.game.state !== 'play');
    if (PORTAL) portal.gameplay(this.mode === 'run' && !frozen && !this.modal);
    // draw between the last two sim steps so motion is smooth on 120/144 Hz screens
    this.interp.apply(this.game, frozen ? 1 : Math.min(1, this.acc / DT));
    try {
      // effects and animations keep pace with the sim
      this.renderer.render(frozen ? 0 : dt * (this.mode === 'run' ? this.speed : 1));
    } finally {
      this.interp.restore(this.game);
    }
    if (this.mode === 'run') {
      this.hud.update(this.game, this.renderer.fx.banners);
      if (this.ftue) {
        for (const step of ftueReached({ moved: this.input.moved, kills: this.game.kills, level: this.game.level, time: this.game.time })) {
          if (this.ftue.has(step)) continue;
          this.ftue.add(step);
          this.stats.feature('ftue:' + step);
        }
      }
      if (now - this.stashAt > 5000) this.stashRun();
      if (this.storyPending && !this.game.waitingForMove) {
        this.storyPending = false;
        this.renderer.fx.banners.push({ text: '03:14 AM', sub: 'The signal changed everyone. Not you.', color: '#ff7ae6', t: 3.2 });
      }
      if (this.tutorialOn && this.modalFor !== 'results') {
        if (!this.tutorial.el.isConnected) this.hud.el.append(this.tutorial.el);
        this.tutorial.controls = this.input.mode;
        if (!this.paused) this.tutorial.update(this.game, dt);
        this.renderer.guide = this.tutorial.target;
        this.hud.showHint(false);
      } else {
        this.renderer.guide = null;
        this.tutorial.el.remove();
        this.hud.showHint(!this.input.moved && this.game.time < 12 && this.profile.data.stats.runs < 3);
      }
    }
    requestAnimationFrame(this.frame);
  };
}

// Portal editions wait for the portal's SDK (saves and ads go through it) before the game starts.
function start() {
  if (TEST_BUILD && new URLSearchParams(location.search).has('strains')) {
    void import('./dev/strains').then(({ strains }) => strains());
    return;
  }
  showTestTag(__APP_VERSION__);
  const app = new App();

  // Test hook (used by the screenshot/playtest scripts): fast-forward the current run with the autopilot.
  (window as any).__ds = {
    app,
    /** The synthesizer class, so the ad recorder can render a run's sound offline. */
    Audio,
    botIntent: (g: Game) => botMove(g),
    advance(seconds: number) {
      const g = app.game;
      const steps = Math.round(seconds / DT);
      for (let i = 0; i < steps && g.state !== 'dead' && g.state !== 'won'; i++) {
        if (g.state === 'levelup') g.choose(botChoose(g, g.offers));
        else if (g.state === 'chest') g.closeChest();
        else if (g.state === 'revive') g.revive(true);
        const [mx, my] = botMove(g);
        g.step(mx, my);
        if (g.fx.length > 4000) g.fx.length = 0;
      }
      g.fx.splice(0, Math.max(0, g.fx.length - 300));
    },
  };
}
if (PORTAL) void initPortal().then(start, start);
else if (NATIVE) void restoreNativeSaves([KEY]).then(start, start);
else if (!NATIVE && framedByOtherSite()) showFramedNotice();
else start();
