import type { Game } from './game';
import type { Enemy } from './types';
import { dist2 } from './math';

export type Strain = 'signal' | 'bone';
export const PULSE = '#ff39bf';
export const BONE = '#ffdb9c';
export const REACH = { signal: 105, bone: 41 };
export const WINDUP = { signal: 0.95, bone: 1.15 };
export const MAX_MUTANTS = 3;

export interface Mutation {
  strain: Strain;
  cooldown: number;
  windup: number;
  x: number;
  y: number;
  broken: boolean;
}

/** Scheduled upgrades of normal spawns. No extra actors or rolls on the simulation RNG. */
export class Mutations {
  next = 22;
  private count = 0;
  private shown = { signal: false, bone: false };

  promote(g: Game, e: Enemy) {
    if (
      g.time < this.next ||
      g.mods.tutorial ||
      g.boss ||
      e.elite ||
      (g.mods.mode === 'campaign' && g.chapter.index === 0) ||
      (e.kind !== 'runner' && e.kind !== 'shambler' && e.kind !== 'brute')
    )
      return;
    let active = 0;
    for (const other of g.enemies) if (other.alive && other.mutation) active++;
    if (active >= MAX_MUTANTS) {
      this.next = g.time + 1;
      return;
    }
    const strain = this.count++ % 2 === 0 ? 'signal' : 'bone';
    this.next = g.time + (g.time < 90 ? 17 : 12);
    mutate(e, strain);
    if (!this.shown[strain]) {
      this.shown[strain] = true;
      g.fx.push(
        strain === 'signal'
          ? { t: 'toast', text: 'Signal Rot · Kill it before the speed pulse', color: PULSE }
          : { t: 'toast', text: 'Bone Bloom · Dodge the ring or break its armor', color: BONE },
      );
    }
  }
}

export function mutate(e: Enemy, strain: Strain) {
  e.mutation = { strain, windup: 0, cooldown: 0, x: e.x, y: e.y, broken: false };
  e.maxHp *= e.kind === 'brute' ? 1.3 : e.kind === 'runner' ? 5 : 4;
  e.hp = e.maxHp;
  e.xp *= 2;
}

/** One cast belongs to one living enemy. Death, EMP and boss cleanup remove it automatically. */
export function mutationSpeed(g: Game, e: Enemy, distance: number, dt: number) {
  const m = e.mutation!;
  if (m.broken) return 1;
  const signal = m.strain === 'signal';
  if (m.windup <= 0) {
    m.cooldown -= dt;
    if (m.cooldown > 0 || distance > 145) return 1;
    m.windup = WINDUP[m.strain];
    // Bone Bloom locks a spot once. A signal pulse stays centered on its caster.
    m.x = g.px;
    m.y = g.py;
  }
  m.windup = Math.max(0, m.windup - dt);
  if (m.windup > 0) return 0;
  m.cooldown = signal ? 6 : 7;
  if (signal) {
    let left = 6;
    for (const o of g.enemies) {
      if (!o.alive || o.kind === 'boss' || o.elite || o.mutation || dist2(e.x, e.y, o.x, o.y) > REACH.signal ** 2)
        continue;
      o.haste = 2.25;
      if (--left === 0) break;
    }
    g.fx.push({ t: 'explode', x: e.x, y: e.y, r: REACH.signal, color: PULSE });
  } else {
    g.fx.push({ t: 'explode', x: m.x, y: m.y, r: REACH.bone, color: BONE });
    if (dist2(g.px, g.py, m.x, m.y) < REACH.bone ** 2) g.hurtPlayer(e.dmg, 'bone-bloom');
  }
  return 1;
}

export function checkShell(g: Game, e: Enemy) {
  const m = e.mutation;
  if (m?.strain !== 'bone' || m.broken || e.hp > e.maxHp * 0.65) return;
  m.broken = true;
  m.windup = 0;
  g.fx.push({ t: 'explode', x: e.x, y: e.y, r: e.r * 1.8, color: BONE });
}
