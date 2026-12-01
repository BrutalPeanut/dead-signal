/**
 * The first minute of a brand-new player's first run (the Sector 1 training run): when the first
 * kill, level-ups, chest and damage land, for a novice bot and the human-like bot.
 * npx tsx scripts/firstminute.ts
 */
import { Game } from '../src/sim/game';
import { getChapter } from '../src/sim/chapters';
import { Profile } from '../src/meta/profile';
import { defaultMods } from '../src/sim/modes';
import { humanMove } from '../src/sim/bot';
import { Rng } from '../src/sim/math';
class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } removeItem() {} clear() {} key() { return null; } length = 0; }

function novice(g: Game, rng: Rng, st: { dir: [number, number]; t: number; idle: boolean }): [number, number] {
  st.t -= 1 / 60;
  if (st.t <= 0) {
    st.t = rng.range(0.6, 1.4);
    st.idle = rng.chance(0.4);
    let cx = 0, cy = 0, n = 0;
    for (const e of g.enemies) {
      if (!e.alive) continue;
      const d2 = (e.x - g.px) ** 2 + (e.y - g.py) ** 2;
      if (d2 < 160 * 160) { cx += e.x; cy += e.y; n++; }
    }
    if (n) {
      const a = Math.atan2(g.py - cy / n, g.px - cx / n) + rng.range(-1, 1);
      st.dir = [Math.cos(a), Math.sin(a)];
    } else st.dir = [0, 0];
  }
  return st.idle ? [0, 0] : st.dir;
}

const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const f = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : '-');

for (const who of ['novice', 'human'] as const) {
  const firstKill: number[] = [], firstLvl: number[] = [], lvl30: number[] = [], lvl60: number[] = [], lvl90: number[] = [];
  const firstHurt: number[] = [], firstChest: number[] = [], levelGaps: number[] = [], kills60: number[] = [], hp60: number[] = [];
  let wins = 0, deaths = 0;
  const N = 24;
  for (let seed = 1; seed <= N; seed++) {
    const p = new Profile(new Mem() as unknown as Storage);
    const base = p.baseStats();
    base.revives += 1;
    const g = new Game(getChapter(0), base, seed, { ...defaultMods(), tutorial: true });
    const rng = new Rng(seed * 99);
    const st = { dir: [0, 0] as [number, number], t: 0, idle: false };
    let fk = NaN, fl = NaN, fh = NaN, fc = NaN, lastLvlT = NaN, prevLevel = 1, prevHp = g.hp;
    let moveT = NaN;
    const marks: Record<number, number> = {};
    let steps = 0;
    while (g.state !== 'dead' && g.state !== 'won' && steps < 60 * 60 * 4) {
      if (g.state === 'levelup') g.choose(0);
      else if (g.state === 'chest') {
        if (Number.isNaN(fc)) fc = g.time;
        g.closeChest();
      } else if (g.state === 'revive') g.revive(true);
      const [mx, my] = g.waitingForMove ? [1, 0] : who === 'novice' ? novice(g, rng, st) : humanMove(g);
      g.step(mx, my);
      g.fx.length = 0;
      steps++;
      if (Number.isNaN(moveT) && !g.waitingForMove) moveT = g.time;
      const t = g.time - (moveT || 0);
      if (Number.isNaN(fk) && g.kills > 0) fk = t;
      if (g.level > prevLevel) {
        if (Number.isNaN(fl)) fl = t;
        else if (t <= 90) levelGaps.push(t - lastLvlT);
        lastLvlT = t;
        prevLevel = g.level;
      }
      if (Number.isNaN(fh) && g.hp < prevHp) fh = t;
      prevHp = g.hp;
      for (const m of [30, 60, 90]) if (marks[m] === undefined && t >= m) marks[m] = g.level;
      if (t >= 60 && kills60.length < seed) { kills60.push(g.kills); hp60.push(Math.round((g.hp / g.maxHp) * 100)); }
    }
    if (g.state === 'won') wins++;
    else deaths++;
    firstKill.push(fk); firstLvl.push(fl); firstHurt.push(fh); firstChest.push(fc);
    lvl30.push(marks[30] ?? NaN); lvl60.push(marks[60] ?? NaN); lvl90.push(marks[90] ?? NaN);
  }
  console.log(`${who.padEnd(6)} (${N} runs) — won ${wins}, lost ${deaths}`);
  console.log(`  first kill ${f(med(firstKill))}s · first level-up ${f(med(firstLvl))}s · gap between level-ups (to 90s) ${f(med(levelGaps))}s`);
  console.log(`  level at 30s ${f(med(lvl30))} · 60s ${f(med(lvl60))} · 90s ${f(med(lvl90))} · kills by 60s ${f(med(kills60))} · HP at 60s ${f(med(hp60))}%`);
  console.log(`  first hit taken ${f(med(firstHurt))}s · first chest ${f(med(firstChest))}s`);
}
