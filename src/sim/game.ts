import { Mutations, mutationSpeed, checkShell } from './mutations';
import { updateDistress, type Distress } from './distress';
import type { ChapterDef } from './chapters';
import {
  BOSSES,
  ELITE_TIMES,
  ENEMIES,
  HORDES,
  MAX_SKILL_LEVEL,
  MIDBOSS_TIME,
  PASSIVES,
  RUN_LENGTH,
  runLengthFor,
  starTimes,
  loadoutFor,
  type LoadoutRules,
  TIME_SCALE,
  XP_MUL,
  WEAPONS,
  enemyMix,
  hpScale,
  spawnRate,
  xpToNext,
  type BossKind,
  type EnemyKind,
  type PassiveId,
  type WeaponId,
} from './data';
import { Rng, TAU, dist2 } from './math';
import { buildOffers } from './offers';
import { SpatialHash } from './spatial';
import type {
  BaseStats,
  ChestResult,
  Enemy,
  EnemyShot,
  FxEvent,
  Offer,
  PassiveState,
  Pickup,
  PickupKind,
  Pool,
  Projectile,
  RunState,
  Telegraph,
  WeaponState,
} from './types';
import { updateWeapons, weaponStats } from './weapons';
import { updateBoss } from './bosses';
import { ENDLESS_BOSS_EVERY, ENDLESS_HORDE_EVERY, ENDLESS_HORDE_KINDS, defaultMods, type GameMods } from './modes';

export const DT = 1 / 60;
const MAX_ENEMIES = 420;
const MAX_GEMS = 320;

export interface RunResult {
  won: boolean;
  time: number;
  kills: number;
  gold: number;
  level: number;
  bossKills: number;
  eliteKills: number;
  evolutions?: number;
  elapsed?: number;
  bossLeft?: { name: string; percent: number };
  damage?: Record<string, number>;
  nextEvolution?: string;
  score?: number;
  mode?: 'campaign' | 'daily' | 'endless';
  /** Length of this run's timer (for star thresholds in the UI). */
  runLength?: number;
  /** What landed the final hit on a loss (enemy kind or boss attack), for the death tip. */
  killedBy?: string;
  /** The player left the run from the pause menu (not a death). Set by the app, not the sim. */
  retreated?: boolean;
  killedByBoss?: string;
}

/** Most ad rerolls a player can take in one run. */
export const AD_REROLL_MAX = 2;
/**
 * Boss HP in the Sector 1 training run (a first-timer's very first boss). 0.525 = the old 0.7 with a
 * quarter off: a sloppy beginner bot (stands still 40% of the time, ignores gems) went from winning
 * 61% to 86% of training runs (with the 1.5× pickup radius); a decent player still gets a ~17 s fight.
 */
export const TUTORIAL_BOSS_HP = 0.525;

export class Game {
  readonly rng: Rng;
  readonly chapter: ChapterDef;
  readonly base: BaseStats;

  state: RunState = 'play';
  time = 0;
  distress?: Distress;
  allowDistress = true;
  previewTime = 0;
  private previewUsed = false;
  private firstPick = true;
  bossStartedAt = 0;
  bossDurations: number[] = [];
  kills = 0;
  gold = 0;
  bossKills = 0;
  eliteKills = 0;

  // player
  px = 0;
  py = 0;
  pvx = 0;
  pvy = 0;
  hp: number;
  maxHp: number;
  level = 1;
  xp = 0;
  xpNeed = xpToNext(1);
  pendingLevels = 0;
  autoBonus = false;
  damageNumbers = true;
  rerolls: number;
  revives: number;
  aim = 0; // facing angle of player's gun
  /** Where the primary gun last fired, and how long the courier keeps aiming there (visual only). */
  gunAim = 0;
  gunAimT = 0;
  hurtT = 0;
  contactWindow = 0;
  moving = false;

  weapons: WeaponState[] = [];
  passives: PassiveState[] = [];
  offers: Offer[] = [];
  chest: ChestResult | null = null;
  pendingChests: boolean[] = []; // big?

  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  shots: EnemyShot[] = [];
  pools: Pool[] = [];
  telegraphs: Telegraph[] = [];
  pickups: Pickup[] = [];
  fx: FxEvent[] = [];

  grid = new SpatialHash(48);
  private nextId = 1;
  private spawnAcc = 0;
  private mutations = new Mutations();
  private hordeIdx = 0;
  private warnedHorde = -1;
  private eliteIdx = 0;
  private airdropT = 20;
  midBossSpawned = false;
  finalBossSpawned = false;
  boss: Enemy | null = null;
  cage: { x: number; y: number; r: number } | null = null;
  winT = -1;
  slowmo = 0;

  // view half-extents in world units (set by renderer; headless uses a phone-ish default)
  viewW = 210;
  viewH = 380;

  // derived stats (recomputed on change)
  dmgMul = 1;
  takenMul = 1;
  cdMul = 1;
  areaMul = 1;
  durMul = 1;
  projSpeedMul = 1;
  moveSpeed = 92;
  pickupR = 46;
  regen = 0;

  mods: GameMods;
  /** Slot counts and offer pool (smaller starter kit in Sectors 1-3). */
  loadout: LoadoutRules = loadoutFor(99, false);
  /** Real seconds until the final boss (2:00 in Sector 1, 5:00 elsewhere). */
  runLength = RUN_LENGTH;
  /** Revives used this run (stats). */
  revivesUsed = 0;
  /** Distance moved; in the tutorial nothing starts until the player has tried moving. */
  travel = 0;
  get waitingForMove() {
    return this.travel < 70;
  }
  /** Training run: start the world now (the player touched the screen, even without dragging). */
  startTraining() {
    if (this.mods.tutorial && this.waitingForMove) this.travel = 70;
  }
  /**
   * Pacing curve for later sectors: a softer opening (a level-1 build vs Act II stats used to end
   * runs at 1:30) paid back with a tougher final minute, so losses come late and feel close.
   * No effect on Sectors 1-3; full strength from Sector 11.
   */
  pace() {
    const k = Math.max(0, Math.min(1, (this.chapter.index - 2) / 8));
    if (k === 0) return 1;
    const t = this.time;
    const early = 1 - 0.32 * k * (1 - Math.min(1, t / 150));
    const late = 1 + 0.14 * k * Math.max(0, Math.min(1, (t - 180) / 60));
    return early * late;
  }

  /** Past 5:00 in Endless, toughness climbs on a curve so even maxed builds eventually fall (~10-15 min). */
  endlessRamp() {
    if (!this.endless || this.time <= RUN_LENGTH) return 1;
    const x = (this.time - RUN_LENGTH) / 240;
    return 1 + x * x;
  }
  get endless() {
    return this.mods.mode === 'endless';
  }
  private endlessBossT = MIDBOSS_TIME / TIME_SCALE + ENDLESS_BOSS_EVERY;
  private endlessHordeT = 0;
  private endlessBossIdx = 0;
  private endlessEliteT = 0;

