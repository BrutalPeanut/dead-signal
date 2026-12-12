import { describe, expect, it } from 'vitest';
import { HORIZON_MS, QUIET_FROM, QUIET_TO, outOfQuiet, planReminders, rateGate, readRate, readRemind, remindAskGate } from '../src/engage';

const DAY = 864e5;
const at = (y: number, m: number, d: number, hr: number, min = 0) => new Date(y, m - 1, d, hr, min).getTime();

describe('rating prompt gate', () => {
  const now = at(2026, 12, 12, 15);
  const base = { now, state: { asked: [] as number[] }, won: true, wins: 5, since: now - 3 * DAY, otherOffer: false, portal: false };

  it('asks a returning winner', () => expect(rateGate(base)).toBe(true));
  it('never after a loss, with another offer, on a portal, or once done', () => {
    expect(rateGate({ ...base, won: false })).toBe(false);
    expect(rateGate({ ...base, otherOffer: true })).toBe(false);
    expect(rateGate({ ...base, portal: true })).toBe(false);
    expect(rateGate({ ...base, state: { asked: [], done: true } })).toBe(false);
  });
  it('waits for 3 wins and a day-old save', () => {
    expect(rateGate({ ...base, wins: 2 })).toBe(false);
    expect(rateGate({ ...base, since: now - 3600e3 })).toBe(false);
    expect(rateGate({ ...base, since: undefined })).toBe(false);
  });
  it('60 days apart, at most 3 a year', () => {
    expect(rateGate({ ...base, state: { asked: [now - 59 * DAY] } })).toBe(false);
    expect(rateGate({ ...base, state: { asked: [now - 61 * DAY] } })).toBe(true);
    expect(rateGate({ ...base, state: { asked: [now - 300 * DAY, now - 200 * DAY, now - 100 * DAY] } })).toBe(false);
    expect(rateGate({ ...base, state: { asked: [now - 400 * DAY, now - 200 * DAY, now - 100 * DAY] } })).toBe(true);
  });
  it('reads bad storage as never asked', () => {
    expect(readRate(null)).toEqual({ asked: [] });
    expect(readRate('{oops')).toEqual({ asked: [] });
    expect(readRate('{"asked":[1,"x",2],"done":true}')).toEqual({ asked: [1, 2], done: true });
  });
});

describe('reminders', () => {
  it('opt-in ask: phone apps only, once, after 3 runs on a later day', () => {
    const now = at(2026, 12, 12, 15);
    const ok = { native: true, state: { on: false }, runs: 3, since: now - 2 * DAY, now };
    expect(remindAskGate(ok)).toBe(true);
    expect(remindAskGate({ ...ok, native: false })).toBe(false);
    expect(remindAskGate({ ...ok, state: { on: false, asked: true } })).toBe(false);
    expect(remindAskGate({ ...ok, state: { on: true } })).toBe(false);
    expect(remindAskGate({ ...ok, runs: 2 })).toBe(false);
    expect(remindAskGate({ ...ok, since: now - 3600e3 })).toBe(false);
    expect(readRemind('garbage')).toEqual({ on: false });
  });

  it('moves times out of quiet hours', () => {
    expect(new Date(outOfQuiet(at(2026, 12, 12, 23, 30))).getHours()).toBe(QUIET_TO);
    expect(new Date(outOfQuiet(at(2026, 12, 12, 23, 30))).getDate()).toBe(13);
    expect(outOfQuiet(at(2026, 12, 13, 3))).toBe(at(2026, 12, 13, QUIET_TO));
    expect(outOfQuiet(at(2026, 12, 13, 14))).toBe(at(2026, 12, 13, 14));
  });

  it('plans at most one a day, never at night, only two days ahead', () => {
    for (let hr = 0; hr < 24; hr++) {
      for (const sinceCollect of [0, 2, 7.6, 8, 20]) {
        const now = at(2026, 12, 12, hr, 15);
        const plan = planReminders(now, now - sinceCollect * 3.6e6, 8);
        const days = plan.map((r) => new Date(r.at).toDateString());
        expect(new Set(days).size).toBe(days.length);
        for (const r of plan) {
          const h = new Date(r.at).getHours();
          expect(h >= QUIET_TO && h < QUIET_FROM).toBe(true);
          expect(r.at).toBeGreaterThan(now);
          expect(r.at - now).toBeLessThanOrEqual(HORIZON_MS);
        }
        expect(plan.length).toBeGreaterThanOrEqual(1);
        expect(plan.length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('relay full ping only when it fills later, not when already full', () => {
    const now = at(2026, 12, 12, 10);
    expect(planReminders(now, now, 8).map((r) => r.id)).toEqual([101, 102]); // full at 18:00 today, missions tomorrow 18:00
    expect(planReminders(now, now - 9 * 3.6e6, 8).map((r) => r.id)).toEqual([102]);
    const evening = at(2026, 12, 12, 20);
    const p = planReminders(evening, evening, 8); // full at 04:00 -> 09:00 tomorrow; missions tomorrow too -> one only
    expect(p).toHaveLength(1);
    expect(p[0].id).toBe(101);
    expect(p[0].at).toBe(at(2026, 12, 13, 9));
  });
});
