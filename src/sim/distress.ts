import type { Game } from './game';
import { TAU } from './math';

const missions = ['Rescue', 'Field test', 'Ambush', 'Sentry', 'Supply'] as const;
type Phase = 'call' | 'defend' | 'return' | 'sentry' | 'done' | 'missed';
export const RING = 38;
export interface Distress {
  x: number;
  y: number;
  kind: typeof missions[number];
  phase: Phase;
  until: number;
  nextPulse: number;
}

// One optional detour in even campaign sectors. Ignoring a call consumes no combat RNG.
export function updateDistress(g: Game) {
  if (!g.allowDistress || g.mods.mode !== 'campaign' || g.chapter.index % 2 !== 1 || g.time < 35) return;
  if (!g.distress) {
    if (g.time >= 47 || g.boss) return;
    const kind = missions[((g.chapter.index - 1) / 2) % missions.length];
    const angle = g.moving ? Math.atan2(g.pvy, g.pvx) + 1.05 : -0.85;
    g.distress = { kind, x: g.px + Math.cos(angle) * 148, y: g.py + Math.sin(angle) * 148,
      phase: 'call', until: 47, nextPulse: 0 };
    g.fx.push({ t: 'radio', reply: false },
      { t: 'banner', text: 'DISTRESS SIGNAL', sub: 'Courier, do you copy? We’re still alive.', color: '#74faff' });
  }
  const d = g.distress;
  if (d.phase === 'done' || d.phase === 'missed') return;
  if (g.boss) {
    d.phase = d.phase === 'sentry' ? 'done' : 'missed';
    return;
  }
  const inside = Math.hypot(g.px - d.x, g.py - d.y) <= RING;
  if (d.phase === 'sentry') {
    if (g.time >= d.until) d.phase = 'done';
    else if (g.time >= d.nextPulse) {
      d.nextPulse = g.time + 0.4;
      const enemy = g.enemies.find(e => e.alive && Math.hypot(e.x - d.x, e.y - d.y) < 260);
      if (enemy) {
        g.src = 'sentry';
        g.fx.push({ t: 'arc', pts: [d.x, d.y, enemy.x, enemy.y], color: '#ffc94d' });
        g.damage(enemy, g.base.atk * 6);
      }
    }
    return;
  }
  if (d.phase === 'defend') {
    if (g.time < d.until) return;
    d.phase = 'return';
    d.until = g.time + 8;
    g.fx.push({ t: 'toast', text: 'Return to the ring for an EMP', color: '#74faff' });
  }
  if (g.time >= d.until) {
    d.phase = 'missed';
    return;
  }
  if (!inside) return;
  if (d.phase === 'call') {
    d.phase = 'defend';
    d.until = g.time + 6;
    const n = d.kind === 'Ambush' ? 16 : 10;
    for (let i = 0; i < n && g.enemies.length < 420; i++) {
      const a = TAU * i / n;
      g.spawnEnemyAt(i % 3 ? 'shambler' : 'runner', d.x + Math.cos(a) * 184, d.y + Math.sin(a) * 184, false);
    }
    g.fx.push({ t: 'toast', text: 'Hold out for 6s, then reach the ring', color: '#ffc94d' });
    return;
  }
  g.emp();
  d.phase = 'done';
  if (d.kind === 'Field test') {
    if (g.weapons.some(w => w.id === 'pistol' && !w.evolved)) g.previewTime = 8;
    else g.addPickup('magnet', d.x, d.y, 0);
  } else if (d.kind === 'Sentry') {
    d.phase = 'sentry';
    d.until = g.time + 12;
  } else if (d.kind === 'Supply') {
    g.addPickup('ration', d.x - 16, d.y, 0);
    g.addPickup('magnet', d.x + 16, d.y, 0);
  } else if (d.kind === 'Ambush') g.addPickup('chest', d.x, d.y, 0);
  g.fx.push({ t: 'radio', reply: true },
    { t: 'banner', text: 'SIGNAL RESTORED', sub: '“I hear you.”', color: '#43ffa4' });
}