  constructor(chapter: ChapterDef, base: BaseStats, seed = Date.now(), mods: GameMods = defaultMods()) {
    this.rng = new Rng(seed);
    this.chapter = chapter;
    this.mods = mods;
    this.runLength = mods.mode === 'campaign' ? runLengthFor(chapter.index) : RUN_LENGTH;
    this.loadout = loadoutFor(chapter.index, mods.mode === 'campaign');
    this.travel = mods.tutorial ? 0 : Infinity;
    // modifiers that change the player's kit are folded into a copy of the base stats
    base = { ...base, hp: Math.round(base.hp * mods.playerHp), atk: base.atk * mods.playerDmg, pickup: base.pickup * mods.pickup };
    if (mods.tutorial) {
      // training wheels: softer, slower hits and steady healing so early mistakes are survivable
      mods = { ...mods, enemyDmg: mods.enemyDmg * 0.55, enemySpeed: mods.enemySpeed * 0.9 };
      this.mods = mods;
      base.regen += 0.006;
      // a wider XP pull: first-timers stand still a lot and don't chase gems yet
      base.pickup *= 1.5;
    }
    if (mods.startWeapon) base.startWeapon = mods.startWeapon;
    this.base = base;
    this.maxHp = base.hp;
    this.hp = base.hp;
    this.rerolls = base.rerolls;
    this.revives = base.revives;
    this.addWeapon(base.startWeapon);
    for (const w of mods.extraWeapons) if (!this.weapons.some((x) => x.id === w)) this.addWeapon(w);
    if (base.bonusWeapon && !this.weapons.some((x) => x.id === base.bonusWeapon)) this.addWeapon(base.bonusWeapon);
    this.recalc();
    // Opening wave so the first second already has targets (empty screens kill first impressions).
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + this.rng.range(-0.2, 0.2);
      const d = 270 + this.rng.range(0, 80);
      this.spawnEnemyAt('shambler', Math.cos(a) * d, Math.sin(a) * d, false);
    }
    if (base.startLevels > 0) {
      this.pendingLevels += base.startLevels;
      this.openLevelUp();
    }
  }

  newId() {
    return this.nextId++;
  }

  // ------------------------------------------------------------------ stats

  passiveLevel(id: PassiveId) {
    return this.passives.find((p) => p.id === id)?.level ?? 0;
  }

  recalc() {
    const lv = (id: PassiveId) => this.passiveLevel(id);
    // Targeting Chip: +12% damage per level. The four gun partners give +8% to everything and
    // tune their own gun on top (see withPartner in weapons.ts).
    this.dmgMul = 1 + 0.12 * lv('chip') + 0.08 * (lv('extmag') + lv('injector') + lv('beltfeed') + lv('warhead'));
    this.takenMul = (1 - this.base.def) * (1 - 0.07 * lv('plating'));
    this.cdMul = 1 - 0.07 * lv('capacitor');
    this.areaMul = 1 + 0.1 * lv('fuel');
    this.durMul = 1 + 0.12 * lv('gel');
    this.projSpeedMul = 1 + 0.08 * lv('gel');
    this.moveSpeed = this.base.moveSpeed * (1 + 0.08 * lv('boots'));
    this.pickupR = this.base.pickup * (1 + 0.3 * lv('magnet'));
    const newMax = Math.round(this.base.hp * (1 + 0.12 * lv('medkit')));
    if (newMax > this.maxHp) this.hp += newMax - this.maxHp;
    this.maxHp = newMax;
    this.hp = Math.min(this.hp, this.maxHp);
    this.regen = this.base.regen + 0.0025 * lv('medkit');
  }

  addWeapon(id: WeaponId) {
    this.weapons.push({ id, level: 1, evolved: false, timer: 0.4, active: 0, angle: 0, sourceId: this.newId() });
  }

  /** Mission clock: drives pacing tables; runs TIME_SCALE× faster than real time. */
  get T() {
    // starts at real-time speed for a gentle opening, reaches full speed (TIME_SCALE×) by 1:00
    const t = this.time;
    const ramp = 60;
    if (t >= ramp) return t * TIME_SCALE;
    return t + ((TIME_SCALE - 1) * t * t) / ramp;
  }

  // ------------------------------------------------------------------ main update

  /** Advance one fixed step. mx,my is the movement intent (-1..1). */
  step(mx: number, my: number) {
    if (this.state !== 'play') return;
    if (this.mods.tutorial && this.waitingForMove) {
      // tutorial: the world holds still until the first steps
      const bx = this.px;
      const by = this.py;
      this.updatePlayer(DT, mx, my);
      this.travel += Math.hypot(this.px - bx, this.py - by);
      this.rebuildGrid();
      return;
    }
    let dt = DT;
    if (this.slowmo > 0) {
      this.slowmo -= DT;
      dt *= 0.3;
    }
    this.time += dt;
    if (this.previewTime > 0) {
      this.previewTime = Math.max(0, this.previewTime - dt);
      if (!this.previewTime) this.fx.push({ t: 'toast', text: 'Railstorm · Lv 5 pistol + chip + chest', color: '#5ef2ff' });
    }

    this.updatePlayer(dt, mx, my);
    this.director(dt);
    updateDistress(this);
    this.rebuildGrid();
    this.updateEnemies(dt);
    this.rebuildGrid();
    updateWeapons(this, dt);
    this.updateProjectiles(dt);
    this.updatePools(dt);
    this.updateShots(dt);
    this.updateTelegraphs(dt);
    this.updatePickups(dt);
    this.compact();
    this.milestones();

    if (this.hp <= 0) this.onDeath();
    if (this.winT > 0) {
      this.winT -= DT;
      if (this.winT <= 0) this.state = 'won';
    }
    if (this.state === 'play') {
      if (this.pendingChests.length) this.openChest(this.pendingChests.shift()!);
      else if (this.pendingLevels > 0) this.openLevelUp();
    }
  }

  private updatePlayer(dt: number, mx: number, my: number) {
    const m = Math.hypot(mx, my);
    if (m > 1) {
      mx /= m;
      my /= m;
    }
    this.moving = m > 0.05;
    const spd = this.moveSpeed;
    this.pvx = mx * spd;
    this.pvy = my * spd;
    this.px += this.pvx * dt;
    this.py += this.pvy * dt;
    if (this.cage) {
      const c = this.cage;
      const dx = this.px - c.x;
      const dy = this.py - c.y;
      const d = Math.hypot(dx, dy);
      const lim = c.r - 12;
      if (d > lim) {
        this.px = c.x + (dx / d) * lim;
        this.py = c.y + (dy / d) * lim;
      }
    }
    if (this.hurtT > 0) this.hurtT -= dt;
    if (this.regen > 0) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * this.regen * dt);
  }

  // ------------------------------------------------------------------ spawning / pacing

  private director(dt: number) {
    const t = this.T;
    const bossActive = !!this.boss;

    // Horde warnings 4s ahead, spawn on time.
    const h = HORDES[this.hordeIdx];
    if (h && !bossActive) {
      if (t >= h.t - 4 && this.warnedHorde < this.hordeIdx) {
        this.warnedHorde = this.hordeIdx;
        this.fx.push({ t: 'banner', text: 'HORDE INCOMING', sub: 'They heard the signal', color: '#ff3b5c' });
      }
      if (t >= h.t) {
        this.spawnHorde(h.kind, h.count, h.rings);
        this.hordeIdx++;
      }
    } else if (h && bossActive && t >= h.t) this.hordeIdx++; // skip hordes during bosses
    if (this.endless && !h && !bossActive) {
      // past the scripted table: a fresh horde every ENDLESS_HORDE_EVERY mission-seconds
      if (!this.endlessHordeT) this.endlessHordeT = Math.max(t, HORDES[HORDES.length - 1].t) + ENDLESS_HORDE_EVERY;
      if (t >= this.endlessHordeT) {
        const n = Math.floor(this.endlessHordeT / ENDLESS_HORDE_EVERY);
        const kind = ENDLESS_HORDE_KINDS[n % ENDLESS_HORDE_KINDS.length];
        this.fx.push({ t: 'banner', text: 'HORDE INCOMING', sub: 'The signal is getting louder', color: '#ff3b5c' });
        this.spawnHorde(kind, kind === 'brute' ? 16 : 60 + n * 2, 2);
        this.endlessHordeT += ENDLESS_HORDE_EVERY;
      }
    }

    // Leave time to use the training chest before the 2:00 boss.
    const trainingElite = this.mods.tutorial && this.eliteIdx === 0;
    let et: number | undefined = trainingElite ? 120 : ELITE_TIMES[this.eliteIdx];
    if (et === undefined && this.endless) et = this.endlessEliteT ||= ELITE_TIMES[ELITE_TIMES.length - 1] + 300;
    if (et !== undefined && t >= et) {
      this.eliteIdx++;
      if (this.endless && this.eliteIdx > ELITE_TIMES.length) this.endlessEliteT += 300;
      if (!bossActive) {
        const kinds: EnemyKind[] = ['brute', 'shambler', 'bloater'];
        this.spawnEnemy(trainingElite ? 'shambler' : this.rng.pick(kinds), true);
        this.fx.push({ t: 'banner', text: 'ELITE DETECTED', sub: 'Kill it for a supply chest', color: '#ffc94d' });
      }
    }

    if (!this.midBossSpawned && t >= MIDBOSS_TIME && this.time < this.runLength) {
      this.midBossSpawned = true;
      this.spawnBoss(this.chapter.midBoss, true);
    }
    if (this.endless) {
      // a boss every 2:30, cycling the roster; each one drops a big chest instead of ending the run
      if (this.midBossSpawned && !bossActive && this.time >= this.endlessBossT) {
        const kinds = [this.chapter.finalBoss, this.chapter.midBoss, 'broadcaster', 'colossus', 'warden', 'hive'] as const;
        this.spawnBoss(kinds[this.endlessBossIdx++ % kinds.length], true);
        this.endlessBossT += ENDLESS_BOSS_EVERY;
      }
    } else if (!this.finalBossSpawned && this.time >= this.runLength && !bossActive) {
      // If the mid-boss is still up at the final whistle, the final boss waits for it to fall:
      // two bosses at once shared one cage and one health bar, and killing either cleared both.
      this.finalBossSpawned = true;
      this.spawnBoss(this.chapter.finalBoss, false);
    }

    if (!bossActive && (this.time < this.runLength || this.endless)) {
      // tutorial run and the first two full sectors spawn thinner crowds (most first-timer deaths
      // were being swarmed in the opening minutes)
      const ramp = this.mods.mode === 'campaign' ? ([1, 0.7, 0.85][this.chapter.index] ?? 1) : 1;
      const tut = this.mods.tutorial ? (this.time < 120 ? 0.55 : 0.75) : ramp;
      this.spawnAcc += spawnRate(t) * this.mods.spawn * tut * dt;
      while (this.spawnAcc >= 1) {
        this.spawnAcc -= 1;
        if (this.enemies.length >= MAX_ENEMIES) break;
        let mix = enemyMix(t);
        if (this.mods.tutorial) {
          // ranged and heavy infected arrive later (and rarer) in the training run
          mix = mix.map(([k, w]) => [k, k === 'spitter' ? (t < 400 ? 0 : w * 0.5) : k === 'brute' ? (t < 340 ? 0 : w * 0.5) : w] as [EnemyKind, number]);
        }
        const i = this.rng.weighted(mix.map((m) => m[1]));
        const kind = mix[i][0];
        if (kind === 'crawler') {
          // crawlers come in packs
          const [x, y] = this.edgePoint();
          for (let k = 0; k < 5; k++) this.spawnEnemyAt(kind, x + this.rng.range(-20, 20), y + this.rng.range(-20, 20), false);
        } else this.mutations.promote(this, this.spawnEnemy(kind, false));
      }
    }

    // Airdrops on a timer — the fix for "rations never show up".
    this.airdropT -= dt;
    if (this.airdropT <= 0) {
      this.airdropT = 22;
      this.spawnAirdrop();
    }
  }

  /** A point just outside the camera, biased toward where the player is heading. */
  edgePoint(): [number, number] {
    let a: number;
    if (this.moving && this.rng.chance(0.55)) {
      a = Math.atan2(this.pvy, this.pvx) + this.rng.range(-1.1, 1.1);
    } else a = this.rng.range(0, TAU);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // distance to rectangle edge along direction + margin
    const tx = Math.abs(ca) > 1e-6 ? this.viewW / Math.abs(ca) : Infinity;
    const ty = Math.abs(sa) > 1e-6 ? this.viewH / Math.abs(sa) : Infinity;
    const d = Math.min(tx, ty) + 40;
    return [this.px + ca * d, this.py + sa * d];
  }

  spawnEnemy(kind: EnemyKind, elite: boolean) {
    const [x, y] = this.edgePoint();
    return this.spawnEnemyAt(kind, x, y, elite);
  }

  spawnEnemyAt(kind: EnemyKind, x: number, y: number, elite: boolean): Enemy {
    const d = ENEMIES[kind];
    const hpm = hpScale(this.T) * this.chapter.hpMul * this.mods.enemyHp * this.endlessRamp() * this.pace() * (elite ? 14 : 1);
    const e: Enemy = {
      id: this.newId(),
      kind,
      x,
      y,
      kx: 0,
      ky: 0,
      r: d.r * (elite ? 1.5 : 1),
      hp: d.hp * hpm,
      maxHp: d.hp * hpm,
      speed: d.speed * this.mods.enemySpeed * (elite ? 0.85 : 1) * this.rng.range(0.92, 1.08),
      dmg: d.dmg * this.chapter.dmgMul * this.mods.enemyDmg * this.pace() * (elite ? 1.5 : 1) * (1 + this.T / 750),
      xp: d.xp * (elite ? 20 : 1),
      mass: d.mass * (elite ? 4 : 1),
      elite,
      alive: true,
      flash: 0,
      slow: 0,
      contactCd: 0,
      anim: this.rng.range(0, TAU),
      face: 1,
      shootCd: this.rng.range(1, 2.5),
      hits: new Map(),
      burn: 0,
      state: 0,
      stateT: 0,
      aimA: 0,
      phase2: false,
    };
    this.enemies.push(e);
    return e;
  }

  private spawnHorde(kind: EnemyKind, count: number, rings: number) {
    // Rings close in from outside the view with a guaranteed gap so it's escapable, not a death
    // sentence. Horde members are a swarm to plow through: 65% HP. Both rings share one gap.
    const gapA = this.rng.range(0, TAU);
    for (let ring = 0; ring < rings; ring++) {
      const R = Math.max(this.viewW, this.viewH) + 30 + ring * 60;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        const diff = Math.abs(((a - gapA + Math.PI * 3) % TAU) - Math.PI);
        if (diff < 0.45) continue;
        if (this.enemies.length >= MAX_ENEMIES + 80) break;
        const e = this.spawnEnemyAt(kind, this.px + Math.cos(a) * R, this.py + Math.sin(a) * R, false);
        e.hp *= 0.65;
        e.maxHp *= 0.65;
      }
    }
  }

  private spawnBoss(kind: BossKind, mid: boolean) {
    const def = BOSSES[kind];
    // Clear the field (with XP) — boss fights are a clean set piece, like Survivor.io.
    for (const e of this.enemies) if (e.alive && e.kind !== 'boss') this.killEnemy(e, false);
    this.shots.length = 0;
    const cr = Math.min(this.viewW, this.viewH) * 0.95 + 20;
    this.cage = { x: this.px, y: this.py, r: Math.max(215, cr) };
    // A lingering mid-boss can delay the final spawn. Campaign stats stop at the whistle.
    const clock = this.mods.mode === 'campaign' && !mid ? Math.min(this.T, this.runLength * TIME_SCALE) : this.T;
    this.bossStartedAt = this.time;
    const hp = def.hp * this.chapter.hpMul * this.mods.enemyHp * this.endlessRamp() * hpScale(clock) * (mid ? 1.3 : 1.5) * 0.45 * (this.mods.tutorial ? TUTORIAL_BOSS_HP : 1);
    const b: Enemy = {
      id: this.newId(),
      kind: 'boss',
      boss: kind,
      x: this.px,
      y: this.py - this.cage.r * 0.6,
      kx: 0,
      ky: 0,
      r: def.r,
      hp,
      maxHp: hp,
      speed: def.speed,
      dmg: def.dmg * this.chapter.dmgMul * this.mods.enemyDmg * (1 + clock / 1200),
      xp: 60,
      mass: 40,
      elite: false,
      alive: true,
      flash: 0,
      slow: 0,
      contactCd: 0,
      anim: 0,
      face: 1,
      shootCd: 2,
      hits: new Map(),
      burn: 0,
      state: 0,
      stateT: 1.5,
      aimA: 0,
      phase2: false,
    };
    (b as any).mid = mid;
    this.enemies.push(b);
    this.boss = b;
    this.fx.push({ t: 'banner', text: def.name.toUpperCase(), sub: def.title, color: '#ff3b5c' });
    this.fx.push({ t: 'shake', amt: 10 });
  }

  private spawnAirdrop() {
    const lowHp = this.hp / this.maxHp < 0.4;
    let kind: PickupKind;
    if (lowHp) kind = 'ration';
    else kind = (['ration', 'magnet', 'emp'] as const)[this.rng.weighted([0.34, 0.38, 0.28])];
    const a = this.rng.range(0, TAU);
    const d = this.rng.range(90, Math.min(this.viewW, this.viewH) * 0.85);
    let x = this.px + Math.cos(a) * d;
    let y = this.py + Math.sin(a) * d;
    if (this.cage) {
      x = this.cage.x + (x - this.cage.x) * 0.6;
      y = this.cage.y + (y - this.cage.y) * 0.6;
    }
    const p = this.addPickup(kind, x, y, 0);
    p.drop = 1.2;
    this.fx.push({ t: 'airdrop', x, y });
  }

  // ------------------------------------------------------------------ enemies

  private rebuildGrid() {
    this.grid.clear();
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) if (es[i].alive) this.grid.insert(i, es[i].x, es[i].y);
  }

  private updateEnemies(dt: number) {
    const es = this.enemies;
    if (this.contactWindow > 0) this.contactWindow -= dt;
    const fw = this.weapons.find((w) => w.id === 'field');
    const fieldR = fw ? weaponStats(fw).area * this.areaMul : 0;
    const fieldDamp = fw ? (fw.evolved ? 0.4 : 0.25) : 0;
    const px = this.px;
    const py = this.py;
    const despawnR2 = Math.pow(Math.max(this.viewW, this.viewH) * 2.4, 2);
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.alive) continue;
      if (e.flash > 0) e.flash -= dt;
      if (e.burn > 0) e.burn -= dt;
      if (e.contactCd > 0) e.contactCd -= dt;

      if (e.kind === 'boss') {
        updateBoss(this, e, dt);
      } else {
        let dx = px - e.x;
        let dy = py - e.y;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d;
        dy /= d;
        let spd = e.speed * (1 - e.slow);
        if (e.haste && e.haste > 0) {
          spd *= 1.35;
          e.haste = Math.max(0, e.haste - dt);
        }
        if (e.mutation) spd *= mutationSpeed(this, e, d, dt);
        if (e.kind === 'spitter') {
          if (d < 165) spd = d < 120 ? -spd * 0.6 : 0;
          e.shootCd -= dt;
          if (e.shootCd <= 0 && d < 230) {
            e.shootCd = 2.4;
            const s = 150;
            this.shots.push({ x: e.x, y: e.y, vx: dx * s, vy: dy * s, r: 6, dmg: e.dmg * 1.3, life: 3, kind: 'acid', alive: true });
          }
        }
        e.x += dx * spd * dt;
        e.y += dy * spd * dt;
        if (Math.abs(dx) > 0.2) e.face = dx < 0 ? -1 : 1;
        e.anim += dt * (spd / 10 + 2);

        // Recycle enemies the player left far behind so the horde stays dense around you.
        if (dist2(e.x, e.y, px, py) > despawnR2 && !e.elite) {
          const [nx, ny] = this.edgePoint();
          e.x = nx;
          e.y = ny;
        }
      }
      e.slow = 0;

      // knockback
      if (e.kx || e.ky) {
        e.x += e.kx * dt;
        e.y += e.ky * dt;
        const f = Math.pow(0.0005, dt);
        e.kx *= f;
        e.ky *= f;
        if (Math.abs(e.kx) < 1 && Math.abs(e.ky) < 1) e.kx = e.ky = 0;
      }

      // separation (cheap): push away from neighbours
      if (e.kind !== 'boss') {
        this.grid.query(e.x, e.y, e.r * 2, (j) => {
          if (j === i) return;
          const o = es[j];
          if (!o.alive) return;
          const ddx = e.x - o.x;
          const ddy = e.y - o.y;
          const rr = e.r + o.r;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < rr * rr && d2 > 0.0001) {
            const dd = Math.sqrt(d2);
            const push = ((rr - dd) / dd) * 0.5 * (o.mass / (e.mass + o.mass)) * 1.6;
            e.x += ddx * push;
            e.y += ddy * push;
          }
        });
      }

      // contact damage (short shared window so a swarm can't land every hit on the same frame;
      // infected inside a Plasma Field hit softer, which is what lets melee builds stand their ground)
      const cr = e.r + 10;
      const d2p = dist2(e.x, e.y, px, py);
      if (e.contactCd <= 0 && this.contactWindow <= 0 && d2p < cr * cr) {
        e.contactCd = 0.6;
        this.contactWindow = 0.12;
        const damp = fieldR > 0 && d2p < fieldR * fieldR ? fieldDamp : 0;
        this.hurtPlayer(e.dmg * (1 - damp), e.kind === 'boss' ? 'boss-touch' : e.kind);
      }

      if (this.cage && e.kind !== 'boss') {
        // keep adds inside the cage
        const c = this.cage;
        const ddx = e.x - c.x;
        const ddy = e.y - c.y;
        const dd = Math.hypot(ddx, ddy);
        if (dd > c.r - e.r) {
          e.x = c.x + (ddx / dd) * (c.r - e.r);
          e.y = c.y + (ddy / dd) * (c.r - e.r);
        }
      }
    }
  }

  /** Damage taken by source (balance analytics only). */
  hurtBy: Record<string, number> = {};
  lastHurt = '';
  lastHurtBoss = '';

  hurtPlayer(raw: number, src = '?') {
    if (this.state !== 'play' || this.winT > 0) return;
    const amt = raw * this.takenMul;
    this.hp -= amt;
    this.hurtBy[src] = (this.hurtBy[src] ?? 0) + amt;
    this.lastHurt = src;
    this.lastHurtBoss = this.boss?.boss ?? '';
    this.hurtT = 0.25;
    this.fx.push({ t: 'playerHit', amt });
  }

  /** Deal damage to an enemy. Returns true if it died. */
  /** Which weapon the next damage() call is attributed to (for balance analytics). */
  src = 'other';
  /** Effective damage dealt per source (overkill excluded). */
  dmgBy: Record<string, number> = {};

  damage(e: Enemy, base: number, kbx = 0, kby = 0, kb = 0, color = '#ffffff'): boolean {
    if (!e.alive) return false;
    const crit = this.rng.chance(this.base.crit);
    const rear = e.exposed && (this.px - e.x) * Math.cos(e.aimA) + (this.py - e.y) * Math.sin(e.aimA) < 0;
    const armor = e.mutation?.strain === 'bone' && !e.mutation.broken ? 0.7 : 1;
    const v = armor * (rear ? 1.75 : 1) * base * this.dmgMul * (crit ? this.base.critMul : 1) * this.rng.range(0.9, 1.1);
    this.dmgBy[this.src] = (this.dmgBy[this.src] ?? 0) + Math.min(v, Math.max(0, e.hp));
    e.hp -= v;
    if (e.mutation && e.hp > 0) checkShell(this, e);
    e.flash = 0.09;
    if (kb > 0 && e.mass < 30) {
      // Critical impacts give a short, directional shove. Keep boss and heavy mass limits.
      const kk = kb * (crit ? 1.35 : 1) / e.mass;
      e.kx += kbx * kk;
      e.ky += kby * kk;
    }
    this.fx.push({ t: 'dmg', x: e.x, y: e.y - e.r, v, crit });
    this.fx.push({ t: 'hit', x: e.x, y: e.y, color });
    if (e.hp <= 0) {
      this.killEnemy(e, true);
      return true;
    }
    return false;
  }

  killEnemy(e: Enemy, counted: boolean) {
    if (!e.alive) return;
    e.alive = false;
    if (counted) {
      this.kills++;
      const ad = this.passiveLevel('adrenal');
      if (ad > 0 && this.hp > 0) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.0006 * ad * this.base.healMul);
    }
    this.fx.push({ t: 'death', x: e.x, y: e.y, kind: e.boss ?? e.kind, elite: e.elite, r: e.r });

    if (e.kind === 'boss') {
      this.bossKills++;
      this.bossDurations.push(this.time - this.bossStartedAt);
      // another boss still standing keeps the arena and the health bar
      const other = this.enemies.find((o) => o.alive && o.kind === 'boss' && o !== e) ?? null;
      this.boss = other;
      if (!other) this.cage = null;
      this.telegraphs.length = 0;
      this.shots.length = 0;
      this.fx.push({ t: 'bossDown', x: e.x, y: e.y });
      this.fx.push({ t: 'shake', amt: 16 });
      this.slowmo = 1.2;
      const mid = (e as any).mid as boolean;
      this.addPickup('gold', e.x + 20, e.y, Math.round(60 * this.chapter.goldMul));
      if (mid) {
        const c = this.addPickup('chest', e.x, e.y, 0);
        c.big = true;
        // gem fountain
        for (let k = 0; k < 14; k++) this.addPickup('xp', e.x + this.rng.range(-50, 50), e.y + this.rng.range(-50, 50), 5);
      } else {
        this.winT = 2.2;
      }
      return;
    }

    if (e.kind === 'bloater') {
      this.fx.push({ t: 'explode', x: e.x, y: e.y, r: 58, color: '#9dff4a' });
      if (dist2(e.x, e.y, this.px, this.py) < 58 * 58) this.hurtPlayer(e.dmg * 1.4, 'bloater-pop');
    }

    if (e.elite) {
      this.eliteKills++;
      this.addPickup('chest', e.x, e.y, 0);
      this.addPickup('gold', e.x + 12, e.y + 6, Math.round(15 * this.chapter.goldMul));
      return;
    }
    // drops
    this.addPickup('xp', e.x, e.y, e.xp);
    const r = this.rng.next();
    if (r < 0.016) this.addPickup('gold', e.x + 6, e.y, Math.max(1, Math.round(this.rng.range(1, 3) * this.chapter.goldMul)));
    else if (r < 0.019) this.addPickup('ration', e.x, e.y, 0);
  }

  // ------------------------------------------------------------------ projectiles

  addProjectile(p: Omit<Projectile, 'id' | 'alive'>): Projectile {
    const pr = { ...p, id: this.newId(), alive: true } as Projectile;
    this.projectiles.push(pr);
    return pr;
  }

  private updateProjectiles(dt: number) {
    const es = this.enemies;
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.life -= dt;
      p.spin += dt * 14;
      if (p.kind === 'shell' || p.kind === 'canister') {
        // lobbed: lerp from start to target over maxLife
        const k = 1 - Math.max(0, p.life) / p.maxLife;
        p.x = p.sx + (p.tx - p.sx) * k;
        p.y = p.sy + (p.ty - p.sy) * k;
        if (p.life <= 0) {
          p.alive = false;
          this.src = 'frag';
          if (p.kind === 'shell') this.explode(p.x, p.y, p.area, p.dmg, '#ff6a3d', p.evo);
          else this.pools.push({ x: p.x, y: p.y, r: p.area, life: p.extra, maxLife: p.extra, tick: 0, dmg: p.dmg, evo: p.evo });
        }
        continue;
      }
      if (p.kind === 'bomblet') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        if (p.life <= 0) {
          p.alive = false;
          this.src = p.extra ? 'bazooka' : 'frag';
          this.explode(p.x, p.y, p.area, p.dmg, '#ffb03d', false, p.extra ? 0 : 2.5);
        }
        continue;
      }
      if (p.kind === 'rocket') {
        // accelerates to full speed, bursts on the first infected it touches (or at end of flight)
        const sp = Math.hypot(p.vx, p.vy) || 1;
        const ns = Math.min(p.extra, sp + p.extra * 2.2 * dt);
        p.vx *= ns / sp;
        p.vy *= ns / sp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        let hit = p.life <= 0;
        if (!hit) {
          this.grid.query(p.x, p.y, p.r + 40, (j) => {
            const e = es[j];
            if (hit || !e.alive) return;
            if (dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) ** 2) hit = true;
          });
        }
        if (hit) {
          p.alive = false;
          this.src = 'bazooka';
          this.explode(p.x, p.y, p.area, p.dmg, '#ff4d3d', p.evo, 0, 3, 0.3);
        }
        continue;
      }
      if (p.kind === 'flame') {
        // puffs slow down and swell as they burn out
        const drag = Math.exp(-dt * 2.6);
        p.vx *= drag;
        p.vy *= drag;
        p.r = 6 + (p.area - 6) * Math.min(1, 1 - p.life / p.maxLife + 0.15);
      }
      if (p.kind === 'disc') {
        // out then home back to player
        const half = p.maxLife * 0.5;
        if (p.life < half) {
          const dx = this.px - p.x;
          const dy = this.py - p.y;
          const d = Math.hypot(dx, dy) || 1;
          const s = Math.hypot(p.vx, p.vy);
          p.vx += ((dx / d) * s - p.vx) * Math.min(1, dt * 7);
          p.vy += ((dy / d) * s - p.vy) * Math.min(1, dt * 7);
          if (d < 16) p.alive = false;
        }
        if (p.life < -2) p.alive = false;
      } else if (p.kind === 'drill') {
        // bounce on view edges
        const lx = this.px - this.viewW;
        const hx = this.px + this.viewW;
        const ly = this.py - this.viewH;
        const hy = this.py + this.viewH;
        if ((p.x < lx && p.vx < 0) || (p.x > hx && p.vx > 0)) p.vx = -p.vx;
        if ((p.y < ly && p.vy < 0) || (p.y > hy && p.vy > 0)) p.vy = -p.vy;
        if (p.life <= 0) p.alive = false;
      } else if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // collisions
      this.src = PROJ_SRC[p.kind];
      const pr = p.r;
      this.grid.query(p.x, p.y, pr + 40, (j) => {
        if (!p.alive) return;
        const e = es[j];
        if (!e.alive) return;
        const rr = pr + e.r;
        if (dist2(p.x, p.y, e.x, e.y) > rr * rr) return;
        const last = e.hits.get(p.id);
        if (last !== undefined && (p.hitCd === 0 || this.time - last < p.hitCd)) return;
        e.hits.set(p.id, this.time);
        const sp = Math.hypot(p.vx, p.vy) || 1;
        this.damage(e, p.dmg, p.vx / sp, p.vy / sp, KNOCK[p.kind] ?? 120, WEAPON_COLOR[p.kind]);
        if (p.kind === 'flame') e.burn = 0.5;
        if (p.kind === 'disc' && p.evo) {
          // gravity disc drags enemies along
          e.kx += p.vx * 0.5;
          e.ky += p.vy * 0.5;
        }
        if (p.pierce <= 0) p.alive = false;
        else if (p.pierce < 900) p.pierce--;
      });
    }
  }

  explode(x: number, y: number, r: number, dmg: number, color: string, cluster: boolean, shake = 2.5, bomblets = 5, bombletMul = 0.45) {
    this.fx.push({ t: 'explode', x, y, r, color });
    // a steady stream of rocket blasts shaking the camera made the courier look jittery
    if (shake) this.fx.push({ t: 'shake', amt: shake });
    const es = this.enemies;
    this.grid.query(x, y, r + 30, (j) => {
      const e = es[j];
      if (!e.alive) return;
      const rr = r + e.r;
      const d2 = dist2(x, y, e.x, e.y);
      if (d2 > rr * rr) return;
      const d = Math.sqrt(d2) || 1;
      this.damage(e, dmg, (e.x - x) / d, (e.y - y) / d, 160, color);
    });
    if (cluster) {
      for (let k = 0; k < bomblets; k++) {
        const a = (k / bomblets) * TAU + this.rng.range(-0.3, 0.3);
        const s = this.rng.range(140, 220);
        this.addProjectile({
          kind: 'bomblet', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: 4, dmg: dmg * bombletMul,
          life: 0.45, maxLife: 0.45, pierce: 0, hitCd: 0, tx: 0, ty: 0, sx: x, sy: y, area: r * 0.55, evo: false, spin: 0, extra: this.src === 'bazooka' ? 1 : 0,
        });
      }
    }
  }

  private updatePools(dt: number) {
    const es = this.enemies;
    this.src = 'napalm';
    for (const pl of this.pools) {
      pl.life -= dt;
      pl.tick -= dt;
      if (pl.tick <= 0) {
        pl.tick = 0.3;
        this.grid.query(pl.x, pl.y, pl.r + 20, (j) => {
          const e = es[j];
          if (!e.alive) return;
          const rr = pl.r + e.r * 0.5;
          if (dist2(pl.x, pl.y, e.x, e.y) > rr * rr) return;
          e.burn = 0.5;
          this.damage(e, pl.dmg, 0, 0, 0, '#ff9a1f');
        });
        if (pl.evo && pl.life > 0.5 && this.pools.length < 24 && this.rng.chance(0.04)) {
          // inferno grid: pools spread
          const a = this.rng.range(0, TAU);
          this.pools.push({ x: pl.x + Math.cos(a) * pl.r * 1.4, y: pl.y + Math.sin(a) * pl.r * 1.4, r: pl.r * 0.7, life: 1.8, maxLife: 1.8, tick: 0.15, dmg: pl.dmg, evo: false });
        }
      }
    }
    if (this.pools.length > 30) this.pools.splice(0, this.pools.length - 30);
  }

  private updateShots(dt: number) {
    for (const s of this.shots) {
      if (!s.alive) continue;
      if (s.home) {
        // seeker orb: turn toward the courier at a capped rate, speed unchanged
        const sp = Math.hypot(s.vx, s.vy);
        const cur = Math.atan2(s.vy, s.vx);
        const want = Math.atan2(this.py - s.y, this.px - s.x);
        const da = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
        const na = cur + Math.max(-s.home * dt, Math.min(s.home * dt, da));
        s.vx = Math.cos(na) * sp;
        s.vy = Math.sin(na) * sp;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) s.alive = false;
      const rr = s.r + 9;
      if (dist2(s.x, s.y, this.px, this.py) < rr * rr) {
        s.alive = false;
        this.hurtPlayer(s.dmg, this.boss ? 'boss-shot' : 'shot');
      }
    }
  }

  private updateTelegraphs(dt: number) {
    for (const tg of this.telegraphs) {
      if (tg.t > 0) {
        tg.t -= dt;
        if (tg.t <= 0) {
          if (tg.kind === 'circle') {
            this.fx.push({ t: 'explode', x: tg.x, y: tg.y, r: tg.r, color: '#ff3b5c' });
            this.fx.push({ t: 'shake', amt: 4 });
            if (dist2(tg.x, tg.y, this.px, this.py) < (tg.r + 8) ** 2) this.hurtPlayer(tg.dmg, 'boss-aoe');
            tg.active = -1;
          } else if (tg.active <= 0 && tg.sweep === 0) {
            // instant line strike (dmg 0 = purely a warning, e.g. Warden's charge lane)
            if (tg.dmg > 0 && this.inLine(tg)) this.hurtPlayer(tg.dmg, 'boss-line');
            this.fx.push({ t: 'shake', amt: 5 });
            tg.active = -1;
          }
        }
      } else if (tg.active > 0) {
        tg.active -= dt;
        tg.a += tg.sweep * dt;
        if (this.boss) {
          tg.x = this.boss.x;
          tg.y = this.boss.y;
        }
        (tg as any).tickT = ((tg as any).tickT ?? 0) - dt;
        if ((tg as any).tickT <= 0 && this.inLine(tg)) {
          (tg as any).tickT = 0.25;
          this.hurtPlayer(tg.dmg, 'boss-laser');
        }
        if (tg.active <= 0) tg.active = -1;
      }
    }
    this.telegraphs = this.telegraphs.filter((t) => t.active !== -1);
  }

  private inLine(tg: Telegraph) {
    const dx = this.px - tg.x;
    const dy = this.py - tg.y;
    const ca = Math.cos(tg.a);
    const sa = Math.sin(tg.a);
    const along = dx * ca + dy * sa;
    const perp = Math.abs(-dx * sa + dy * ca);
    return along > 0 && along < tg.len && perp < tg.r + 8;
  }

  // ------------------------------------------------------------------ pickups

  addPickup(kind: PickupKind, x: number, y: number, value: number): Pickup {
    const p: Pickup = { kind, x, y, value, pulled: false, vx: 0, vy: 0, alive: true, drop: 0, big: false };
    if (this.mods.tutorial && kind === 'chest') p.assistAt = this.time + 5;
    this.pickups.push(p);
    return p;
  }

  private updatePickups(dt: number) {
    const px = this.px;
    const py = this.py;
    const r2 = this.pickupR * this.pickupR;
    let gems = 0;
    for (const p of this.pickups) {
      if (!p.alive) continue;
      if (p.drop > 0) {
        p.drop -= dt;
        continue;
      }
      if (p.kind === 'xp') gems++;
      if (this.mods.tutorial && !p.pulled) {
        if (p.kind === 'xp' && this.level === 1 && this.time >= 9) p.pulled = true;
        if (p.assistAt !== undefined && this.time >= p.assistAt) p.pulled = true;
      }
      const d2 = dist2(p.x, p.y, px, py);
      if (!p.pulled && (p.kind === 'xp' || p.kind === 'gold') && d2 < r2) p.pulled = true;
      if (p.pulled) {
        // straight-line homing: always aimed at the courier (no sideways momentum, so nothing
        // orbits), accelerating from a gentle start so a magnet sweep reads as a rush inward
        const d = Math.sqrt(d2) || 1;
        const sp = Math.min(900, Math.hypot(p.vx, p.vy) + 1400 * dt);
        const step = Math.min(d, Math.max(sp, 180) * dt);
        p.vx = ((px - p.x) / d) * Math.max(sp, 180);
        p.vy = ((py - p.y) / d) * Math.max(sp, 180);
        p.x += ((px - p.x) / d) * step;
        p.y += ((py - p.y) / d) * step;
      }
      if (dist2(p.x, p.y, px, py) < 18 * 18) this.collect(p);
    }
    if (gems > MAX_GEMS) this.mergeGems();
  }

  private mergeGems() {
    // Fold the farthest gems into one big gem near the player to keep the entity count bounded.
    const gems = this.pickups.filter((p) => p.alive && p.kind === 'xp' && !p.pulled);
    gems.sort((a, b) => dist2(b.x, b.y, this.px, this.py) - dist2(a.x, a.y, this.px, this.py));
    const take = gems.slice(0, gems.length - MAX_GEMS + 60);
    let total = 0;
    for (const g of take) {
      total += g.value;
      g.alive = false;
    }
    if (total > 0) {
      const a = this.rng.range(0, TAU);
      this.addPickup('xp', this.px + Math.cos(a) * 120, this.py + Math.sin(a) * 120, total);
    }
  }

  private collect(p: Pickup) {
    p.alive = false;
    this.fx.push({ t: 'pickup', kind: p.kind, x: p.x, y: p.y });
    switch (p.kind) {
      case 'xp':
        this.gainXp(p.value);
        break;
      case 'gold':
        this.gold += p.value;
        break;
      case 'ration': {
        const amt = this.maxHp * 0.3 * this.base.healMul;
        this.hp = Math.min(this.maxHp, this.hp + amt);
        this.fx.push({ t: 'heal', amt });
        break;
      }
      case 'magnet':
        for (const q of this.pickups) if (q.alive && (q.kind === 'xp' || q.kind === 'gold')) q.pulled = true;
        break;
      case 'emp':
        this.emp();
        break;
      case 'chest':
        this.pendingChests.push(p.big);
        break;
    }
  }

  emp() {
    this.src = 'emp';
    this.fx.push({ t: 'emp', x: this.px, y: this.py });
    this.fx.push({ t: 'shake', amt: 12 });
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.abs(e.x - this.px) > this.viewW + 30 || Math.abs(e.y - this.py) > this.viewH + 30) continue;
      if (e.kind === 'boss') this.damage(e, e.maxHp * 0.06 / this.dmgMul);
      else if (e.elite) this.damage(e, e.maxHp * 0.5 / this.dmgMul);
      else this.killEnemy(e, true);
    }
    this.shots.length = 0;
  }

  gainXp(v: number) {
    this.xp += v * XP_MUL * this.mods.xp;
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed;
      this.level++;
      this.xpNeed = xpToNext(this.level);
      this.pendingLevels++;
    }
  }

  // ------------------------------------------------------------------ choices

  private openLevelUp(queued = false) {
    while (this.pendingLevels > 0) {
      this.pendingLevels--;
      this.offers = buildOffers(this.rng, this.weapons, this.passives, 3, this.loadout);
      if (!this.autoBonus || this.offers.some(o => o.type === 'weapon' || o.type === 'passive')) break;
      this.applyOffer({ type: this.hp < 0.7 * this.maxHp ? 'heal' : 'gold' });
      this.offers = [];
    }
    if (!this.offers.length) return;
    if (this.mods.tutorial && this.firstPick && this.weapons.length === 1 && this.weapons[0].id === 'pistol' && this.weapons[0].level === 1) {
      this.offers = (['pistol', 'blades', 'arc'] as const).map(id => ({
        type: 'weapon', id, level: id === 'pistol' ? 2 : 1, isNew: id !== 'pistol',
      }));
    }
    this.firstPick = false;
    this.state = 'levelup';
    if (!queued) this.fx.push({ t: 'levelup' });
  }

  reroll(): boolean {
    if (this.state !== 'levelup' || this.rerolls <= 0) return false;
    this.rerolls--;
    this.offers = buildOffers(this.rng, this.weapons, this.passives, 3, this.loadout);
    return true;
  }

  /** Rerolls bought with a rewarded ad this run (the app caps them at AD_REROLL_MAX). */
  adRerolls = 0;

  /** A free reroll paid for by watching an ad: same as reroll(), without spending one. */
  adReroll(): boolean {
    if (this.state !== 'levelup' || this.adRerolls >= AD_REROLL_MAX) return false;
    this.adRerolls++;
    this.offers = buildOffers(this.rng, this.weapons, this.passives, 3, this.loadout);
    return true;
  }

  choose(i: number) {
    if (this.state !== 'levelup') return;
    const o = this.offers[i];
    if (!o) return;
    this.applyOffer(o);
    this.offers = [];
    this.state = 'play';
    if (this.pendingLevels > 0) this.openLevelUp(true);
  }

  applyOffer(o: Offer) {
    switch (o.type) {
      case 'weapon': {
        const w = this.weapons.find((x) => x.id === o.id);
        if (w) w.level = Math.min(MAX_SKILL_LEVEL, w.level + 1);
        else this.addWeapon(o.id);
        break;
      }
      case 'passive': {
        const p = this.passives.find((x) => x.id === o.id);
        if (p) p.level = Math.min(MAX_SKILL_LEVEL, p.level + 1);
        else this.passives.push({ id: o.id, level: 1 });
        break;
      }
      case 'heal':
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3);
        break;
      case 'gold':
        this.gold += 40;
        break;
    }
    this.recalc();
  }

  evolvable(): WeaponId[] {
    return this.weapons
      .filter((w) => !w.evolved && w.level >= MAX_SKILL_LEVEL && this.passiveLevel(WEAPONS[w.id].partner) > 0)
      .map((w) => w.id);
  }

  private openChest(big: boolean) {
    const evos = this.evolvable();
    const res: ChestResult = { big, evolutions: [], upgrades: [] };
    // Chests always evolve when possible — no luck involved.
    if (evos.length) {
      const n = big ? Math.min(2, evos.length) : 1;
      for (let i = 0; i < n; i++) {
        const id = evos[i];
        const w = this.weapons.find((x) => x.id === id)!;
        w.evolved = true;
        w.timer = 0.2;
        res.evolutions.push(id);
        this.fx.push({ t: 'evolve', weapon: id });
      }
    }
    const ups = (big ? 3 : 1) - res.evolutions.length;
    for (let i = 0; i < ups; i++) {
      const offs = buildOffers(this.rng, this.weapons, this.passives, 1, this.loadout);
      const o = offs[0];
      this.applyOffer(o);
      res.upgrades.push(o);
    }
    if (this.mods.tutorial && !this.previewUsed && !res.evolutions.length && this.weapons.some(w => w.id === 'pistol' && !w.evolved)) {
      res.preview = true;
      this.previewUsed = true;
    }
    this.chest = res;
    this.state = 'chest';
  }

  closeChest() {
    if (this.state !== 'chest') return;
    if (this.chest?.preview) {
      this.previewTime = 8;
      const pistol = this.weapons.find(w => w.id === 'pistol');
      if (pistol) pistol.timer = 0;
      this.fx.push({ t: 'banner', text: 'RAILSTORM', sub: '8 second preview', color: '#5ef2ff' });
    }
    this.chest = null;
    this.state = 'play';
  }

  // ------------------------------------------------------------------ death

  /** One extra revive per run if the player watches a rewarded ad (only when ads are on). */
  adRevive = false;

  private onDeath() {
    if (this.revives > 0 || this.adRevive) {
      this.state = 'revive';
    } else {
      this.state = 'dead';
    }
  }

  revive(accept: boolean, viaAd = false) {
    if (this.state !== 'revive') return;
    if (accept && viaAd && this.adRevive) {
      this.adRevive = false;
      this.revives++;
    }
    if (accept && this.revives > 0) {
      this.revives--;
      this.revivesUsed++;
      this.hp = this.maxHp;
      this.state = 'play';
      this.emp();
      this.fx.push({ t: 'banner', text: 'SECOND WIND', sub: 'Signal restored', color: '#43ffa4' });
    } else this.state = 'dead';
  }

  result(): RunResult {
    const next = this.weapons.filter(w => !w.evolved).sort((a, b) => b.level - a.level)[0];
    const recipe = next && WEAPONS[next.id];
    return {
      elapsed: this.time,
      bossLeft: this.boss?.boss ? { name: BOSSES[this.boss.boss].name, percent: Math.max(1, Math.ceil(100 * this.boss.hp / this.boss.maxHp)) } : undefined,
      damage: { ...this.dmgBy },
      nextEvolution: recipe ? `${recipe.evoName} · ${recipe.name} Lv 5 + ${PASSIVES[recipe.partner].name} + chest` : undefined,
      won: this.state === 'won',
      time: this.endless ? this.time : Math.min(this.time, this.runLength),
      mode: this.mods.mode,
      runLength: this.runLength,
      kills: this.kills,
      gold: this.gold,
      level: this.level,
      bossKills: this.bossKills,
      eliteKills: this.eliteKills,
      evolutions: this.weapons.filter((w) => w.evolved).length,
      score: this.score(),
      killedBy: this.state === 'won' ? undefined : this.lastHurt,
      killedByBoss: this.state === 'won' ? undefined : this.lastHurtBoss,
    };
  }

  // ------------------------------------------------------------------ score + milestones

  /** Run score: everything the player did, so every run produces a number to beat. */
  score(): number {
    const t = this.endless ? this.time : Math.min(this.time, this.runLength);
    return Math.round(this.kills * 10 + t * 10 + this.eliteKills * 300 + this.bossKills * 1500 + (this.state === 'won' ? 5000 : 0));
  }

  private nextTimeMs = 0;
  private nextKillMs = 0;
  private get timeMs(): [number, string, string, boolean][] {
    const [s1, s2] = starTimes(this.runLength);
    const f = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
    const list: [number, string, string, boolean][] = [
      [60, '1:00 survived', '#5ef2ff', false],
      [s1, `★ STAR EARNED · ${f(s1)}`, '#ffd34d', true],
      [s2, `★ STAR EARNED · ${f(s2)}`, '#ffd34d', true],
      [this.runLength - 30, '30 SECONDS LEFT', '#43ffa4', true],
    ];
    return list.filter((_, i) => !(i === 0 && s1 <= 60)).sort((a, b) => a[0] - b[0]);
  }
  private static KILL_MS = [100, 500, 1000, 2500, 5000, 10000, 20000];

  /** Encouragement pops: time milestones (incl. star thresholds) and kill counts. */
  private milestones() {
    const tm = this.timeMs[this.nextTimeMs];
    if (tm && this.time >= tm[0]) {
      this.nextTimeMs++;
      // stars and the countdown only mean something in the campaign
      if (this.mods.mode === 'campaign' || tm[1].startsWith('1:00')) this.fx.push({ t: 'toast', text: tm[1], color: tm[2], big: tm[3] });
    }
    if (this.endless && this.time >= 120 && Math.floor(this.time / 60) !== Math.floor((this.time - DT) / 60)) {
      this.fx.push({ t: 'toast', text: `${Math.floor(this.time / 60)}:00 survived`, color: '#5ef2ff', big: true });
    }
    const km = Game.KILL_MS[this.nextKillMs];
    if (km && this.kills >= km) {
      this.nextKillMs++;
      this.fx.push({ t: 'toast', text: `${km.toLocaleString()} kills!`, color: '#ff7ae6' });
    }
  }

  // ------------------------------------------------------------------ housekeeping

  private compact() {
    if (this.enemies.some((e) => !e.alive)) this.enemies = this.enemies.filter((e) => e.alive);
    if (this.projectiles.length > 0 && this.projectiles.some((p) => !p.alive))
      this.projectiles = this.projectiles.filter((p) => p.alive);
    this.pools = this.pools.filter((p) => p.life > 0);
    if (this.shots.some((s) => !s.alive)) this.shots = this.shots.filter((s) => s.alive);
    if (this.pickups.some((p) => !p.alive)) this.pickups = this.pickups.filter((p) => p.alive);
    // prune stale hit records occasionally
    if ((this.time * 60) % 120 < 1) {
      for (const e of this.enemies) if (e.hits.size > 12) e.hits.clear();
    }
  }

  /** Readable skill summary for UI. */
  passiveNames() {
    return this.passives.map((p) => PASSIVES[p.id].name);
  }
}

/** Knockback per projectile kind (default 120). */
const KNOCK: Record<string, number> = { rail: 40, bullet: 60, slug: 140, flame: 12 };

const PROJ_SRC: Record<string, string> = {
  bullet: 'smg',
  slug: 'mg',
  flame: 'flamer',
  rocket: 'bazooka',
  bolt: 'pistol',
  rail: 'pistol',
  disc: 'disc',
  drill: 'drill',
  bomblet: 'frag',
  shell: 'frag',
  canister: 'napalm',
};

const WEAPON_COLOR: Record<string, string> = {
  bullet: '#ffd34d',
  slug: '#ffb02e',
  flame: '#ff7a1f',
  bolt: '#5ef2ff',
  rail: '#9ffcff',
  disc: '#ff4fd8',
  drill: '#ffe14d',
  bomblet: '#ffb03d',
  shell: '#ff6a3d',
  canister: '#ff9a1f',
};
