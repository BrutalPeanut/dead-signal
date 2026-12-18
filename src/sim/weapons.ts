import { WEAPONS, type WeaponLevel } from './data';
import type { Game } from './game';
import { TAU, dist2 } from './math';
import type { Enemy, Projectile, WeaponState } from './types';

export function weaponStats(w: WeaponState): WeaponLevel {
  const d = WEAPONS[w.id];
  return w.evolved ? d.evo : d.levels[Math.min(d.levels.length, w.level) - 1];
}

/** Blade positions are needed by both sim (collision) and renderer (drawing). */
export function bladePositions(g: Game, w: WeaponState, out: number[] = []): number[] {
  const s = weaponStats(w);
  const r = s.area * g.areaMul;
  out.length = 0;
  for (let k = 0; k < s.count; k++) {
    const a = w.angle + (k / s.count) * TAU;
    out.push(g.px + Math.cos(a) * r, g.py + Math.sin(a) * r);
  }
  return out;
}

export function bladesActive(_w: WeaponState) {
  return true;
}

type ProjInit = Partial<Projectile> & Pick<Projectile, 'kind' | 'x' | 'y' | 'dmg'>;

function fire(g: Game, p: ProjInit) {
  return g.addProjectile({
    vx: 0,
    vy: 0,
    r: 5,
    life: 1,
    maxLife: p.life ?? 1,
    pierce: 0,
    hitCd: 0,
    tx: 0,
    ty: 0,
    sx: p.x,
    sy: p.y,
    area: 0,
    evo: false,
    spin: 0,
    extra: 0,
    ...p,
  });
}

/** Enemies within the visible area (plus margin), sorted by distance when requested. */
function visibleEnemies(g: Game, margin = 20): Enemy[] {
  const out: Enemy[] = [];
  const hw = g.viewW + margin;
  const hh = g.viewH + margin;
  for (const e of g.enemies) {
    if (!e.alive) continue;
    if (Math.abs(e.x - g.px) < hw && Math.abs(e.y - g.py) < hh) out.push(e);
  }
  return out;
}

/**
 * Gun "focus": while the gun is already firing, a target behind the current aim counts as up to
 * (1+FOCUS)× farther (in squared distance), so near-ties go to whatever is in front instead of the gun
 * whipping between sides every shot. A clearly closer threat behind still wins.
 */
const FOCUS = 1;
function focusMul(g: Game, e: Enemy, focus: boolean) {
  if (!focus || g.gunAimT <= 0) return 1;
  const c = Math.cos(Math.atan2(e.y - g.py, e.x - g.px) - g.gunAim);
  return 1 + FOCUS * (1 - c) * 0.5;
}

