import { audio } from '../audio';
import {
  GEAR,
  MAX_LEVEL,
  MERGE_COUNT,
  RARITIES,
  RARITY_COLORS,
  SLOTS,
  SLOT_NAMES,
  salvageValue,
  type GearItem,
  type Slot,
} from '../meta/gear';
import { RELAY_CAP_H, type Profile } from '../meta/profile';
import { LOGIN_DAYS, loginReward } from '../meta/login';
import { adWord, ads, adsOn, type Placement } from '../ads/ads';
import { DAILY_TIERS, ENDLESS_BOSS_EVERY, OUTBREAK_STEPS, dailyChallenge, outbreakWeek, type AppMode } from '../sim/modes';
import { MILESTONES, accountXpNeed, type TrackId } from '../meta/talents';
import { drawHero } from '../render/art';
import { setHeroSkin } from '../render/hero';
import { CHARACTERS, charById } from '../meta/characters';
import { PASS_TIERS, SP_PER_TIER, passLevel, passReward, seasonOf } from '../meta/pass';
import { cleanCrew, nameProblem, randomName } from '../net/names';
import { PRODUCTS, cardDaysLeft, offers, price, priceOverride, type Product, type ProductId } from '../meta/shop';
import { NATIVE, STORE_NAME } from '../native';
import { ENDLESS_BOARD, dailyBoard, getBoard, newCrewCode, reportName, validCrew, type BoardRow } from '../net/leaderboard';
import { gearIcon, skillIcon } from '../render/icons';
import { BOSSES, GUN_IDS, WEAPONS, gunUnlock, isGun, runLengthFor, starTimes } from '../sim/data';
import { CHAPTER_COUNT, getChapter } from '../sim/chapters';
import { coin, docLink, fmtNum, fmtTime, h, haptic, toast } from './dom';
import { HomeScene } from './homeScene';
import { lobbyCtx, showSkillInfo } from './hud';
import { icon } from './svgicons';
import { MISSION_DEFS, dailyBonus, starReward, type Reward } from '../meta/missions';
import { ASCEND_AT, LAB, ascendKeys, rankDmgMul, rankHpMul, rankRewardMul, romanRank } from '../meta/ascension';

export type Tab = 'deploy' | 'armory' | 'talents' | 'supply' | 'missions';

/** Features reveal gradually (Habby-style): visible but dimmed until the player has context for them. */
const UNLOCK: Partial<Record<Tab, { runs: number; text: string }>> = {
  talents: { runs: 1, text: 'Unlocks after your first deployment' },
  missions: { runs: 1, text: 'Unlocks after your first deployment' },
};

/** Green "upgrade available" arrow for gear tiles. */
const UP_ARROW = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2L10.5 7H7.6V10H4.4V7H1.5Z" fill="currentColor"/></svg>';

const avatarUrls = new Map<string, string>();
let currentSkin = 'courier';
/** Portrait of a character (cached per skin). Leaves the active skin as it found it. */
function portrait(id: string): string {
  const hit = avatarUrls.get(id);
  if (hit) return hit;
  setHeroSkin(id);
  const url = renderAvatar();
  setHeroSkin(currentSkin);
  avatarUrls.set(id, url);
  return url;
}
export function useSkin(id: string) {
  currentSkin = id;
  setHeroSkin(id);
}
function avatar(): string {
  return portrait(currentSkin);
}
function renderAvatar(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 96, 96);
  g.addColorStop(0, '#2a3a5a');
  g.addColorStop(1, '#141a28');
  x.fillStyle = g;
  x.fillRect(0, 0, 96, 96);
  x.translate(44, 108);
  x.scale(2.7, 2.7);
  drawHero(x, { t: 0.4, moving: false, aim: 0 });
  return c.toDataURL();
}

export class Hub {
  el: HTMLElement;
  private body: HTMLElement;
  private top: HTMLElement;
  private nav: HTMLElement;
  tab: Tab = 'deploy';
  private heroGun = 'pistol';
  sector: number;
  private heroCanvas: HTMLCanvasElement | null = null;
  private t = 0;
  private modal: HTMLElement | null = null;
  /** A hub sheet (calendar, item, crate...) is open. */
  get busy() {
    return !!this.modal;
  }
  private scene = new HomeScene();

  mode: AppMode = 'campaign';
  /** Called after the player ascends (for analytics). */
  onAscended: (rank: number, cores: number) => void = () => {};
  /** Web shop: shown once Stripe is live (or with ?shop=1); onBuy goes to Stripe Checkout. */
  shopOn = false;
  onBuy: (id: ProductId) => Promise<void> = async () => {};
  /** App Store / Play: re-deliver one-time purchases this store account already owns. */
  onRestore: () => Promise<void> = async () => {};

  constructor(private p: Profile, private onDeploy: (sector: number, mode: AppMode) => void, private onSettings: () => void) {
    this.sector = p.data.unlocked;
    this.top = h('div.topbar');
    this.body = h('div.hub-body');
    this.nav = h('div.nav');
    this.el = h('div.hub', this.top, this.body, this.nav);
    p.onChange(() => this.refresh());
    this.refresh();
  }

  refresh() {
    this.el.classList.toggle('lobby', this.tab === 'deploy');
    this.renderTop();
    this.renderNav();
    // while a sheet is open the page behind it is hidden: rebuild it once, on close
    if (this.modal) this.bodyDirty = true;
    else this.renderBody();
  }

  private locked(t: Tab) {
    const u = UNLOCK[t];
    return u && this.p.data.stats.runs < u.runs ? u : null;
  }

  setTab(t: Tab) {
    const lock = this.locked(t);
    if (lock) {
      audio.click();
      toast(lock.text, '#8d97ab');
      return;
    }
    this.tab = t;
    audio.click();
    this.body.scrollTop = 0;
    this.refresh();
    this.onFeature(`tab:${t}`);
  }

  /** First use of a lobby feature this session (anonymous stats; set by the app). */
  onFeature: (name: string) => void = () => {};

  tick(dt: number) {
    this.t += dt;
    if (this.tab === 'deploy') this.scene.tick(dt);
    const c = this.heroCanvas;
    if (c && c.isConnected) {
      const x = c.getContext('2d')!;
      const w = (c.width = c.clientWidth * 2);
      const hh = (c.height = c.clientHeight * 2);
      x.clearRect(0, 0, w, hh);
      x.save();
      x.translate(w / 2, hh * 0.72);
      x.scale(hh / 78, hh / 78);
      x.fillStyle = 'rgba(0,0,0,0.35)';
      x.beginPath();
      x.ellipse(0, 13, 12, 4, 0, 0, Math.PI * 2);
      x.fill();
      drawHero(x, { t: this.t, moving: false, aim: Math.sin(this.t * 0.6) * 0.5, gun: this.heroGun });
      x.restore();
    }
  }

  // ------------------------------------------------------------------ chrome

