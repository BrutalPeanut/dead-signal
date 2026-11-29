import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { Game } from '../src/sim/game';
import { getChapter } from '../src/sim/chapters';
import { botChoose, botMove } from '../src/sim/bot';
import { Profile } from '../src/meta/profile';
import { dailyChallenge, modsFor, defaultMods } from '../src/sim/modes';
import { PLAUSIBLE, plausibleScore, dailyBoard, ENDLESS_BOARD } from '../src/net/leaderboard';

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } removeItem() {} clear() {} key() { return null; } length = 0; }
const sql = fs.readFileSync('supabase/migrations/20261128_board_integrity.sql', 'utf8');

function play(g: Game, maxSeconds: number) {
  while (g.state !== 'dead' && g.state !== 'won' && g.time < maxSeconds) {
    if (g.state === 'levelup') g.choose(botChoose(g, g.offers));
    else if (g.state === 'chest') g.closeChest();
    else if (g.state === 'revive') g.revive(true);
    const [mx, my] = botMove(g);
    g.step(mx, my);
    g.fx.length = 0;
  }
  return g;
}

describe('leaderboard plausibility limits', () => {
  it('SQL score_plausible uses the same numbers as the client', () => {
    const fn = sql.slice(sql.indexOf('function public.score_plausible'), sql.indexOf('$$;', sql.indexOf('function public.score_plausible')));
    const P = PLAUSIBLE;
    expect(fn).toContain(`p_time <= ${P.dailyMaxTime}`);
    expect(fn).toContain(`least(${P.dailyMax}, ${P.dailyBase} + ${P.dailyPerSec} * p_time)`);
    expect(fn).toContain(`p_score <= ${P.endlessBase} + ${P.endlessPerSec} * p_time`);
  });

  it('rejects the obvious fakes', () => {
    expect(plausibleScore(dailyBoard('2026-11-28'), 20_000_000, 300)).toBe(false);
    expect(plausibleScore(dailyBoard('2026-11-28'), 100_000, 30)).toBe(false); // 3,333/s in a daily
    expect(plausibleScore(dailyBoard('2026-11-28'), 50_000, 900)).toBe(false); // dailies end at 5:00
    expect(plausibleScore(ENDLESS_BOARD, 5_000_000, 60)).toBe(false);
    expect(plausibleScore(ENDLESS_BOARD, -1, 60)).toBe(false);
    expect(plausibleScore('campaign', 10, 10)).toBe(false);
  });

  it('accepts the best runs the bots have produced (calibration, 2026-11-28)', () => {
    expect(plausibleScore(dailyBoard('2026-11-20'), 137_250, 300)).toBe(true); // best of 30 dailies
    expect(plausibleScore(dailyBoard('2026-11-20'), 132_100, 300)).toBe(true); // live #1 at the time
    expect(plausibleScore(ENDLESS_BOARD, 4_355_490, 2100)).toBe(true); // god-mode smg peak rate
    expect(plausibleScore(ENDLESS_BOARD, 5_558_020, 7200)).toBe(true); // god-mode 2 h
  });

  it("today's daily, played by the bot with revives, passes", () => {
    const p = new Profile(new Mem() as unknown as Storage);
    const ch = dailyChallenge(new Date(2026, 10, 20));
    const chapter = { ...getChapter(ch.sector), name: 'Daily', midBoss: ch.midBoss, finalBoss: ch.finalBoss };
    const g = play(new Game(chapter, { ...p.standardKit(), revives: 3 }, ch.seed, modsFor(ch)), 400);
    const time = Math.min(g.time, g.runLength);
    expect(plausibleScore(dailyBoard(ch.key), g.score(), time)).toBe(true);
  }, 120_000);

  it('a god-mode endless run stays inside the limit all the way', () => {
    const p = new Profile(new Mem() as unknown as Storage);
    const kit = { ...p.standardKit(), atk: 5000, hp: 50000, crit: 0.5, critMul: 3, regen: 50, revives: 5, startWeapon: 'smg' as const, rerolls: 10 };
    const g = new Game(getChapter(0), kit, 99, defaultMods('endless'));
    for (const t of [120, 300, 600, 900]) {
      play(g, t);
      expect(plausibleScore(ENDLESS_BOARD, g.score(), g.time)).toBe(true);
    }
  }, 120_000);
});

describe('report brigading guard (SQL)', () => {
  it('only reporters on the boards for 24 h count toward auto-hide', () => {
    const fn = sql.slice(sql.indexOf('function public.hidden_tags'));
    expect(fn).toMatch(/first_seen <= now\(\) - interval '24 hours'/);
    expect(fn).toMatch(/count\(distinct r\.reporter\) >= 3/);
  });
  it('reporters are capped per day and owners can clear a reviewed name', () => {
    expect(sql).toMatch(/interval '24 hours'\) >= 20/);
    expect(sql).toMatch(/exists \(select 1 from name_cleared c where c\.tag = board_tag\(s\.player_id\) and c\.name = s\.name\)/);
  });
  it('new players are only registered by accepted scores', () => {
    const sub = sql.slice(sql.indexOf('function public.submit_score'));
    expect(sub.indexOf('insert into board_players')).toBeGreaterThan(sub.indexOf('score_plausible'));
  });
});
