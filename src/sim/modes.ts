import type { BossKind, EnemyKind, WeaponId } from './data';
import { Rng } from './math';

export type RunMode = 'campaign' | 'daily' | 'endless';

/** Run-wide rule changes. Campaign uses the defaults; Daily Challenge rolls one or two of these. */
export interface GameMods {
  mode: RunMode;
  spawn: number;
  enemyHp: number;
  enemySpeed: number;
  enemyDmg: number;
  xp: number;
  pickup: number;
  playerHp: number;
  playerDmg: number;
  extraWeapons: WeaponId[];
  startWeapon?: WeaponId;
  /** First-time Sector 1: waits for the first move, gentler spawns and hits, light regen. */
  tutorial?: boolean;
}

export const defaultMods = (mode: RunMode = 'campaign'): GameMods => ({
  mode,
  spawn: 1,
  enemyHp: 1,
  enemySpeed: 1,
  enemyDmg: 1,
  xp: 1,
  pickup: 1,
  playerHp: 1,
  playerDmg: 1,
  extraWeapons: [],
});

export interface Modifier {
  id: string;
  name: string;
  desc: string;
  apply: (m: GameMods) => void;
}

export const MODIFIERS: Modifier[] = [
  { id: 'swarm', name: 'Swarm', desc: '+60% infected, but they have 35% less health', apply: (m) => ((m.spawn *= 1.6), (m.enemyHp *= 0.65)) },
  { id: 'glass', name: 'Glass Cannon', desc: 'Half health, +60% damage', apply: (m) => ((m.playerHp *= 0.5), (m.playerDmg *= 1.6)) },
  { id: 'rush', name: 'Adrenaline', desc: 'Infected move 25% faster, +35% XP', apply: (m) => ((m.enemySpeed *= 1.25), (m.xp *= 1.35)) },
  { id: 'magnet', name: 'Magnetic Storm', desc: 'Huge pickup range, -15% XP', apply: (m) => ((m.pickup *= 3), (m.xp *= 0.85)) },
  { id: 'arsenal', name: 'Arsenal', desc: 'Start with two extra weapons', apply: (m) => m.extraWeapons.push('frag', 'arc') },
  { id: 'blade', name: 'Close Quarters', desc: 'Start with the Rift Cleaver instead of a pistol', apply: (m) => (m.startWeapon = 'cleaver') },
  { id: 'heavy', name: 'Heavy Hitters', desc: 'Infected hit 40% harder, +25% XP', apply: (m) => ((m.enemyDmg *= 1.4), (m.xp *= 1.25)) },
  { id: 'tank', name: 'Thick Skin', desc: 'Infected have +50% health, you have +30% damage', apply: (m) => ((m.enemyHp *= 1.5), (m.playerDmg *= 1.3)) },
];

/** Same seed for everyone on a given calendar day (local date), so family scores are comparable. */
export function dailySeed(d = new Date()) {
  const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  let s = 2166136261;
  for (const ch of key) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  return { key, seed: s };
}

export interface DailyChallenge {
  key: string;
  seed: number;
  mods: Modifier[];
  /** Difficulty template (fixed for everyone). */
  sector: number;
  midBoss: BossKind;
  finalBoss: BossKind;
}

export function dailyChallenge(d = new Date()): DailyChallenge {
  const { key, seed } = dailySeed(d);
  const rng = new Rng(seed);
  const pool = MODIFIERS.slice();
  const n = rng.chance(0.5) ? 2 : 1;
  const mods: Modifier[] = [];
  while (mods.length < n) {
    const m = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    // two weapon-start modifiers would conflict
    if (mods.some((x) => (x.id === 'blade' || x.id === 'arsenal') && (m.id === 'blade' || m.id === 'arsenal'))) continue;
    mods.push(m);
  }
  const bosses: BossKind[] = ['warden', 'hive', 'colossus'];
  const mid = bosses[rng.int(0, 2)];
  const fin = bosses.filter((b) => b !== mid)[rng.int(0, 1)];
  return { key, seed, mods, sector: 2, midBoss: mid, finalBoss: fin };
}

export function modsFor(ch: DailyChallenge): GameMods {
  const m = defaultMods('daily');
  for (const x of ch.mods) x.apply(m);
  return m;
}