  private renderTop() {
    const d = this.p.data;
    const need = accountXpNeed(d.accountLevel);
    const pill = (kind: 'gold' | 'scrap' | 'key', v: string, plus: boolean) =>
      h(
        'button.w',
        { onclick: () => this.setTab('supply'), 'aria-label': kind },
        coin(kind),
        h('span', v),
        plus ? h('i.plus', { html: icon('plus', 12) }) : null,
      );
    this.top.replaceChildren(
      h(
        'button.acct',
        { onclick: () => this.setTab('talents'), 'aria-label': 'Profile' },
        h(
          'div.ava',
          h('img', { src: avatar(), alt: '' }),
          h('span.lvb', d.accountLevel),
          d.founder ? h('span.fdb', { title: 'Founder: played before launch', 'aria-label': 'Founder' }, '★') : null,
          this.p.rank() ? h('span.ascb', romanRank(this.p.rank())) : null,
          h('span.ring', { html: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="16.5" pathLength="100" stroke-dasharray="${Math.round((d.accountXp / need) * 100)} 100"/></svg>` }),
        ),
        h('div.who', h('div.nm', charById(d.character).name), h('div.pw', coin('power'), fmtNum(this.p.power()))),
      ),
      h('div.wallet', pill('gold', fmtNum(d.gold), true), pill('scrap', fmtNum(d.scrap), false), pill('key', String(d.keys), true)),
      ...(this.shopOn ? [h('button.icon-btn.shop-btn' + (d.shop?.starter ? '' : '.hot'), { onclick: () => this.shopSheet(), 'aria-label': 'Shop' }, h('span', { html: icon('shop', 18) }), h('small', 'SHOP'))] : []),
      h('button.icon-btn', { onclick: this.onSettings, 'aria-label': 'Settings', html: icon('settings', 20) }),
    );
  }

  private renderNav() {
    const p = this.p;
    const dots: Partial<Record<Tab, boolean>> = {
      supply: p.data.keys > 0 || p.dailyAvailable() || p.relayPending().hours >= 1,
      armory: p.data.gear.some((g) => p.mergeMates(g.uid).length >= MERGE_COUNT - 1) || SLOTS.some((s) => !!p.upgradeFor(s)),
      talents: p.trackInfo().some((t) => p.canBuyTrack(t.id)) || p.labAffordable(),
      missions: p.missionsClaimable() > 0,
      deploy: p.starChestsReady() > 0,
    };
    const b = (t: Tab, ico: string, label: string) => {
      const lock = this.locked(t);
      return h(
        'button' + (this.tab === t ? '.on' : '') + (lock ? '.locked' : '') + (t === 'deploy' ? '.battle' : ''),
        { onclick: () => this.setTab(t), 'aria-label': label },
        h('span.ico', { html: icon(lock ? 'lock' : ico, t === 'deploy' ? 30 : 22) }),
        h('span.lbl', label),
        dots[t] && !lock ? h('i.dot') : null,
      );
    };
    this.nav.replaceChildren(
      b('supply', 'supply', 'Supply'),
      b('armory', 'armory', 'Armory'),
      b('deploy', 'battle', 'Battle'),
      b('talents', 'talents', 'Talents'),
      b('missions', 'missions', 'Missions'),
    );
  }

  private renderBody() {
    this.heroCanvas = null;
    switch (this.tab) {
      case 'deploy':
        this.body.replaceChildren(this.deployTab());
        break;
      case 'armory':
        this.body.replaceChildren(this.armoryTab());
        break;
      case 'talents':
        this.body.replaceChildren(this.talentsTab());
        break;
      case 'supply':
        this.body.replaceChildren(this.supplyTab());
        break;
      case 'missions':
        this.body.replaceChildren(this.missionsTab());
        break;
    }
  }

  // ------------------------------------------------------------------ lobby

  private rewardChips(r: Reward) {
    return h(
      'span.rw',
      r.gold ? h('span', coin('gold'), fmtNum(r.gold)) : null,
      r.scrap ? h('span', coin('scrap'), r.scrap) : null,
      r.keys ? h('span', coin('key'), r.keys) : null,
    );
  }

  private toastReward(r: Reward, color = '#ffd34d') {
    const parts = [r.gold ? `+${fmtNum(r.gold)} gold` : '', r.scrap ? `+${r.scrap} scrap` : '', r.keys ? `+${r.keys} key${r.keys > 1 ? 's' : ''}` : ''].filter(Boolean);
    toast(parts.join(', '), color);
  }

  private deployTab() {
    const p = this.p;
    const d = p.data;
    const ch = getChapter(this.sector, p.rank());
    const locked = this.sector > d.unlocked;
    const stars = d.stars[this.sector] ?? 0;
    const claims = d.starClaims[this.sector] ?? 0;
    const power = p.power();
    this.scene.setSector(this.sector);
    const go = (delta: number) => {
      const n = this.sector + delta;
      if (n < 0 || n >= CHAPTER_COUNT) return;
      this.sector = n;
      audio.click();
      haptic(8);
      this.renderBody();
    };
    const relay = p.relayPending();
    const missionsLocked = this.locked('missions');
    const rail = (ico: string, label: string, onclick: () => void, badge: string | number | null, extra?: HTMLElement | null, cls = '') =>
      h(
        'button.rail-btn' + cls,
        { onclick, 'aria-label': label },
        h('span.ri', { html: icon(ico, 22) }),
        extra ?? null,
        h('span.rl', label),
        badge ? h('i.badge-n', badge) : null,
      );
    const relayFrac = relay.hours / RELAY_CAP_H;
    const ps = p.pass();
    const passFrac = (ps.sp % SP_PER_TIER) / SP_PER_TIER;
    const passRing = h('span.rring.pass', { html: `<svg viewBox="0 0 36 36" preserveAspectRatio="none"><polygon vector-effect="non-scaling-stroke" points="9.5,2.5 26.5,2.5 34.5,18 26.5,33.5 9.5,33.5 1.5,18" pathLength="100" stroke-dasharray="${Math.round(passFrac * 100)} 100"/></svg>` });
    const relayRing = h('span.rring', { html: `<svg viewBox="0 0 36 36" preserveAspectRatio="none"><polygon vector-effect="non-scaling-stroke" points="9.5,2.5 26.5,2.5 34.5,18 26.5,33.5 9.5,33.5 1.5,18" pathLength="100" stroke-dasharray="${Math.round(relayFrac * 100)} 100"/></svg>` });

    // sector chest track
    const milestones: { bit: 1 | 2 | 4; label: string }[] = [
      { bit: 1, label: fmtTime(starTimes(runLengthFor(this.sector))[0]).replace(/^0/, '') },
      { bit: 2, label: fmtTime(starTimes(runLengthFor(this.sector))[1]).replace(/^0/, '') },
      { bit: 4, label: 'Clear' },
    ];
    const best = d.best[this.sector] ?? 0;
    const trackFill = stars & 4 ? 1 : Math.min(1, best / runLengthFor(this.sector));
    const track = h(
      'div.chest-track',
      h('div.ct-bar', h('i', { style: { width: `${trackFill * 100}%` } })),
      milestones.map((m, i) => {
        const earned = !!(stars & m.bit);
        const claimed = !!(claims & m.bit);
        const ready = earned && !claimed;
        return h(
          'button.ct-chest' + (ready ? '.ready' : '') + (claimed ? '.open' : '') + (i === 2 ? '.big' : ''),
          {
            style: { left: `${[50, 80, 100][i]}%` },
            'aria-label': `${m.label} chest`,
            onclick: () => {
              if (ready) {
                const r = p.claimStar(this.sector, m.bit);
                if (r) {
                  audio.pickup('chest');
                  haptic(30);
                  this.toastReward(r);
                }
              } else {
                const r = starReward(this.sector, m.bit);
                const parts = [r.gold ? `${fmtNum(r.gold)} gold` : '', r.scrap ? `${r.scrap} scrap` : '', r.keys ? `${r.keys} key` : ''].filter(Boolean).join(' + ');
                toast(claimed ? 'Already claimed' : `${m.label === 'Clear' ? 'Clear the sector' : 'Survive ' + m.label}: ${parts}`, '#8d97ab');
              }
            },
          },
          h('span.cc-box'),
          h('span.cc-l', m.label),
        );
      }),
    );

    return h(
      'div.lobby-body',
      h(
        'div.stage',
        this.scene.canvas,
        h(
          'div.rails.left',
          rail('relay', 'Relay', () => this.setTab('supply'), relay.hours >= 1 ? '!' : null, relayRing),
          rail('daily', 'Gifts', () => this.calendar(), p.dailyAvailable() ? 1 : null),
          p.canAscend() ? rail('ascend', 'Ascend', () => this.ascendSheet(), '!', null, '.asc-rail') : null,
        ),
        h(
          'div.rails.right',
          missionsLocked
            ? rail('missions', 'Missions', () => this.setTab('missions'), null, null, '.locked')
            : rail('pass', 'Pass', () => this.passSheet(), p.passClaimable() || null, passRing),
          rail('crate', 'Crates', () => this.setTab('supply'), d.keys || null),
          this.shopOn ? rail('shop', 'Shop', () => this.shopSheet(), p.data.shop?.starter ? null : '!', null, '.shop-rail') : null,
          adsOn() && d.stats.runs >= 3 ? rail('speed', p.speedActive() ? `${p.speedLeftMin()}m` : '2× Speed', () => this.speedSheet(), null, null, p.speedActive() ? '.speed-on' : '') : null,
        ),
      ),
      this.modeTabs(),
      ...(this.mode === 'campaign' ? [] : this.modeCard()),
      this.mode !== 'campaign' ? null : h(
        'div.sector-card',
        h(
          'div.sc-head',
          h('button.sc-arrow', { onclick: () => go(-1), disabled: this.sector === 0, 'aria-label': 'Previous sector', html: icon('chevL', 20) }),
          h(
            'button.sc-title',
            { onclick: () => this.sectorMap() },
            h('div.sc-num', `SECTOR ${this.sector + 1} · ${ch.biome.toUpperCase()}`),
            h('div.sc-name', ch.name),
            h('div.sc-sub', locked ? `Clear Sector ${this.sector} to unlock` : best ? `Best ${fmtTime(Math.min(best, runLengthFor(this.sector)))} · ${(d.bestScore[this.sector] ?? 0).toLocaleString()} pts` : this.sector === 0 ? 'Training · 2-minute run · free revive' : this.sector === 1 ? 'Railstorm · Pistol Lv 5 + Chip + chest' : 'Not attempted', h('span.sc-map', { html: icon('map', 14) }), 'Map'),
          ),
          h('button.sc-arrow', { onclick: () => go(1), disabled: this.sector === CHAPTER_COUNT - 1, 'aria-label': 'Next sector', html: icon('chevR', 20) }),
        ),
        track,
        locked
          ? null
          : h(
              'div.sc-foot.' + (power >= ch.power ? 'ok' : power >= ch.power * 0.75 ? 'warn' : 'bad'),
              h('span', 'Your power ', h('b', coin('power'), fmtNum(power))),
              h('span', 'Recommended ', h('b', fmtNum(ch.power))),
            ),
      ),
      this.mode !== 'campaign' ? null : h(
        'div.battle-row',
        this.coachButton(),
        h(
          'button.btn.primary.big.go',
          {
            disabled: locked,
            onclick: () => {
              haptic(20);
              this.onDeploy(this.sector, 'campaign');
            },
          },
          locked ? h('span', h('i.lk', { html: icon('lock', 20) }), 'Locked') : h('span', 'BATTLE', h('small', `${BOSSES[ch.midBoss].name} · ${BOSSES[ch.finalBoss].name}`)),
        ),
      ),
    );
  }

  static readonly MODE_UNLOCK: Record<AppMode, number> = { campaign: 0, daily: 1, endless: 3, outbreak: 4 };

  private modeTabs() {
    const tab = (m: AppMode, label: string) => {
      const need = Hub.MODE_UNLOCK[m];
      const lock = this.p.reach() < need;
      const dot = (m === 'daily' && !lock && this.p.dailyState().plays === 0) || (m === 'outbreak' && !lock && this.p.outbreakState().plays === 0);
      return h(
        'button.mt' + (this.mode === m ? '.on' : '') + (lock ? '.lock' : ''),
        {
          onclick: () => {
            if (lock) {
              audio.click();
              toast(`Clear Sector ${need} to unlock ${label}`, '#8d97ab');
              return;
            }
            this.mode = m;
            audio.click();
            haptic(8);
            this.renderBody();
          },
        },
        lock ? h('i.lk', { html: icon('lock', 12) }) : null,
        label,
        dot ? h('i.dot.static') : null,
      );
    };
    return h('div.mode-tabs', tab('campaign', 'Campaign'), tab('daily', 'Daily'), tab('outbreak', 'Outbreak'), tab('endless', 'Endless'));
  }

  /** Sector-card + battle-row equivalents for Daily Challenge and Endless. */
  private modeCard(): HTMLElement[] {
    const p = this.p;
    const d = p.data;
    if (this.mode === 'daily') {
      const ch = dailyChallenge();
      const ds = p.dailyState();
      const top = DAILY_TIERS[DAILY_TIERS.length - 1].score;
      const dateTxt = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return [
        h(
          'div.sector-card.mode-card',
          this.lbButton('daily'),
          h('div.sc-num', `DAILY CHALLENGE · ${dateTxt.toUpperCase()}`),
          h('div.sc-name', ch.mods.map((m) => m.name).join(' + ')),
          h('div.mc-mods', ch.mods.map((m) => h('div', m.desc))),
          h(
            'div.chest-track.tiers',
            h('div.ct-bar', h('i', { style: { width: `${Math.min(1, ds.best / top) * 100}%` } })),
            DAILY_TIERS.map((t, i) =>
              h(
                'div.ct-chest.tier' + (ds.tiers & (1 << i) ? '.open' : ''),
                { style: { left: `${(t.score / top) * 100}%`, '--tc': t.color } as any },
                h('span.cc-box'),
                h('span.cc-l', `${t.name} ${Math.round(t.score / 1000)}K`),
              ),
            ),
          ),
          h('div.sc-foot', ds.best ? h('span', "Today's best ", h('b', ds.best.toLocaleString())) : h('span', 'Same run for everyone today'), h('span', ds.plays ? `${ds.plays} run${ds.plays === 1 ? '' : 's'}` : 'Standard kit')),
        ),
        h(
          'div.battle-row',
          h(
            'button.btn.primary.big.go',
            { onclick: () => (haptic(20), this.onDeploy(ch.sector, 'daily')) },
            h('span', 'CHALLENGE', h('small', `${BOSSES[ch.midBoss].name} · ${BOSSES[ch.finalBoss].name}`)),
          ),
        ),
      ];
    }
    if (this.mode === 'outbreak') {
      const ob = outbreakWeek();
      const os = p.outbreakState();
      const top = OUTBREAK_STEPS[OUTBREAK_STEPS.length - 1].pts;
      const left = Math.max(1, 7 - ((new Date().getDay() + 6) % 7));
      return [
        h(
          'div.sector-card.mode-card',
          h('div.sc-num', `WEEKLY OUTBREAK · ${left} DAY${left === 1 ? '' : 'S'} LEFT`),
          h('div.sc-name', ob.name),
          h('div.mc-mods', ob.mods.map((m) => h('div', m.name + ': ' + m.desc))),
          h(
            'div.chest-track.tiers',
            h('div.ct-bar', h('i', { style: { width: `${Math.min(1, os.pts / top) * 100}%` } })),
            OUTBREAK_STEPS.map((t, i) =>
              h(
                'div.ct-chest.tier' + (os.got & (1 << i) ? '.open' : ''),
                { style: { left: `${(t.pts / top) * 100}%`, '--tc': i === OUTBREAK_STEPS.length - 1 ? '#ffd34d' : '#5ef2ff' } as any },
                h('span.cc-box'),
                h('span.cc-l', String(t.pts)),
              ),
            ),
          ),
          h('div.mc-mods', { style: { marginTop: '14px' } }, h('div', `Next: ${OUTBREAK_STEPS.find((t) => os.pts < t.pts)?.label ?? 'all rewards claimed this week'}`)),
          h('div.sc-foot', h('span', `${os.pts} point${os.pts === 1 ? '' : 's'} this week`), h('span', 'Survive 2:00 = 1 · reach the boss = 2 · win = 3')),
        ),
        h(
          'div.battle-row',
          h(
            'button.btn.primary.big.go',
            { onclick: () => (haptic(20), this.onDeploy(ob.sector, 'outbreak')) },
            h('span', 'OUTBREAK', h('small', `${BOSSES[ob.midBoss].name} · ${BOSSES[ob.finalBoss].name} · standard kit`)),
          ),
        ),
      ];
    }
    const e = d.endless;
    return [
      h(
        'div.sector-card.mode-card',
        this.lbButton('endless'),
        h('div.sc-num', 'ENDLESS · NO TIME LIMIT'),
        h('div.sc-name', 'Last Signal'),
        h('div.mc-mods', h('div', `Survive as long as you can. A boss every ${fmtTime(ENDLESS_BOSS_EVERY).replace(/^0/, '')}, each dropping a chest.`), h('div', 'Uses your gear · it only gets harder')),
        h(
          'div.mc-best',
          h('div', h('small', 'BEST TIME'), h('b', e.best ? fmtTime(e.best) : '—')),
          h('div', h('small', 'BEST SCORE'), h('b', e.bestScore ? fmtNum(e.bestScore) : '—')),
        ),
      ),
      h(
        'div.battle-row',
        h('button.btn.primary.big.go', { onclick: () => (haptic(20), this.onDeploy(2, 'endless')) }, h('span', 'ENDLESS', h('small', 'How long can you last?'))),
      ),
    ];
  }

  /** Signal Pass: season track with free + premium rewards. */
  passSheet() {
    const p = this.p;
    const ps = p.pass();
    const se = seasonOf();
    const lvl = passLevel(ps.sp);
    const cell = (i: number, prem: boolean) => {
      const r = passReward(i, prem, p.reach());
      const done = prem ? !!(ps.prem & (1 << i)) : !!(ps.free & (1 << i));
      const ready = p.canClaimPass(i, prem);
      const locked = prem && !ps.premium;
      return h(
        'button.ps-cell' + (prem ? '.prem' : '') + (done ? '.done' : '') + (ready ? '.ready' : '') + (locked ? '.locked' : ''),
        {
          onclick: () => {
            const got = p.claimPass(i, prem);
            if (got) {
              audio.pickup('chest');
              haptic(25);
              if (got.item) this.revealItem(got.item);
              else {
                this.toastReward(got.reward, '#ffd34d');
                this.passSheet();
              }
            } else if (locked) this.shopOn ? this.buy('pass') : toast('Signal Pass+ arrives with the app store release', '#8d97ab');
            else if (!done) toast(`Reach tier ${i + 1} to claim`, '#8d97ab');
          },
        },
        r.itemRarity !== undefined ? h('span.cal-item', { style: { borderColor: RARITY_COLORS[r.itemRarity], color: RARITY_COLORS[r.itemRarity] } }, '?') : null,
        r.gold ? h('span', coin('gold'), fmtNum(r.gold)) : null,
        r.scrap ? h('span', coin('scrap'), r.scrap) : null,
        r.keys ? h('span', coin('key'), r.keys) : null,
        done ? h('i.cal-ok', '✓') : locked ? h('i.ps-lock', { html: icon('lock', 12) }) : null,
      );
    };
    const rows = Array.from({ length: PASS_TIERS }, (_, i) =>
      h('div.ps-row' + (i < lvl ? '.reached' : ''), cell(i, false), h('b.ps-tier', i + 1), cell(i, true)),
    );
    const sheet = h(
      'div.sheet.pass',
      { onclick: (e: Event) => e.stopPropagation() },
      h('div.ps-head', h('small', `SEASON ${se.number} · ${se.daysLeft} DAYS LEFT`), h('h2', `Signal Pass: ${se.name}`)),
      h(
        'div.ps-prog',
        h('b', `Tier ${lvl}`),
        h('div.ps-bar', h('i', { style: { width: `${lvl >= PASS_TIERS ? 100 : ((ps.sp % SP_PER_TIER) / SP_PER_TIER) * 100}%` } })),
        h('small', lvl >= PASS_TIERS ? 'Maxed!' : `${ps.sp % SP_PER_TIER} / ${SP_PER_TIER} SP`),
      ),
      h('div.help', { style: { margin: '2px 0 8px' } }, 'Earn Signal Points from every run, daily missions and Daily Challenge tiers.'),
      h('div.ps-cols', h('span', 'FREE'), h('span'), h('span.prem', 'PASS+')),
      h('div.ps-list', rows),
      ps.premium
        ? null
        : this.shopOn
          ? h('button.btn.primary.big', { style: { width: '100%', marginTop: '10px' }, onclick: () => this.buy('pass') }, `Unlock Signal Pass+ · ${price(PRODUCTS.pass)}`)
          : h('button.btn.big', { style: { width: '100%', marginTop: '10px' }, disabled: true }, 'Signal Pass+ · coming with the app'),
      h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => this.closeModal() }, 'Close'),
    );
    if (this.present(sheet, 'pass')) requestAnimationFrame(() => sheet.querySelector('.ps-cell.ready, .ps-row:not(.reached)')?.scrollIntoView({ block: 'center' }));
  }

  /** Web shop sheet (Stripe Checkout). */
  shopSheet() {
    this.onFeature('shop');
    const card = (o: { product: Product; owned: boolean }) => {
      const pr = o.product;
      return h(
        'div.shop-card.' + pr.id + (o.owned ? '.owned' : ''),
        h('div.shop-top', h('b', pr.name), h('span.shop-price', o.owned ? 'Owned ✓' : price(pr))),
        h('div.shop-blurb', pr.blurb, pr.id === 'card' && cardDaysLeft(this.p) > 0 ? ` · ${cardDaysLeft(this.p)} days left` : ''),
        h('ul.shop-lines', pr.lines.map((l) => h('li', l))),
        o.owned ? null : h('button.btn.primary', { style: { width: '100%' }, onclick: () => this.buy(pr.id) }, `Buy · ${price(pr)}`),
      );
    };
    const sheet = h(
      'div.sheet.shop',
      { onclick: (e: Event) => e.stopPropagation() },
      h('div.ps-head', h('small', 'SUPPLY DROP'), h('h2', 'Shop')),
      h('div.shop-list', offers(this.p, adsOn()).filter((o) => !NATIVE || priceOverride[o.product.id]).map(card)),
      h(
        'div.help.shop-foot',
        NATIVE ? `Paid through ${STORE_NAME}. Items arrive right away. ` : 'Secure checkout by Stripe. Items arrive in the game as soon as you return. ',
        docLink('./legal.html', 'Terms & refunds'),
        // App Store / Play: an explicit restore for one-time purchases (Starter Pack, Skip Ads), on top
        // of the automatic check on every launch
        NATIVE ? h('div', { style: { marginTop: '10px' } }, h('button.btn.small.shop-restore', { onclick: () => void this.onRestore() }, 'Restore purchases')) : null,
      ),
      h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => this.closeModal() }, 'Close'),
    );
    this.present(sheet, 'shop');
  }

  private buying = false;
  async buy(id: ProductId) {
    if (this.buying) return;
    this.buying = true;
    audio.click();
    if (NATIVE) toast('Opening secure checkout…', '#8d97ab'); // the web shows it once checkout is really open
    try {
      await this.onBuy(id);
    } finally {
      this.buying = false;
    }
  }

  private lbButton(mode: 'daily' | 'endless') {
    return h('button.lb-btn', { onclick: () => this.leaderboard(mode), 'aria-label': 'Leaderboard' }, '🏆', h('span', 'Ranks'));
  }

  /** Leaderboard sheet: call-sign setup on first open, then Crew / Everyone boards. */
  leaderboard(mode: 'daily' | 'endless', scope: 'crew' | 'all' | null = null) {
    this.closeModal();
    const p = this.p;
    const o = p.data.online;
    const sheet = h('div.sheet.lb', { onclick: (e: Event) => e.stopPropagation() });
    this.modal = h('div.modal', { onclick: this.backdrop }, sheet);
    document.getElementById('ui')!.append(this.modal);
    if (!o.name) return this.lbSetup(sheet, mode);
    if (nameProblem(o.name)) {
      toast('Please pick a new call sign: the old one isn’t allowed on the public boards', '#ff5c7a');
      return this.lbSetup(sheet, mode, true);
    }
    const sc = scope ?? (o.crew ? 'crew' : 'all');
    const board = mode === 'daily' ? dailyBoard(p.dailyState().key) : ENDLESS_BOARD;
    const list = h('div.lb-list', h('div.lb-msg', 'Loading…'));
    const seg = (label: string, on: boolean, fn: () => void, dis = false) => h('button.mt' + (on ? '.on' : '') + (dis ? '.lock' : ''), { onclick: fn }, label);
    sheet.append(
      h('h2', '🏆 Leaderboard'),
      h(
        'div.mode-tabs.lb-tabs',
        seg('Daily', mode === 'daily', () => this.leaderboard('daily', sc)),
        seg('Endless', mode === 'endless', () => this.leaderboard('endless', sc)),
      ),
      h(
        'div.mode-tabs.lb-tabs',
        seg(o.crew ? `Crew ${o.crew}` : 'Crew', sc === 'crew', () => (o.crew ? this.leaderboard(mode, 'crew') : this.lbSetup(sheet, mode, true)), !o.crew),
        seg('Everyone', sc === 'all', () => this.leaderboard(mode, 'all')),
      ),
      list,
      o.crew
        ? h(
            'button.lb-share',
            {
              onclick: () => {
                const text = `Join my Final Transmission crew! Code: ${o.crew}  ${location.origin}${location.pathname}`;
                const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
                if (nav.share) nav.share({ text }).catch(() => {});
                else navigator.clipboard?.writeText(text).then(() => toast('Crew invite copied', '#43ffa4'));
              },
            },
            `Invite family · crew code ${o.crew}`,
          )
        : h('span'),
      h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => this.lbSetup(sheet, mode, true) }, `${o.name} · edit name / crew`),
    );
    getBoard(board, sc === 'crew' ? o.crew : '', p.playerId(), 50).then((rows) => {
      if (!list.isConnected) return;
      if (rows === null) {
        list.replaceChildren(h('div.lb-msg', "Couldn't reach the leaderboard. Your scores upload automatically next time you're online."));
        return;
      }
      if (!rows.length) {
        list.replaceChildren(h('div.lb-msg', mode === 'daily' ? 'No scores yet today. Be the first!' : 'No Endless runs yet. Set the record!'));
        return;
      }
      const blocked = new Set(o.blocked ?? []);
      const shown = rows.filter((r) => r.me || !r.tag || !blocked.has(r.tag));
      list.replaceChildren(...shown.map((r) => this.lbRow(r, mode, board)), h('div.lb-msg.lb-tip', 'Tap a name to report or block it.'));
      list.querySelector('.me')?.scrollIntoView({ block: 'center' });
    });
  }

  private lbRow(r: BoardRow, mode: 'daily' | 'endless', board: string) {
    const medal = r.rnk === 1 ? '🥇' : r.rnk === 2 ? '🥈' : r.rnk === 3 ? '🥉' : String(r.rnk);
    const tag = r.tag;
    const act = !r.me && tag ? { onclick: () => this.lbModerate(r.name, tag, board, mode), role: 'button', 'aria-label': `${r.name}: report or block` } : {};
    return h(
      'div.lb-row' + (r.me ? '.me' : '') + (act.onclick ? '.tap' : ''),
      act,
      h('b.lb-rk', medal),
      h('img', { src: portrait(CHARACTERS.some((c) => c.id === r.hero) ? r.hero : 'courier'), alt: '' }),
      h('div.lb-nm', h('span', r.name), h('small', mode === 'endless' ? `${fmtTime(r.run_time)} survived` : charById(r.hero).name)),
      h('b.lb-sc', r.score.toLocaleString()),
    );
  }

  /** Report / block a call sign (App Store Guideline 1.2). */
  private lbModerate(name: string, tag: string, board: string, mode: 'daily' | 'endless') {
    const sheet = this.modal?.querySelector('.sheet');
    if (!sheet) return;
    const back = () => this.leaderboard(mode);
    sheet.replaceChildren(
      h('h2', name),
      h('div.help', { style: { marginTop: 0 } }, 'Is this call sign offensive? Report it and we hide it from everyone once others agree. Block hides it on your device right away.'),
      h(
        'button.btn.primary.big',
        {
          style: { width: '100%', marginTop: '10px' },
          onclick: () => {
            this.p.blockTag(tag);
            reportName(this.p.playerId(), tag, board).then((ok) => toast(ok ? 'Reported and blocked. Thanks!' : 'Blocked. Report will retry when online.', '#43ffa4'));
            back();
          },
        },
        'Report & block',
      ),
      h('button.btn.cyan', { style: { width: '100%', marginTop: '6px' }, onclick: () => (this.p.blockTag(tag), toast('Blocked', '#43ffa4'), back()) }, 'Block only'),
      h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: back }, 'Cancel'),
    );
  }

  private lbSetup(sheet: HTMLElement, mode: 'daily' | 'endless', editing = false) {
    const o = this.p.data.online;
    const name = h('input.lb-in', { value: o.name || randomName(), placeholder: 'Call sign (2–16 letters)', maxlength: '16', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const crew = h('input.lb-in', { value: o.crew, placeholder: 'Crew code', maxlength: '8', style: { textTransform: 'uppercase' } }) as HTMLInputElement;
    sheet.replaceChildren(
      h('h2', editing ? 'Your call sign' : 'Join the leaderboard'),
      h('div.help', { style: { marginTop: 0 } }, 'Pick a name for the boards. Share a crew code with family to get your own private ranking.'),
      h('div.lb-crewrow', name, h('button.btn.small.cyan', { title: 'Random call sign', 'aria-label': 'Random call sign', onclick: () => (name.value = randomName()) }, '🎲')),
      h('div.lb-crewrow', crew, h('button.btn.small.cyan', { onclick: () => (crew.value = newCrewCode()) }, 'New crew')),
      h(
        'button.btn.primary.big',
        {
          style: { width: '100%', marginTop: '10px' },
          onclick: () => {
            const c = crew.value.trim().toUpperCase();
            const problem = nameProblem(name.value);
            if (problem) return toast(problem, '#ff5c7a');
            if (!validCrew(c)) return toast('Crew codes are 4–8 letters/numbers', '#ff5c7a');
            if (c && !cleanCrew(c)) return toast('Pick a different crew code', '#ff5c7a');
            this.p.setOnline(name.value.trim().replace(/\s+/g, ' '), c);
            audio.levelUp();
            this.p.flushScores();
            this.leaderboard(mode);
          },
        },
        'Save',
      ),
      (o.blocked?.length ?? 0) > 0
        ? h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => (this.p.unblockAll(), toast('Unblocked everyone', '#43ffa4'), this.leaderboard(mode)) }, `Unblock ${o.blocked!.length} blocked player${o.blocked!.length === 1 ? '' : 's'}`)
        : h('span'),
      h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => this.closeModal() }, 'Not now'),
      h('div.help.lb-terms', 'By joining you agree to the ', docLink('./legal.html#boards', 'Terms'), ': no offensive or hateful names. Offensive names get removed and their players blocked.'),
    );
    setTimeout(() => name.focus(), 50);
  }

  /** One-tap "Power Up" coach: the single best next upgrade, applied in place. */
  private coachButton() {
    if (this.p.data.stats.runs < 1) return null;
    const c = this.p.coach();
    // Nothing to upgrade: keep the same-sized slot so BATTLE never jumps when you tap through upgrades.
    if (!c)
      return h(
        'button.coach.done',
        { disabled: true, 'aria-label': 'All caught up' },
        h('span.ch-bolt', '✓'),
        h('span.ch-t', h('small', 'POWER UP'), h('b', 'All caught up')),
        h('span.ch-d', 'Play to earn more'),
      );
    // two losses in a row here: make the coach impossible to miss before the next attempt
    const stuck = this.p.stuckOn(this.sector);
    return h(
      'button.coach' + (stuck ? '.stuck' : ''),
      {
        onclick: () => {
          const label = c.label;
          const d = this.p.data;
          const before = { g: d.gold, s: d.scrap, k: d.keys };
          if (c.apply()) {
            this.onFeature(stuck ? 'powerup_stuck' : 'powerup');
            audio.levelUp();
            haptic(25);
            if (c.kind === 'crate' && d.keys < before.k) {
              const got = d.gear.slice(-(before.k - d.keys));
              this.revealMany(got);
            } else if (c.kind === 'collect') {
              const parts = [
                d.gold > before.g ? `+${fmtNum(d.gold - before.g)} gold` : '',
                d.scrap > before.s ? `+${d.scrap - before.s} scrap` : '',
                d.keys > before.k ? `+${d.keys - before.k} key${d.keys - before.k > 1 ? 's' : ''}` : '',
              ].filter(Boolean);
              toast(`🎁 ${parts.join(' · ') || 'Rewards collected'}`, '#43ffa4');
            } else toast(`⚡ ${label}`, '#43ffa4');
          }
        },
      },
      h('span.ch-bolt', '⚡'),
      h('span.ch-t', h('small', stuck ? 'STUCK? POWER UP' : 'POWER UP'), h('b', c.label)),
      h('span.ch-d', c.detail),
    );
  }

  /** Full sector list, opened from the sector card title. */
  private sectorMap() {
    this.closeModal();
    const d = this.p.data;
    const rows = Array.from({ length: CHAPTER_COUNT }, (_, i) => {
      const ch = getChapter(i);
      const st = d.stars[i] ?? 0;
      const lock = i > d.unlocked;
      const ready = [1, 2, 4].some((b) => this.p.canClaimStar(i, b as 1 | 2 | 4));
      return h(
        'button.map-row' + (i === this.sector ? '.sel' : '') + (lock ? '.lock' : ''),
        {
          onclick: () => {
            this.sector = i;
            audio.click();
            this.closeModal();
            this.renderBody();
          },
        },
        h('b.mr-n', i + 1),
        h('div', h('div.mr-name', ch.name), h('div.mr-sub', `${ch.biome} · ${BOSSES[ch.finalBoss].name}`)),
        ready ? h('i.dot.static') : null,
        lock ? h('span.mr-lock', { html: icon('lock', 16) }) : h('div.stars', [1, 2, 4].map((b) => h(st & b ? 'i.on' : 'i'))),
      );
    });
    this.modal = h(
      'div.modal',
      { onclick: this.backdrop },
      h('div.sheet', { onclick: (e: Event) => e.stopPropagation() }, h('h2', { style: { fontSize: '22px', marginBottom: '10px' } }, 'Sector Map'), h('div.map-list', rows)),
    );
    document.getElementById('ui')!.append(this.modal);
    requestAnimationFrame(() => this.modal?.querySelector('.map-row.sel')?.scrollIntoView({ block: 'center' }));
  }

  // ------------------------------------------------------------------ missions

  private missionsTab() {
    const p = this.p;
    const m = p.missions();
    const done = m.list.filter((x) => x.claimed).length;
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const left = Math.max(0, midnight.getTime() - Date.now());
    const hrs = Math.floor(left / 3.6e6);
    const mins = Math.floor((left % 3.6e6) / 6e4);
    const bonus = dailyBonus(p.reach());
    return h(
      'div',
      h('div.section-h', 'Daily missions', h('span.reset', `Resets in ${hrs}h ${mins}m`)),
      h(
        'div.daily-bonus' + (p.bonusReady() ? '.ready' : ''),
        h('div.db-box'),
        h('div', h('b', 'Complete all 5'), h('div.db-prog', h('i', { style: { width: `${(done / 5) * 100}%` } })), h('small', `${done}/5 claimed`)),
        h(
          'button.btn.small' + (p.bonusReady() ? '.primary' : ''),
          {
            disabled: !p.bonusReady(),
            onclick: () => {
              const r = p.claimBonus();
              if (r) {
                audio.pickup('chest');
                haptic(40);
                this.toastReward(r, '#5ef2ff');
              }
            },
          },
          m.bonusClaimed ? 'Claimed' : this.rewardChips(bonus),
        ),
      ),
      m.list.map((ms, i) => {
        const def = MISSION_DEFS[ms.kind];
        const ready = !ms.claimed && ms.progress >= ms.target;
        const shown = def.mode === 'max' && ms.kind === 'survive' ? `${fmtTime(ms.progress)} / ${fmtTime(ms.target)}` : `${fmtNum(ms.progress)} / ${fmtNum(ms.target)}`;
        return h(
          'div.mission' + (ready ? '.ready' : '') + (ms.claimed ? '.done' : ''),
          h(
            'div.ms-main',
            h('div.ms-t', def.text(ms.target)),
            h('div.ms-bar', h('i', { style: { width: `${Math.min(100, (ms.progress / ms.target) * 100)}%` } })),
            h('div.ms-p', shown),
          ),
          h(
            'button.btn.small' + (ready ? '.primary' : ''),
            {
              disabled: !ready,
              onclick: () => {
                const r = p.claimMission(i);
                if (r) {
                  audio.pickup('gold');
                  haptic(20);
                  this.toastReward(r);
                }
              },
            },
            ms.claimed ? '✓' : this.rewardChips(ms.reward),
          ),
        );
      }),
      h('div.help', 'Missions refresh every day at midnight. Progress counts runs, crates, gear upgrades and relay claims.'),
    );
  }

  // ------------------------------------------------------------------ armory

  private armoryTab() {
    const p = this.p;
    const b = p.baseStats();
    const hero = h('canvas') as HTMLCanvasElement;
    this.heroCanvas = hero;
    const slotBtn = (s: Slot) => {
      const uid = p.data.equipped[s];
      const it = uid ? p.item(uid) : undefined;
      const up = p.upgradeFor(s);
      const upBadge = up ? h('i.up', { title: 'Better gear available', html: UP_ARROW }) : null;
      // with a better item waiting, tapping the slot opens that item (one tap from Equip)
      if (!it) return h('button.slot', { onclick: () => this.pickForSlot(s) }, h('div.empty', { style: { padding: '24px 0', textAlign: 'center' } }, SLOT_NAMES[s]), upBadge);
      return h(
        'button.slot',
        { onclick: () => this.itemSheet(up ? up.uid : it.uid), style: { borderStyle: 'solid', borderColor: RARITY_COLORS[it.rarity] } },
        h('img', { src: gearIcon(s, RARITY_COLORS[it.rarity], it.def), alt: GEAR[it.def].name }),
        h('span.lv', `Lv${p.lvOf(it)}`),
        upBadge,
      );
    };
    const left: Slot[] = ['weapon', 'visor', 'gloves'];
    const right: Slot[] = ['vest', 'belt', 'boots'];
    const items = p.data.gear
      .slice()
      .sort((a, b2) => b2.rarity - a.rarity || SLOTS.indexOf(GEAR[a.def].slot) - SLOTS.indexOf(GEAR[b2.def].slot) || p.statOf(b2) - p.statOf(a));
    const sel = charById(p.data.character);
    const roster = h(
      'div.roster',
      CHARACTERS.map((c) => {
        const open = p.charUnlocked(c.id);
        const on = c.id === sel.id;
        return h(
          'button.ch-card' + (on ? '.on' : '') + (open ? '' : '.lock'),
          {
            onclick: () => {
              if (!open) {
                audio.click();
                toast(`Clear Sector ${c.unlock} to unlock ${c.name}`, '#8d97ab');
                return;
              }
              useSkin(c.id);
              if (p.selectCharacter(c.id)) {
                audio.levelUp();
                haptic(15);
              }
            },
          },
          h('img', { src: portrait(c.id), alt: c.name }),
          h('b', c.name),
          h('small', open ? c.role : `Sector ${c.unlock}`),
          open ? null : h('i.lk', { html: icon('lock', 14) }),
        );
      }),
    );
    const gunNow = p.gun();
    this.heroGun = isGun(b.startWeapon) ? b.startWeapon : 'pistol';
    const guns = h(
      'div.roster.guns',
      GUN_IDS.map((id) => {
        const wd = WEAPONS[id];
        const open = p.gunsUnlocked().includes(id);
        const on = id === gunNow;
        return h(
          'button.ch-card.gun' + (on ? '.on' : '') + (open ? '' : '.lock'),
          {
            style: on ? { borderColor: wd.color, boxShadow: `0 0 14px ${wd.color}55` } : undefined,
            onclick: () => {
              if (!open) {
                audio.click();
                toast(`Clear Sector ${gunUnlock(id)} to unlock the ${wd.name}`, '#8d97ab');
                return;
              }
              if (on) return;
              p.setGun(id);
              audio.levelUp();
              haptic(15);
              toast(`${wd.name} equipped`, wd.color);
              this.renderBody();
            },
          },
          h('img', { src: skillIcon(id), alt: wd.name }),
          h(
            'span.gun-info',
            {
              title: 'Show stats',
              'aria-label': `${wd.name} stats`,
              // the tile equips; the (i) only shows the numbers
              onclick: (e: Event) => {
                e.stopPropagation();
                showSkillInfo(lobbyCtx(p.baseStats().atk), 'weapon', id, undefined, true);
              },
            },
            'i',
          ),
          h('b', wd.name),
          h('small', open ? (on ? 'Equipped' : 'Tap to equip') : `Sector ${gunUnlock(id)}`),
          open ? null : h('i.lk', { html: icon('lock', 14) }),
        );
      }),
    );
    const gd = WEAPONS[gunNow];
    return h(
      'div',
      h('div.section-h', 'Your Gun', h('span.reset', `${p.gunsUnlocked().length}/${GUN_IDS.length} unlocked`)),
      guns,
      h(
        'div.ch-perk',
        h('b', `${gd.name} · evolves into ${gd.evoName}`),
        h('span', gd.gun!.blurb),
        h('span.mod-note', 'The gun you take into every run. Your Gun Mod (gear below) boosts whichever gun you carry.'),
      ),
      h('div.section-h', 'Couriers', h('span.reset', `${CHARACTERS.filter((c) => p.charUnlocked(c.id)).length}/${CHARACTERS.length} unlocked`)),
      roster,
      h('div.ch-perk', h('b', `${sel.name} · ${sel.role}`), h('span', sel.perk)),
      h(
        'div.loadout',
        h('div.col', left.map(slotBtn)),
        h('div.hero-view', hero),
        h('div.col', right.map(slotBtn)),
      ),
      h(
        'div.statline',
        h('span', h('small', 'ATK'), fmtNum(b.atk)),
        h('span', h('small', 'HP'), fmtNum(b.hp)),
        h('span', coin('power'), fmtNum(p.power())),
      ),
      h(
        'div.section-h',
        `Inventory (${items.length})`,
        h(
          'button.btn.small.cyan',
          {
            onclick: () => {
              const n = p.mergeAll();
              if (n) {
                audio.pickup('chest');
                haptic(30);
                toast(`Merged ${n} time${n > 1 ? 's' : ''}`, '#43ffa4');
              } else toast('Need 3 identical items to merge', '#8d97ab');
            },
          },
          'Merge all',
        ),
      ),
      h(
        'div.inv',
        items.map((it) => {
          const slot = GEAR[it.def].slot;
          const canMerge = p.mergeMates(it.uid).length >= MERGE_COUNT - 1;
          return h(
            'button.item',
            { onclick: () => this.itemSheet(it.uid), style: { borderColor: RARITY_COLORS[it.rarity] } },
            h('img', { src: gearIcon(slot, RARITY_COLORS[it.rarity], it.def), alt: GEAR[it.def].name }),
            p.isEquipped(it.uid) ? h('span.lv', `Lv${p.lvOf(it)}`) : null,
            p.isEquipped(it.uid) ? h('span.eq', 'E') : null,
            canMerge ? h('i.merge') : null,
            p.isUpgrade(it) ? h('i.up', { title: 'Better than what you have equipped', html: UP_ARROW }) : null,
          );
        }),
      ),
      h('div.help', 'Levels belong to the slot: anything you equip there uses the slot’s level, so swapping in better gear never loses your upgrades. Merge 3 identical items (same item + rarity) to raise rarity: higher rarity unlocks perks and a higher level cap.'),
    );
  }

  private pickForSlot(s: Slot) {
    const first = this.p.data.gear.find((g) => GEAR[g.def].slot === s);
    if (!first) {
      toast(`No ${SLOT_NAMES[s].toLowerCase()} yet — open supply crates`, '#8d97ab');
      return;
    }
    const best = this.p.data.gear.filter((g) => GEAR[g.def].slot === s).sort((a, b) => this.p.statOf(b) - this.p.statOf(a))[0];
    this.itemSheet(best.uid);
  }

  closeModal() {
    this.modal?.remove();
    this.modal = null;
    this.modalKey = '';
    if (this.bodyDirty) {
      this.bodyDirty = false;
      this.renderBody();
    }
  }

  private modalKey = '';
  /**
   * Close only when the dim backdrop itself is tapped. Without this, a button inside a modal
   * that opens another sheet (e.g. "Inspect" on a crate reveal) had its click bubble up to the old
   * backdrop and immediately close the sheet it had just opened.
   */
  private backdrop = (e: Event) => {
    if (e.target === e.currentTarget) this.closeModal();
  };
  private bodyDirty = false;

  /**
   * Show a sheet. Re-showing the same sheet (after an upgrade, a claim...) swaps its contents in
   * place: no fade, no re-blur, scroll kept. Re-creating the modal on every tap made the gear
   * screen flash and stall on phones.
   */
  private present(sheet: HTMLElement, key: string) {
    if (this.modal && this.modalKey === key) {
      const old = this.modal.querySelector('.sheet');
      const scrolls = old ? [old, ...Array.from(old.querySelectorAll('.ps-list, .map-list, .lb-list'))].map((e) => e.scrollTop) : [];
      this.modal.replaceChildren(sheet);
      [sheet, ...Array.from(sheet.querySelectorAll('.ps-list, .map-list, .lb-list'))].forEach((e, i) => (e.scrollTop = scrolls[i] ?? 0));
      return false;
    }
    this.closeModal();
    this.modal = h('div.modal', { onclick: this.backdrop }, sheet);
    this.modalKey = key;
    document.getElementById('ui')!.append(this.modal);
    return true;
  }

  itemSheet(uid: string) {
    const p = this.p;
    const it = p.item(uid);
    if (!it) return;
    const def = GEAR[it.def];
    const col = RARITY_COLORS[it.rarity];
    const cost = p.levelCostOf(it);
    const maxed = p.capped(it);
    const mates = p.mergeMates(uid).length;
    const eq = p.isEquipped(uid);
    const slotLv = p.slotLevel(def.slot);
    const curUid = p.data.equipped[def.slot];
    const cur = curUid && curUid !== uid ? p.item(curUid) : undefined;
    const diff = cur ? Math.round(p.statOf(it) - p.statOf(cur)) : 0;
    const sv = salvageValue(it);
    const rerender = () => this.itemSheet(uid);
    const sheet = h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation() },
      h(
        'div.top',
        h('img', { src: gearIcon(def.slot, col, it.def), alt: '', style: { border: `2px solid ${col}` } }),
        h(
          'div',
          h('div.rar', { style: { color: col } }, `${RARITIES[it.rarity]} ${SLOT_NAMES[def.slot]}`),
          h('div.nm', def.name),
          h('div.flav', def.flavor),
        ),
      ),
      h(
        'div',
        { style: { marginTop: '12px' } },
        h('div.kv', h('span', eq ? `${SLOT_NAMES[def.slot]} slot level` : `Level in your ${SLOT_NAMES[def.slot].toLowerCase()} slot`), h('b', `${p.lvOf(it)} / ${MAX_LEVEL[it.rarity]}`)),
        h(
          'div.kv',
          h('span', def.stat === 'atk' ? 'Attack' : 'Health'),
          h('b', `+${fmtNum(p.statOf(it))}`, cur && diff ? h('span', { style: { color: diff > 0 ? 'var(--green)' : 'var(--red)', marginLeft: '6px' } }, `${diff > 0 ? '▲ +' : '▼ '}${fmtNum(diff)} vs equipped`) : null),
        ),
        def.slot === 'weapon'
          ? h('div.help', { style: { textAlign: 'left', margin: '6px 0 0' } }, `Gun Mods fit any gun. This one boosts whichever gun you carry (now: ${WEAPONS[p.gun()].name}). Pick your gun under Your Gun.`)
          : null,
        slotLv > MAX_LEVEL[it.rarity] ? h('div.help', { style: { textAlign: 'left', margin: '4px 0 0' } }, `Your slot is Lv${slotLv}; ${RARITIES[it.rarity]} gear caps at ${MAX_LEVEL[it.rarity]}. Merge it to use the rest.`) : null,
      ),
      h(
        'div.perks',
        def.perks.map((pk, i) =>
          h(
            'div.perk' + (it.rarity >= i + 2 ? '' : '.off'),
            h('span.tier', { style: { color: RARITY_COLORS[i + 2] } }, RARITIES[i + 2]),
            pk.text,
          ),
        ),
      ),
      h(
        'div.row',
        h(
          'button.btn.primary',
          {
            disabled: !eq || maxed || !p.canLevel(it),
            onclick: () => {
              if (p.levelUp(uid)) {
                audio.levelUp();
                haptic(15);
                rerender();
              }
            },
          },
          !eq ? 'Equip to level' : maxed ? 'Max for rarity' : h('span', 'Level up slot ', coin('gold'), ` ${fmtNum(cost.gold)} `, coin('scrap'), ` ${cost.scrap}`),
        ),
        h(
          'button.btn.cyan',
          {
            disabled: mates < MERGE_COUNT - 1,
            onclick: () => {
              const r = p.merge(uid);
              if (r) {
                audio.pickup('chest');
                haptic(40);
                toast(`${def.name} → ${RARITIES[r.rarity]}!`, RARITY_COLORS[r.rarity]);
                rerender();
              }
            },
          },
          `Merge (${Math.min(mates, MERGE_COUNT - 1)}/${MERGE_COUNT - 1})`,
        ),
      ),
      h(
        'div.row',
        { style: { marginTop: '8px' } },
        h(
          'button.btn',
          {
            disabled: eq,
            onclick: () => {
              p.equip(uid);
              audio.click();
              rerender();
            },
          },
          eq ? 'Equipped' : 'Equip',
        ),
        h(
          'button.btn',
          {
            disabled: eq,
            onclick: () => {
              if (p.salvage(uid)) {
                toast(`Salvaged: +${sv.scrap} scrap${sv.gold ? `, +${fmtNum(sv.gold)} gold` : ''}`, '#9aa3b5');
                this.closeModal();
              }
            },
          },
          `Salvage (+${sv.scrap})`,
        ),
      ),
      h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => this.closeModal() }, 'Close'),
    );
    this.present(sheet, 'item:' + uid);
  }

  // ------------------------------------------------------------------ talents

  // ------------------------------------------------------------------ ascension

  /** A rewarded-ad button: plays the ad, then runs `grant` only if it was watched to the end. */
  private adButton(label: string, placement: Placement, grant: () => void) {
    const btn = h('button.btn.ad-btn', { style: { width: '100%', marginTop: '8px' } }, h('span.ad-play', '▶'), label) as HTMLButtonElement;
    btn.onclick = () => {
      btn.disabled = true;
      ads.showRewarded(placement).then((ok) => {
        btn.disabled = false;
        if (ok) grant();
      });
    };
    return btn;
  }

  private ascensionPanel() {
    const p = this.p;
    const d = p.data;
    const rank = p.rank();
    const a = d.asc;
    if (!rank && !p.canAscend()) {
      const pct = Math.min(1, d.unlocked / ASCEND_AT);
      return h(
        'div.asc-card.locked',
        h('div.asc-head', h('span.asc-badge', '✦'), h('div', h('b', 'Ascension'), h('small', `Clear Sector ${ASCEND_AT} to unlock`))),
        h('div.asc-bar', h('i', { style: { width: `${pct * 100}%` } })),
        h('div.help', { style: { textAlign: 'left', margin: '8px 0 0' } }, 'Restart the campaign stronger: keep all your gear, earn Signal Cores for permanent upgrades and better loot.'),
      );
    }
    return h(
      'div',
      h(
        'div.asc-card',
        h(
          'div.asc-head',
          h('span.asc-badge', rank ? romanRank(rank) : '✦'),
          h('div', h('b', rank ? `Ascension ${romanRank(rank)}` : 'Ascension'), h('small', rank ? `+${Math.round((rankRewardMul(rank) - 1) * 100)}% campaign rewards · infected +${Math.round((rankHpMul(rank) - 1) * 100)}% HP` : 'Ready: restart the campaign stronger')),
          h('div.asc-cores', h('b', a?.cores ?? 0), h('small', 'Cores')),
        ),
        adsOn() && p.ascendBonus()
          ? this.adButton(`${adWord()} · +${p.ascendBonus()} bonus cores`, 'ascend', () => {
              const n = p.claimAscendBonus();
              if (n) toast(`+${n} Signal Cores`, '#b18cff');
            })
          : null,
        p.canAscend()
          ? h('button.btn.primary', { style: { width: '100%', marginTop: '10px' }, onclick: () => this.ascendSheet() }, `Ascend to ${romanRank(rank + 1)} · +${p.coresOnAscend()} cores`)
          : h('div.help', { style: { textAlign: 'left', margin: '8px 0 0' } }, `Clear Sector ${ASCEND_AT} again to ascend to ${romanRank(rank + 1)}. Every star you earn adds cores.`),
      ),
      rank ? h('div.section-h', 'Signal Lab') : null,
      rank ? h('div.help', { style: { textAlign: 'left', marginBottom: '10px' } }, 'Permanent upgrades bought with Signal Cores. They never reset.') : null,
      rank
        ? LAB.map((perk) => {
            const lv = p.lab(perk.id);
            const maxed = lv >= perk.max;
            return h(
              'div.track',
              h('div.ti', { style: { color: perk.color } }, perk.icon),
              h('div', h('div.nm', `${perk.name} `, h('span', { style: { color: 'var(--dim)', fontSize: '12px' } }, `${lv}/${perk.max}`)), h('div.ds', lv ? perk.desc(lv) : `Next: ${perk.desc(1)}`)),
              h(
                'button.btn.small.primary',
                {
                  disabled: !p.canBuyLab(perk.id),
                  onclick: () => {
                    if (p.buyLab(perk.id)) {
                      audio.levelUp();
                      haptic(15);
                      toast(`${perk.name}: ${perk.desc(lv + 1)}`, perk.color);
                    }
                  },
                },
                maxed ? 'Max' : h('span', '✦ ', String(p.labCost(perk.id))),
              ),
            );
          })
        : null,
    );
  }

  /** 2× speed: one opt-in rewarded ad from the lobby = 30 minutes. Never offered mid-run. */
  speedSheet() {
    const p = this.p;
    const on = p.speedActive();
    const btn = h('button.btn.primary', { style: { width: '100%', marginTop: '14px' } }, h('span.ad-play', '▶'), on ? `${adWord()} · +30 minutes` : `${adWord()} · 30 minutes of 2×`);
    btn.onclick = () => {
      btn.setAttribute('disabled', '');
      ads.showRewarded('speed').then((ok) => {
        if (ok) {
          p.grantSpeed();
          audio.levelUp();
          toast(`2× speed on · ${p.speedLeftMin()} minutes`, '#ffd34d');
          this.closeModal();
        } else btn.removeAttribute('disabled');
      });
    };
    const sheet = h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation() },
      h('h2', { style: { fontSize: '22px', textAlign: 'center' } }, '2× Speed'),
      h('div.help', { style: { marginTop: 0 } }, on ? `Active: ${p.speedLeftMin()} minutes left. Tap the 2× button during a run to switch.` : 'Play runs at double speed: same rewards, half the time. Toggle it any time with the 2× button next to pause.'),
      h('div.help', 'One short ad = 30 minutes (stacks up to 2 hours). A run that starts with 2× keeps it to the end.'),
      p.speedLeftMin() >= 120 ? h('div.help', { style: { color: 'var(--gold)' } }, 'Maxed out: 2 hours banked.') : btn,
      h('button.btn', { style: { width: '100%', marginTop: '8px' }, onclick: () => this.closeModal() }, 'Close'),
    );
    this.present(sheet, 'speed');
  }

  /** Explain exactly what ascending resets, keeps and pays, then confirm. */
  ascendSheet(confirming = false) {
    const p = this.p;
    if (!p.canAscend()) return;
    const next = p.rank() + 1;
    const cores = p.coresOnAscend();
    const keys = ascendKeys(next);
    const row = (ico: string, text: string, cls = '') => h('div.asc-row' + cls, h('span', ico), h('span', text));
    const btn = h('button.btn.primary', { style: { width: '100%', marginTop: '14px' } }, confirming ? `Yes, ascend to ${romanRank(next)}` : `Ascend to ${romanRank(next)}`);
    btn.onclick = () => {
      if (!confirming) return this.ascendSheet(true);
      const r = p.ascend();
      if (!r) return;
      this.onAscended(r.rank, r.cores);
      audio.levelUp();
      haptic(60);
      this.sector = 0;
      this.mode = 'campaign';
      this.ascendedSheet(r.rank, r.cores, r.keys);
    };
    const sheet = h(
      'div.sheet.asc-sheet',
      { onclick: (e: Event) => e.stopPropagation() },
      h('div.asc-big', '✦'),
      h('h2', { style: { fontSize: '22px', textAlign: 'center' } }, `Ascension ${romanRank(next)}`),
      h('div.help', { style: { marginTop: 0 } }, 'Restart the campaign from Sector 1, stronger.'),
      h('div.asc-sub', 'You gain'),
      row('✦', `${cores} Signal Cores for permanent Signal Lab upgrades`, '.gain'),
      row('🔑', `${keys} crate keys right now`, '.gain'),
      row('◆', `+${Math.round((rankRewardMul(next) - 1) * 100)}% gold, scrap and XP from campaign runs`, '.gain'),
      row('★', next <= 2 ? 'Rarer gear from drops and crates' : 'Every sector chest can be claimed again', '.gain'),
      next <= 2 ? row('★', 'Every sector chest can be claimed again', '.gain') : null,
      h('div.asc-sub', 'You keep'),
      row('✓', 'All gear, gold, scrap, keys, talents and account level. Guns and couriers stay unlocked.', '.keep'),
      h('div.asc-sub', 'Resets'),
      row('↺', 'Sector progress, stars and best times', '.lose'),
      row('☠', `Infected get tougher: +${Math.round((rankHpMul(next) - 1) * 100)}% HP, +${Math.round((rankDmgMul(next) - 1) * 100)}% damage`, '.lose'),
      confirming ? h('div.help', { style: { color: 'var(--gold)' } }, 'This can’t be undone. Tap again to ascend.') : null,
      btn,
      h('button.btn', { style: { width: '100%', marginTop: '8px' }, onclick: () => this.closeModal() }, 'Not yet'),
    );
    this.present(sheet, 'ascend');
  }

  private ascendedSheet(rank: number, cores: number, keys: number) {
    const sheet = h(
      'div.sheet.asc-sheet',
      { onclick: (e: Event) => e.stopPropagation() },
      h('div.asc-big.glow', romanRank(rank)),
      h('h2', { style: { fontSize: '24px', textAlign: 'center' } }, `Ascension ${romanRank(rank)}`),
      h('div.help', { style: { marginTop: 0 } }, `+${cores} Signal Cores · +${keys} crate keys`),
      h('div.help', 'Spend your cores in the Signal Lab, then retake Sector 1. Your gear came with you.'),
      adsOn() && this.p.ascendBonus()
        ? this.adButton(`${adWord()} · +${this.p.ascendBonus()} bonus cores`, 'ascend', () => {
            const n = this.p.claimAscendBonus();
            if (n) toast(`+${n} Signal Cores`, '#b18cff');
            this.ascendedSheet(rank, cores + n, keys);
          })
        : null,
      h('button.btn.primary', { style: { width: '100%', marginTop: '14px' }, onclick: () => { this.closeModal(); this.setTab('talents'); } }, 'Open the Signal Lab'),
    );
    this.present(sheet, 'ascended');
  }

  private talentsTab() {
    const p = this.p;
    const d = p.data;
    const icons: Record<TrackId, string> = { atk: '✸', hp: '♥', def: '⛨', heal: '✚' };
    const colors: Record<TrackId, string> = { atk: '#ff7a1a', hp: '#ff3b5c', def: '#4da3ff', heal: '#43ffa4' };
    return h(
      'div',
      this.ascensionPanel(),
      h('div.section-h', `Account level ${d.accountLevel}`),
      h('div.help', { style: { textAlign: 'left', marginBottom: '10px' } }, 'Runs and the Signal Relay earn account XP. Each level raises talent caps and can unlock a milestone.'),
      p.trackInfo().map((t) =>
        h(
          'div.track',
          h('div.ti', { style: { color: colors[t.id] } }, icons[t.id]),
          h('div', h('div.nm', `${t.name} `, h('span', { style: { color: 'var(--dim)', fontSize: '12px' } }, `${t.level}/${t.cap}`)), h('div.ds', t.desc(t.level))),
          h(
            'button.btn.small.primary',
            {
              disabled: !p.canBuyTrack(t.id),
              onclick: () => {
                if (p.buyTrack(t.id)) {
                  audio.levelUp();
                  haptic(15);
                }
              },
            },
            t.level >= t.cap ? 'Capped' : h('span', coin('gold'), ' ', fmtNum(t.cost)),
          ),
        ),
      ),
      h('div.section-h', 'Milestones'),
      MILESTONES.map((m) =>
        h(
          'div.mile' + (d.accountLevel >= m.level ? '' : '.off'),
          h('div.ml', `LV${m.level}`),
          h('div', h('b', m.name), h('div', { style: { color: 'var(--dim)', fontSize: '12px' } }, m.desc)),
          d.accountLevel >= m.level ? h('span.ok', '✓') : null,
        ),
      ),
    );
  }

  // ------------------------------------------------------------------ supply

  private supplyTab() {
    const p = this.p;
    const d = p.data;
    const relay = p.relayPending();
    const rates = p.relayRates();
    const featured = this.shopOn ? offers(p, adsOn()).filter((o) => !o.owned && o.product.id !== 'supply' && (!NATIVE || priceOverride[o.product.id]))[0] : undefined;
    return h(
      'div',
      featured
        ? h(
            'button.shop-banner.' + featured.product.id,
            { onclick: () => this.shopSheet() },
            h('span.sb-ico', { html: icon('shop', 26) }),
            h('span.sb-txt', h('small', 'SHOP'), h('b', featured.product.name), h('span', featured.product.lines.slice(0, 2).join(' · '))),
            h('span.sb-price', price(featured.product)),
          )
        : null,
      h(
        'div.crate-card',
        h('div.section-h', { style: { justifyContent: 'center', margin: '0' } }, 'Supply Crate'),
        h('div.crate-art', h('div.l'), h('div.b'), h('div.s')),
        h('div.help', { style: { marginTop: 0, marginBottom: '10px' } }, 'One random piece of gear. Better odds than field drops.'),
        h(
          'button.btn.cyan',
          {
            disabled: d.keys <= 0,
            onclick: () => {
              const it = p.openCrate();
              if (it) {
                audio.pickup('chest');
                haptic(40);
                this.revealItem(it);
              }
            },
          },
          h('span', 'Open ', coin('key'), ` 1  (have ${d.keys})`),
        ),
        adsOn()
          ? h(
              'button.btn.ad-btn',
              {
                style: { marginTop: '8px' },
                disabled: p.adKeysLeft() <= 0,
                onclick: () =>
                  ads.showRewarded('key').then((ok) => {
                    if (ok && p.grantAdKey()) {
                      audio.pickup('chest');
                      toast('+1 crate key', '#5ef2ff');
                    }
                  }),
              },
              h('span.ad-play', '▶'),
              p.adKeysLeft() > 0 ? `${adWord()} · Free key (${p.adKeysLeft()} left today)` : 'Free keys: back tomorrow',
            )
          : null,
        adsOn()
          ? h('div.help', { style: { marginTop: '6px', textAlign: 'center' } }, p.adStreakToday() >= 3 ? 'Daily ad bonus paid · each view still adds Pass SP' : `Ads watched today: ${p.adStreakToday()}/3 · the third pays +1 key · every view adds +3 Pass SP`)
          : null,
        d.keys > 1
          ? h(
              'button.btn.primary',
              {
                style: { marginTop: '8px' },
                onclick: () => {
                  const items = p.openAllCrates();
                  if (items.length) {
                    audio.pickup('chest');
                    haptic(60);
                    this.revealMany(items);
                  }
                },
              },
              h('span', 'Open all ', coin('key'), ` ${d.keys}`),
            )
          : null,
      ),
      h(
        'div.crate-card',
        h('div.section-h', { style: { justifyContent: 'center', margin: '0' } }, 'Signal Relay'),
        h('div.help', { style: { marginTop: '6px' } }, `Earns while you're away · up to ${RELAY_CAP_H}h`),
        h('div.relay-meter', h('i', { style: { width: `${(relay.hours / RELAY_CAP_H) * 100}%` } })),
        h(
          'div',
          { style: { display: 'flex', gap: '14px', justifyContent: 'center', fontWeight: '700', margin: '6px 0 10px' } },
          h('span', coin('gold'), ' ', fmtNum(relay.gold)),
          h('span', coin('scrap'), ' ', relay.scrap),
          h('span', coin('xp'), ' ', relay.xp),
        ),
        h('div.help', { style: { marginTop: 0, marginBottom: '10px' } }, `${rates.goldPerH} gold/h · ${rates.scrapPerH} scrap/h — rates grow as you unlock sectors`),
        h(
          'button.btn.primary',
          {
            disabled: relay.gold < 1,
            onclick: () => {
              const r = p.claimRelay();
              this.onFeature('relay');
              audio.pickup('gold');
              toast(`+${fmtNum(r.gold)} gold, +${r.scrap} scrap`, '#ffd34d');
            },
          },
          'Claim',
        ),
        adsOn() && relay.gold >= 1
          ? this.adButton(`${adWord()} · Claim ×2 (+${fmtNum(relay.gold * 2)} gold)`, 'relay', () => {
              const r = p.claimRelay(Date.now(), 2);
              audio.pickup('gold');
              toast(`+${fmtNum(r.gold)} gold, +${r.scrap} scrap`, '#ffd34d');
            })
          : null,
      ),
      h(
        'div.crate-card',
        h('div.section-h', { style: { justifyContent: 'center', margin: '0' } }, 'Sign-in Calendar'),
        h('div.help', { style: { marginTop: '6px', marginBottom: '10px' } }, `Day ${(d.login.claimed % LOGIN_DAYS) + 1} of 7 · Day 7 is a guaranteed Rare item`),
        h('button.btn' + (p.dailyAvailable() ? '.primary' : ''), { onclick: () => this.calendar() }, p.dailyAvailable() ? 'Claim today' : 'View calendar'),
      ),
    );
  }

  /** Open the sign-in calendar automatically once per day, the first time the lobby is shown. */
  private autoCalendarFor = '';
  maybeCalendar() {
    const today = new Date().toDateString();
    if (this.autoCalendarFor === today || !this.p.dailyAvailable() || !this.p.data.seenIntro || this.p.data.stats.runs < 1) return;
    if (document.querySelector('#ui > .modal')) return;
    this.autoCalendarFor = today;
    this.calendar();
  }

  calendar() {
    const p = this.p;
    const lg = p.data.login;
    const today = lg.claimed % LOGIN_DAYS;
    const can = p.dailyAvailable();
    const cycleStart = lg.claimed - today; // claims before this 7-day page
    const tiles = Array.from({ length: LOGIN_DAYS }, (_, i) => {
      const r = loginReward(i, p.reach());
      const done = cycleStart + i < lg.claimed;
      const isToday = i === today && can;
      const big = i === LOGIN_DAYS - 1;
      return h(
        'div.cal-day' + (done ? '.done' : '') + (isToday ? '.today' : '') + (big ? '.big' : ''),
        h('small', `Day ${i + 1}`),
        h(
          'div.cal-rw',
          r.itemRarity !== undefined ? h('span.cal-item', { style: { borderColor: RARITY_COLORS[r.itemRarity], color: RARITY_COLORS[r.itemRarity] } }, '?') : null,
          r.gold ? h('span', coin('gold'), fmtNum(r.gold)) : null,
          r.scrap ? h('span', coin('scrap'), r.scrap) : null,
          r.keys ? h('span', coin('key'), r.keys) : null,
        ),
        big ? h('b.cal-tag', { style: { color: RARITY_COLORS[2] } }, 'RARE GEAR') : null,
        done ? h('i.cal-ok', '✓') : null,
      );
    });
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const left = Math.max(0, midnight.getTime() - Date.now());
    const claim = () => {
      const r = p.claimDaily();
      if (!r) return;
      this.onFeature('signin');
      audio.pickup('chest');
      haptic(40);
      if (r.item) this.revealItem(r.item);
      else {
        this.toastReward(r, '#5ef2ff');
        this.calendar();
      }
    };
    this.present(
      h(
        'div.sheet.cal',
        { onclick: (e: Event) => e.stopPropagation() },
        h('h2', 'Sign-in Calendar'),
        h('div.cal-sub', lg.streak > 1 ? `🔥 ${lg.streak}-day streak` : 'A reward every day you play', ' · missed days just wait for you'),
        h('div.cal-grid', tiles),
        h(
          'button.btn.big' + (can ? '.primary' : ''),
          { style: { width: '100%', marginTop: '12px' }, disabled: !can, onclick: claim },
          can ? `Claim Day ${today + 1}` : `Next reward in ${Math.floor(left / 3.6e6)}h ${Math.floor((left % 3.6e6) / 6e4)}m`,
        ),
        adsOn() && p.canDoubleDaily()
          ? this.adButton(`${adWord()} · Double today’s reward`, 'daily', () => {
              const r = p.doubleDaily();
              if (!r) return;
              audio.pickup('chest');
              this.toastReward(r, '#5ef2ff');
              this.calendar();
            })
          : null,
        h('button.btn.ghost', { style: { width: '100%', marginTop: '6px' }, onclick: () => this.closeModal() }, 'Close'),
      ),
      'cal',
    );
  }

  /** Results of "Open all": every item at once, best first, with the haul summarised. */
  revealMany(items: GearItem[]) {
    if (items.length === 1) return this.revealItem(items[0]);
    this.closeModal();
    const sorted = items.slice().sort((a, b) => b.rarity - a.rarity);
    const best = sorted[0];
    const counts = RARITIES.map((name, r) => [name, items.filter((i) => i.rarity === r).length] as const).filter(([, n]) => n > 0).reverse();
    const bc = RARITY_COLORS[best.rarity];
    const mergeable = this.p.data.gear.some((g) => this.p.mergeMates(g.uid).length >= MERGE_COUNT - 1);
    this.modal = h(
      'div.modal',
      { onclick: this.backdrop },
      h(
        'div.sheet.haul',
        { onclick: (e: Event) => e.stopPropagation() },
        h('h2', `${items.length} crates opened`),
        h('div.haul-sum', counts.map(([name, n]) => h('span', { style: { color: RARITY_COLORS[RARITIES.indexOf(name)] } }, `${n} ${name}`))),
        h(
          'button.haul-best',
          { style: { borderColor: bc, background: `radial-gradient(circle at 30% 50%, ${bc}33, transparent 70%)` }, onclick: () => this.itemSheet(best.uid) },
          h('img', { src: gearIcon(GEAR[best.def].slot, bc, best.def) }),
          h('div', h('small', { style: { color: bc } }, `BEST · ${RARITIES[best.rarity].toUpperCase()}`), h('b', GEAR[best.def].name)),
        ),
        h(
          'div.haul-grid',
          sorted.map((it, i) =>
            h(
              'button.item',
              { onclick: () => this.itemSheet(it.uid), style: { borderColor: RARITY_COLORS[it.rarity], animationDelay: `${Math.min(i, 30) * 35}ms` } },
              h('img', { src: gearIcon(GEAR[it.def].slot, RARITY_COLORS[it.rarity], it.def), alt: GEAR[it.def].name }),
            ),
          ),
        ),
        h(
          'div.row',
          { style: { marginTop: '10px' } },
          mergeable
            ? h(
                'button.btn.cyan',
                {
                  onclick: () => {
                    const n = this.p.mergeAll();
                    audio.pickup('chest');
                    haptic(30);
                    toast(n ? `Merged ${n} time${n > 1 ? 's' : ''}` : 'Nothing to merge', '#43ffa4');
                    this.closeModal();
                    this.setTab('armory');
                  },
                },
                'Merge all',
              )
            : h('button.btn', { onclick: () => (this.closeModal(), this.setTab('armory')) }, 'Armory'),
          h('button.btn.primary', { onclick: () => this.closeModal() }, 'Nice'),
        ),
      ),
    );
    document.getElementById('ui')!.append(this.modal);
  }

  revealItem(it: GearItem) {
    this.closeModal();
    const def = GEAR[it.def];
    const col = RARITY_COLORS[it.rarity];
    this.modal = h(
      'div.modal',
      { onclick: this.backdrop },
      h('div.chest-box', { style: { background: `radial-gradient(circle, ${col}88, transparent 70%)` } }, h('img', { src: gearIcon(def.slot, col, it.def), style: { width: '96px', height: '96px' } })),
      h('div.rar', { style: { color: col, fontWeight: '800', letterSpacing: '.14em' } }, RARITIES[it.rarity].toUpperCase()),
      h('h2', def.name),
      h('div.sub', def.flavor),
      h('div.actions', h('button.btn', { onclick: () => this.itemSheet(it.uid) }, 'Inspect'), h('button.btn.primary', { onclick: () => this.closeModal() }, 'Nice')),
    );
    document.getElementById('ui')!.append(this.modal);
  }
}