function nearest(g: Game, list: Enemy[], n: number, focus = false): Enemy[] {
  if (list.length <= n && !focus) return list.slice().sort((a, b) => dist2(a.x, a.y, g.px, g.py) - dist2(b.x, b.y, g.px, g.py));
  // partial selection: fine for n ≤ 6
  const res: Enemy[] = [];
  const used = new Set<Enemy>();
  for (let k = 0; k < n; k++) {
    let best: Enemy | null = null;
    let bd = Infinity;
    for (const e of list) {
      if (used.has(e)) continue;
      // bosses pull focus so single-target weapons don't waste time on adds
      const d = dist2(e.x, e.y, g.px, g.py) * (e.kind === 'boss' ? 0.4 : 1) * focusMul(g, e, focus);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    if (!best) break;
    used.add(best);
    res.push(best);
  }
  return res;
}

/**
 * Gun synergies: each primary gun's partner upgrade tunes that gun (on top of a small damage
 * bonus to everything, applied in Game.recalc). Per partner level:
 *  - Extended Mag → SMG fires 6% faster with 4% faster rounds
 *  - Fuel Injector → Flamethrower reaches ~9% further and burns 7% hotter
 *  - Belt Feed → Machine Gun rounds hit 7% harder, +1 pierce at Lv2 and again at Lv4
 *  - Warhead Core → Bazooka blasts ~1% wider and 4% harder
 */
export function withPartner(g: Game, w: WeaponState, s: WeaponLevel): WeaponLevel {
  const d = WEAPONS[w.id];
  if (!d.gun || w.id === 'pistol') return s;
  const lv = g.passiveLevel(d.partner);
  if (!lv) return s;
  const t = { ...s };
  switch (w.id) {
    case 'smg':
      t.cd *= 1 - 0.06 * lv;
      t.speed *= 1 + 0.04 * lv;
      break;
    case 'flamer':
      t.speed *= 1 + 0.06 * lv;
      t.dur *= 1 + 0.03 * lv;
      t.dmg *= 1 + 0.07 * lv;
      break;
    case 'mg':
      t.dmg *= 1 + 0.07 * lv;
      t.pierce += lv >= 4 ? 2 : lv >= 2 ? 1 : 0;
      break;
    case 'bazooka':
      // radius grows the hit area quadratically, so keep it gentle
      t.area *= 1 + 0.012 * lv;
      t.dmg *= 1 + 0.04 * lv;
      break;
  }
  return t;
}

/** The gun fired toward `a`: hold the aim pose until just after the next shot is due. */
function aimGun(g: Game, a: number, cd: number) {
  g.gunAim = a;
  g.gunAimT = Math.min(1.6, cd * g.cdMul + 0.25);
}

export function updateWeapons(g: Game, dt: number) {
  const atk = g.base.atk;
  g.gunAimT = Math.max(0, g.gunAimT - dt);
  for (const w of g.weapons) {
    // Preview changes firing only. Offers, chest eligibility and progress use the original weapon.
    const preview = w.id === 'pistol' && g.previewTime > 0;
    const s = withPartner(g, w, preview ? WEAPONS.pistol.evo : weaponStats(w));
    const dmg = s.dmg * atk;
    g.src = w.id;
    switch (w.id) {
      case 'pistol': {
        w.timer -= dt;
        if (w.timer > 0) break;
        const vis = visibleEnemies(g, 30);
        if (!vis.length) {
          w.timer = 0.1;
          break;
        }
        w.timer = s.cd * g.cdMul;
        const targets = nearest(g, vis, s.count, true);
        const sp = s.speed * g.projSpeedMul;
        for (let k = 0; k < s.count; k++) {
          const t = targets[k % targets.length];
          let a = Math.atan2(t.y - g.py, t.x - g.px);
          if (k >= targets.length) a += (k - targets.length + 1) * 0.12 * (k % 2 ? 1 : -1);
          if (k === 0) {
            g.aim = a;
            aimGun(g, a, s.cd);
          }
          fire(g, {
            kind: w.evolved || preview ? 'rail' : 'bolt',
            x: g.px + Math.cos(a) * 14,
            y: g.py + Math.sin(a) * 14,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            r: s.area,
            dmg,
            life: s.dur,
            maxLife: s.dur,
            pierce: s.pierce,
            evo: w.evolved || preview,
          });
        }
        g.fx.push({ t: 'shoot', weapon: 'pistol' });
        break;
      }

      case 'smg':
      case 'mg': {
        // automatic fire: a burst of `count` rounds at the nearest, with random spread
        w.timer -= dt;
        if (w.timer > 0) break;
        const vis = visibleEnemies(g, 30);
        if (!vis.length) {
          w.timer = 0.1;
          break;
        }
        w.timer = s.cd * g.cdMul;
        const t = nearest(g, vis, 1, true)[0];
        const base = Math.atan2(t.y - g.py, t.x - g.px);
        g.aim = base;
        aimGun(g, base, s.cd);
        const sp = s.speed * g.projSpeedMul;
        for (let k = 0; k < s.count; k++) {
          const a = base + g.rng.range(-s.extra, s.extra);
          fire(g, {
            kind: w.id === 'mg' ? 'slug' : 'bullet',
            x: g.px + Math.cos(a) * 16,
            y: g.py + Math.sin(a) * 16,
            vx: Math.cos(a) * sp * (1 - k * 0.04),
            vy: Math.sin(a) * sp * (1 - k * 0.04),
            r: s.area,
            dmg,
            life: s.dur,
            maxLife: s.dur,
            pierce: s.pierce,
            evo: w.evolved,
          });
        }
        g.fx.push({ t: 'shoot', weapon: w.id });
        break;
      }

      case 'flamer': {
        // a jet of short-lived flames into a cone toward the nearest infected in reach
        w.timer -= dt;
        if (w.timer > 0) break;
        const reach = s.speed * s.dur * 0.75 * g.projSpeedMul + 30;
        const vis = visibleEnemies(g, 0);
        const t = vis.length ? nearest(g, vis, 1, true)[0] : null;
        if (!t || dist2(t.x, t.y, g.px, g.py) > (reach + t.r) ** 2) {
          w.timer = 0.08;
          w.active = 0;
          break;
        }
        w.timer = s.cd * g.cdMul;
        // the nozzle swings toward the target rather than snapping, so the cone sweeps
        const want = Math.atan2(t.y - g.py, t.x - g.px);
        if (w.active <= 0) w.angle = want;
        else w.angle += Math.atan2(Math.sin(want - w.angle), Math.cos(want - w.angle)) * 0.5;
        w.active = 0.3;
        g.aim = w.angle;
        aimGun(g, w.angle, s.cd);
        const sp = s.speed * g.projSpeedMul;
        for (let k = 0; k < s.count; k++) {
          const a = w.angle + g.rng.range(-s.extra, s.extra);
          const v = sp * g.rng.range(0.85, 1.1);
          fire(g, {
            kind: 'flame',
            x: g.px + Math.cos(a) * 18,
            y: g.py + Math.sin(a) * 18,
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v,
            r: 6,
            area: s.area * g.areaMul,
            dmg,
            life: s.dur * g.durMul,
            maxLife: s.dur * g.durMul,
            pierce: 999,
            evo: w.evolved,
          });
        }
        g.fx.push({ t: 'shoot', weapon: 'flamer' });
        break;
      }

      case 'bazooka': {
        w.timer -= dt;
        if (w.timer > 0) break;
        const vis = visibleEnemies(g, 0);
        if (!vis.length) {
          w.timer = 0.15;
          break;
        }
        w.timer = s.cd * g.cdMul;
        const targets = nearest(g, vis, s.count, true);
        const sp = s.speed * g.projSpeedMul;
        for (let k = 0; k < s.count; k++) {
          const t = targets[k % targets.length];
          const a = Math.atan2(t.y - g.py, t.x - g.px) + (k >= targets.length ? (k % 2 ? 0.18 : -0.18) : 0);
          if (k === 0) {
            g.aim = a;
            aimGun(g, a, s.cd);
          }
          fire(g, {
            kind: 'rocket',
            x: g.px + Math.cos(a) * 18,
            y: g.py + Math.sin(a) * 18,
            vx: Math.cos(a) * sp * 0.55,
            vy: Math.sin(a) * sp * 0.55,
            r: 6,
            area: s.area * g.areaMul,
            dmg,
            life: s.dur,
            maxLife: s.dur,
            extra: sp,
            evo: w.evolved,
          });
        }
        g.fx.push({ t: 'shoot', weapon: 'bazooka' });
        break;
      }

      case 'blades': {
        // Blades are always on: downtime is what made melee builds collapse under swarms.
        w.angle += s.speed * dt;
        const pos = bladePositions(g, w, scratch);
        const br = 16 * (w.evolved ? 1.3 : 1) * Math.sqrt(g.areaMul);
        for (let k = 0; k < pos.length; k += 2) {
          const bx = pos[k];
          const by = pos[k + 1];
          g.grid.query(bx, by, br + 40, (j) => {
            const e = g.enemies[j];
            if (!e.alive) return;
            const rr = br + e.r;
            if (dist2(bx, by, e.x, e.y) > rr * rr) return;
            const last = e.hits.get(w.sourceId);
            if (last !== undefined && g.time - last < 0.35) return;
            e.hits.set(w.sourceId, g.time);
            const dx = e.x - g.px;
            const dy = e.y - g.py;
            const d = Math.hypot(dx, dy) || 1;
            g.damage(e, dmg, dx / d, dy / d, 220, '#ffb84d');
          });
        }
        break;
      }

      case 'arc': {
        w.timer -= dt;
        if (w.timer > 0) break;
        const vis = visibleEnemies(g, 0);
        if (!vis.length) {
          w.timer = 0.15;
          break;
        }
        w.timer = s.cd * g.cdMul;
        const area = s.area * g.areaMul;
        for (let k = 0; k < s.count; k++) {
          let t = g.rng.pick(vis);
          if (g.boss && k === 0) t = g.boss;
          const hitSet = new Set<Enemy>();
          const pts = [t.x + g.rng.range(-30, 30), t.y - 260, t.x, t.y];
          let cur: Enemy | null = t;
          for (let jump = 0; jump <= s.extra && cur; jump++) {
            hitSet.add(cur);
            const cx = cur.x;
            const cy = cur.y;
            g.damage(cur, dmg * (jump === 0 ? 1 : 0.7), 0, 0, 0, '#a98bff');
            // splash
            g.grid.query(cx, cy, area + 20, (j) => {
              const e = g.enemies[j];
              if (!e.alive || hitSet.has(e)) return;
              if (dist2(cx, cy, e.x, e.y) < (area + e.r) ** 2) g.damage(e, dmg * 0.4, 0, 0, 0, '#a98bff');
            });
            // next jump: nearest un-hit enemy
            let next: Enemy | null = null;
            let bd = 120 * 120;
            g.grid.query(cx, cy, 120, (j) => {
              const e = g.enemies[j];
              if (!e.alive || hitSet.has(e)) return;
              const d = dist2(cx, cy, e.x, e.y);
              if (d < bd) {
                bd = d;
                next = e;
              }
            });
            cur = next;
            if (cur) pts.push((cur as Enemy).x, (cur as Enemy).y);
          }
          g.fx.push({ t: 'arc', pts, color: w.evolved ? '#d6c8ff' : '#a98bff' });
        }
        g.fx.push({ t: 'shoot', weapon: 'arc' });
        break;
      }

      case 'frag': {
        w.timer -= dt;
        if (w.timer > 0) break;
        const vis = visibleEnemies(g, -10);
        if (!vis.length) {
          w.timer = 0.2;
          break;
        }
        w.timer = s.cd * g.cdMul;
        const near = nearest(g, vis, 10);
        for (let k = 0; k < s.count; k++) {
          const t = g.boss && k === 0 ? g.boss : g.rng.pick(near);
          const d = Math.hypot(t.x - g.px, t.y - g.py);
          const flight = Math.min(0.8, Math.max(0.35, d / (s.speed * g.projSpeedMul)));
          fire(g, {
            kind: 'shell',
            x: g.px,
            y: g.py,
            sx: g.px,
            sy: g.py,
            tx: t.x + g.rng.range(-12, 12),
            ty: t.y + g.rng.range(-12, 12),
            dmg,
            life: flight,
            maxLife: flight,
            area: s.area * g.areaMul,
            evo: w.evolved,
            r: 6,
          });
        }
        g.fx.push({ t: 'shoot', weapon: 'frag' });
        break;
      }

      case 'field': {
        const r = s.area * g.areaMul;
        const slow = s.extra;
        // continuous slow (+ pull when evolved)
        g.grid.query(g.px, g.py, r + 30, (j) => {
          const e = g.enemies[j];
          if (!e.alive) return;
          const d2 = dist2(e.x, e.y, g.px, g.py);
          if (d2 > (r + e.r) ** 2) return;
          if (e.kind !== 'boss') e.slow = Math.max(e.slow, slow);
          if (w.evolved && e.kind !== 'boss') {
            const d = Math.sqrt(d2) || 1;
            e.x -= ((e.x - g.px) / d) * 22 * dt;
            e.y -= ((e.y - g.py) / d) * 22 * dt;
          }
        });
        w.timer -= dt;
        if (w.timer > 0) break;
        w.timer = s.cd;
        g.grid.query(g.px, g.py, r + 30, (j) => {
          const e = g.enemies[j];
          if (!e.alive) return;
          if (dist2(e.x, e.y, g.px, g.py) > (r + e.r) ** 2) return;
          g.damage(e, dmg, 0, 0, 0, '#43ffa4');
        });
        break;
      }

      case 'disc': {
        w.timer -= dt;
        if (w.timer > 0) break;
        const vis = visibleEnemies(g, 0);
        w.timer = s.cd * g.cdMul;
        const base = vis.length ? (() => {
          const t = nearest(g, vis, 1)[0];
          return Math.atan2(t.y - g.py, t.x - g.px);
        })() : g.aim;
        const sp = s.speed * g.projSpeedMul;
        const life = s.dur * g.durMul;
        for (let k = 0; k < s.count; k++) {
          const a = base + (k / s.count) * TAU;
          fire(g, {
            kind: 'disc',
            x: g.px,
            y: g.py,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            r: s.area * Math.sqrt(g.areaMul),
            dmg,
            life,
            maxLife: life,
            pierce: 999,
            hitCd: 0.3,
            evo: w.evolved,
          });
        }
        g.fx.push({ t: 'shoot', weapon: 'disc' });
        break;
      }

      case 'napalm': {
        w.timer -= dt;
        if (w.timer > 0) break;
        w.timer = s.cd * g.cdMul;
        const vis = visibleEnemies(g, -20);
        for (let k = 0; k < s.count; k++) {
          let tx: number;
          let ty: number;
          if (vis.length) {
            const t = g.rng.pick(vis);
            tx = t.x;
            ty = t.y;
          } else {
            const a = g.rng.range(0, TAU);
            tx = g.px + Math.cos(a) * 110;
            ty = g.py + Math.sin(a) * 110;
          }
          fire(g, {
            kind: 'canister',
            x: g.px,
            y: g.py,
            sx: g.px,
            sy: g.py,
            tx,
            ty,
            dmg,
            life: 0.6,
            maxLife: 0.6,
            area: s.area * g.areaMul,
            extra: s.dur * g.durMul,
            evo: w.evolved,
          });
        }
        g.fx.push({ t: 'shoot', weapon: 'napalm' });
        break;
      }

      case 'cleaver': {
        w.timer -= dt;
        if (w.timer > 0) break;
        const reach = s.area * Math.sqrt(g.areaMul);
        // only swing when something is in reach: a melee weapon shouldn't whiff into empty air
        let tgt: Enemy | null = null;
        let bd = (reach + 30) ** 2;
        g.grid.query(g.px, g.py, reach + 30, (j) => {
          const e = g.enemies[j];
          if (!e.alive) return;
          const d = dist2(e.x, e.y, g.px, g.py) * (e.kind === 'boss' ? 0.5 : 1);
          if (d < bd) {
            bd = d;
            tgt = e;
          }
        });
        if (!tgt) {
          w.timer = 0.08;
          break;
        }
        w.timer = s.cd * g.cdMul;
        const t0 = tgt as Enemy;
        const base = Math.atan2(t0.y - g.py, t0.x - g.px);
        for (let k = 0; k < s.count; k++) {
          // second swing goes the opposite way: covers your back
          const a = k === 0 ? base : base + Math.PI;
          const half = s.extra;
          g.grid.query(g.px, g.py, reach + 30, (j) => {
            const e = g.enemies[j];
            if (!e.alive) return;
            const dx = e.x - g.px;
            const dy = e.y - g.py;
            const d = Math.hypot(dx, dy) || 1;
            if (d > reach + e.r) return;
            if (half < Math.PI) {
              let da = Math.atan2(dy, dx) - a;
              da = Math.atan2(Math.sin(da), Math.cos(da));
              if (Math.abs(da) > half + e.r / d) return;
            }
            g.damage(e, dmg, dx / d, dy / d, 300, '#ff5470');
          });
          g.fx.push({ t: 'slash', x: g.px, y: g.py, a, r: reach, arc: half, evo: w.evolved });
          if (k === 0) g.aim = a;
        }
        g.fx.push({ t: 'shoot', weapon: 'cleaver' });
        break;
      }

      case 'drill': {
        const sp = s.speed * g.projSpeedMul;
        const spawn = (n: number, life: number) => {
          for (let k = 0; k < n; k++) {
            const a = g.rng.range(0, TAU);
            fire(g, {
              kind: 'drill',
              x: g.px,
              y: g.py,
              vx: Math.cos(a) * sp,
              vy: Math.sin(a) * sp,
              r: s.area * Math.sqrt(g.areaMul),
              dmg,
              life,
              maxLife: life,
              pierce: 999,
              hitCd: 0.25,
              evo: w.evolved,
            });
          }
        };
        if (w.evolved) {
          let alive = 0;
          for (const p of g.projectiles) if (p.alive && p.kind === 'drill' && p.evo) alive++;
          if (alive < s.count) spawn(s.count - alive, 9999);
          break;
        }
        w.timer -= dt;
        if (w.timer > 0) break;
        w.timer = s.cd * g.cdMul;
        spawn(s.count, s.dur * g.durMul);
        g.fx.push({ t: 'shoot', weapon: 'drill' });
        break;
      }
    }
  }
}

const scratch: number[] = [];