/** Endless: bosses every 2:30 cycling through the roster; extra hordes every 1:00 after 5:00. */
export const ENDLESS_BOSS_EVERY = 150;
export const ENDLESS_HORDE_EVERY = 120; // mission time
export const ENDLESS_HORDE_KINDS: EnemyKind[] = ['shambler', 'runner', 'crawler', 'brute'];

/** Daily Challenge reward tiers by score. */
export const DAILY_TIERS: { score: number; name: string; color: string }[] = [
  { score: 20000, name: 'Bronze', color: '#d8925a' },
  { score: 50000, name: 'Silver', color: '#c9d4e4' },
  { score: 80000, name: 'Gold', color: '#ffd34d' },
];


// ---------------------------------------------------------------------------------------------
// Weekly Outbreak: a themed week-long event built from the Daily Challenge parts. Everyone gets the
// same modifier set and bosses for the week (local calendar week, Monday start), plays on the
// standard kit, and fills a 7-step reward track by playing. No leaderboard, no purchase needed.
// ---------------------------------------------------------------------------------------------

/** What the app can launch: the three sim modes plus the weekly event (which the sim runs as 'daily'). */
export type AppMode = RunMode | 'outbreak';

/** Monday-start ISO week id for a local date, e.g. "2026-W51". */
export function weekKey(d = new Date()): string {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  t.setDate(t.getDate() - ((t.getDay() + 6) % 7) + 3); // the Thursday of this week decides the ISO year
  const y = t.getFullYear();
  const jan4 = new Date(y, 0, 4);
  const week = 1 + Math.round(((t.getTime() - jan4.getTime()) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
}

export interface Outbreak {
  key: string;
  seed: number;
  name: string;
  mods: Modifier[];
  sector: number;
  midBoss: BossKind;
  finalBoss: BossKind;
}

const OUTBREAK_NAMES = ['Red Tide', 'Static Storm', 'Hollow Night', 'Iron Rain', 'Dead Air', 'Last Light', 'Black Ice', 'Burn Notice'];

export function outbreakWeek(d = new Date()): Outbreak {
  const key = weekKey(d);
  let s = 2166136261;
  for (const ch of 'outbreak:' + key) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rng = new Rng(s);
  const pool = MODIFIERS.slice();
  const mods: Modifier[] = [];
  while (mods.length < 2) {
    const m = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    if (mods.some((x) => (x.id === 'blade' || x.id === 'arsenal') && (m.id === 'blade' || m.id === 'arsenal'))) continue;
    mods.push(m);
  }
  const bosses: BossKind[] = ['warden', 'hive', 'colossus'];
  const mid = bosses[rng.int(0, 2)];
  const fin = bosses.filter((b) => b !== mid)[rng.int(0, 1)];
  return { key, seed: s, name: OUTBREAK_NAMES[rng.int(0, OUTBREAK_NAMES.length - 1)], mods, sector: 2, midBoss: mid, finalBoss: fin };
}

/** Same as modsFor(), but the sim sees an ordinary 'daily' run. */
export function outbreakMods(o: Outbreak): GameMods {
  const m = defaultMods('daily');
  for (const x of o.mods) x.apply(m);
  return m;
}

export interface OutbreakStep {
  pts: number;
  label: string;
  gold?: number;
  scrap?: number;
  keys?: number;
  sp?: number;
}

/** Points per run: 1 for surviving 2:00, 2 for reaching the mid boss (5:00), 3 for a win. */
export const outbreakPoints = (time: number, won: boolean) => (won ? 3 : time >= 300 ? 2 : time >= 120 ? 1 : 0);

/** The 7-step track (cumulative points). Roughly 6 to 7 solid runs reach the end. */
export const OUTBREAK_STEPS: OutbreakStep[] = [
  { pts: 1, label: '+400 gold', gold: 400 },
  { pts: 3, label: '+1 crate key', keys: 1 },
  { pts: 5, label: '+40 scrap', scrap: 40 },
  { pts: 8, label: '+1 key, +40 Pass SP', keys: 1, sp: 40 },
  { pts: 11, label: '+900 gold', gold: 900 },
  { pts: 14, label: '+2 crate keys', keys: 2 },
  { pts: 18, label: '3 keys, 1,500 gold, +100 Pass SP', keys: 3, gold: 1500, sp: 100 },
];
