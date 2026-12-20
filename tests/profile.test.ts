import { describe, expect, it } from 'vitest';
import { Profile, normalizeSave } from '../src/meta/profile';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  key() { return null; }
  get length() { return this.m.size; }
}

const mk = () => new Profile(new MemStorage() as unknown as Storage);

describe('profile', () => {
  it('starts with a sidearm and vest equipped', () => {
    const p = mk();
    const b = p.baseStats();
    expect(b.startWeapon).toBe('pistol');
    expect(b.atk).toBe(20);
    expect(b.hp).toBe(180);
  });

  it('merges three identical items into the next rarity and keeps the best level', () => {
    const p = mk();
    p.data.gear.push({ uid: 'a', def: 'kevlar', rarity: 0, level: 5 }, { uid: 'b', def: 'kevlar', rarity: 0, level: 2 });
    const r = p.merge('g2');
    expect(r?.rarity).toBe(1);
    expect(r?.level).toBe(5);
    expect(p.data.gear.filter((g) => g.def === 'kevlar').length).toBe(1);
    expect(p.data.equipped.vest).toBe('g2');
  });

  it('merge keeps equipped pointer valid when a fodder item was equipped', () => {
    const p = mk();
    p.data.gear.push({ uid: 'a', def: 'sidearm', rarity: 0, level: 1 }, { uid: 'b', def: 'sidearm', rarity: 0, level: 1 });
    p.merge('a');
    const eq = p.data.equipped.weapon!;
    expect(p.item(eq)).toBeDefined();
  });

  it('levels gear with gold + scrap', () => {
    const p = mk();
    const before = p.baseStats().atk;
    expect(p.levelUp('g1')).toBe(true);
    expect(p.baseStats().atk).toBeGreaterThan(before);
  });

  it('awards rewards, stars and unlocks the next sector on a win', () => {
    const p = mk();
    const rw = p.applyRun(0, { won: true, time: 600, kills: 8000, gold: 500, level: 30, bossKills: 2, eliteKills: 2 }, 1);
    expect(rw.firstClear).toBe(true);
    expect(rw.unlockedSector).toBe(true);
    expect(p.data.unlocked).toBe(1);
    expect(p.data.stars[0]).toBe(7);
    expect(rw.items.length).toBe(4);
    expect(rw.keys).toBe(2);
  });

  it('a short loss still pays something', () => {
    const p = mk();
    const g0 = p.data.gold;
    p.applyRun(0, { won: false, time: 60, kills: 100, gold: 3, level: 4, bossKills: 0, eliteKills: 0 }, 1);
    expect(p.data.gold).toBeGreaterThan(g0);
    expect(p.data.unlocked).toBe(0);
  });

  it('relay caps at 8 hours', () => {
    const p = mk();
    const r = p.relayPending(p.data.relayAt + 24 * 3.6e6);
    expect(r.hours).toBe(8);
  });

  it('cannot unequip the weapon or salvage equipped gear', () => {
    const p = mk();
    p.unequip('weapon');
    expect(p.data.equipped.weapon).toBe('g1');
    expect(p.salvage('g1')).toBe(false);
  });

  it('daily can be claimed once per day', () => {
    const p = mk();
    const d = new Date('2026-10-24T12:00:00');
    expect(p.claimDaily(d)).not.toBeNull();
    expect(p.claimDaily(d)).toBeNull();
  });

  it('sign-in calendar: 7-day cycle, day 7 is rare gear, missed days wait instead of resetting', () => {
    const p = mk();
    const day = (n: number) => new Date(2026, 9, 1 + n, 12);
    const gear0 = p.data.gear.length;
    for (let i = 0; i < 6; i++) expect(p.claimDaily(day(i))!.day).toBe(i);
    expect(p.data.login.streak).toBe(6);
    // skip two days: no reset of the calendar, streak restarts
    const r7 = p.claimDaily(day(8))!;
    expect(r7.day).toBe(6);
    expect(r7.item!.rarity).toBeGreaterThanOrEqual(2);
    expect(p.data.gear.length).toBe(gear0 + 1);
    expect(p.data.login.streak).toBe(1);
    expect(p.claimDaily(day(9))!.day).toBe(0); // next page
  });
});

describe('missions and sector chests', () => {
  it('rolls 5 daily missions including kills and runs, stable within a day', () => {
    const p = mk();
    const d = new Date('2026-10-24T09:00:00');
    const a = p.missions(d).list.map((m) => m.kind);
    expect(a.length).toBe(5);
    expect(a).toContain('kills');
    expect(a).toContain('runs');
    expect(p.missions(new Date('2026-10-24T22:00:00')).list.map((m) => m.kind)).toEqual(a);
  });

  it('tracks run progress and pays out once', () => {
    const p = mk();
    p.missions();
    for (let i = 0; i < 3; i++) p.applyRun(0, { won: false, time: 200, kills: 600, gold: 0, level: 5, bossKills: 0, eliteKills: 1 }, i);
    const list = p.missions().list;
    const ri = list.findIndex((m) => m.kind === 'runs');
    expect(list[ri].progress).toBe(3);
    const g0 = p.data.gold;
    expect(p.claimMission(ri)).not.toBeNull();
    expect(p.data.gold).toBeGreaterThan(g0);
    expect(p.claimMission(ri)).toBeNull();
  });

  it('survive missions track the best single run, not the sum', () => {
    const p = mk();
    const m = p.missions();
    m.list[2] = { kind: 'survive', target: 240, progress: 0, claimed: false, reward: { scrap: 6 } };
    p.applyRun(0, { won: false, time: 200, kills: 0, gold: 0, level: 1, bossKills: 0, eliteKills: 0 }, 1);
    p.applyRun(0, { won: false, time: 200, kills: 0, gold: 0, level: 1, bossKills: 0, eliteKills: 0 }, 2);
    expect(p.missions().list[2].progress).toBe(200);
  });

  it('sector chests unlock with stars and claim once', () => {
    const p = mk();
    expect(p.canClaimStar(0, 1)).toBe(false);
    p.applyRun(0, { won: true, time: 600, kills: 5000, gold: 100, level: 25, bossKills: 2, eliteKills: 2 }, 1);
    expect(p.starChestsReady()).toBe(3);
    expect(p.claimStar(0, 4)?.keys).toBe(1);
    expect(p.claimStar(0, 4)).toBeNull();
    expect(p.starChestsReady()).toBe(2);
  });
});

describe('characters', () => {
  it('unlock with sectors and apply their perk', async () => {
    const { Game } = await import('../src/sim/game');
    const { getChapter } = await import('../src/sim/chapters');
    const p = mk();
    expect(p.selectCharacter('rigger')).toBe(false);
    p.data.unlocked = 6;
    const hp0 = p.baseStats().hp;
    expect(p.selectCharacter('rigger')).toBe(true);
    const g = new Game(getChapter(0), p.baseStats(), 1);
    expect(g.weapons.map((w) => w.id)).toContain('arc');
    p.data.unlocked = 15;
    p.selectCharacter('vanguard');
    expect(p.baseStats().hp).toBeGreaterThan(hp0 * 1.25);
    p.selectCharacter('medic');
    expect(p.baseStats().regen).toBeGreaterThan(0.003);
  });
});

describe('crates', () => {
  it('open all spends every key and returns one item per key', () => {
    const p = mk();
    p.data.keys = 7;
    const n0 = p.data.gear.length;
    const items = p.openAllCrates();
    expect(items).toHaveLength(7);
    expect(p.data.keys).toBe(0);
    expect(p.data.gear.length).toBe(n0 + 7);
    expect(p.openAllCrates()).toHaveLength(0);
  });
});

describe('daily ad streak (3 of 3)', () => {
  it('pays one crate key on the third watched ad and +3 SP per view, once a day', () => {
    const p = new Profile(null);
    const day = new Date('2026-12-20T12:00:00');
    const k0 = p.data.keys;
    const sp0 = p.pass().sp;
    expect(p.noteAdWatched(day)).toBe(false);
    expect(p.noteAdWatched(day)).toBe(false);
    expect(p.adStreakToday(day)).toBe(2);
    expect(p.noteAdWatched(day)).toBe(true);
    expect(p.noteAdWatched(day)).toBe(false);
    expect(p.data.keys).toBe(k0 + 1);
    expect(p.pass().sp).toBe(sp0 + 12);
    // next day starts over
    expect(p.adStreakToday(new Date('2026-12-21T09:00:00'))).toBe(0);
  });
  it('save round trip keeps the counter and drops junk', () => {
    const p = new Profile(null);
    p.noteAdWatched(new Date('2026-12-20T12:00:00'));
    const back = normalizeSave(JSON.parse(JSON.stringify(p.data)))!;
    expect(back.adDay?.n).toBe(1);
    const junk = JSON.parse(JSON.stringify(p.data));
    junk.adDay = { date: 5, n: 'x' };
    expect(normalizeSave(junk)!.adDay).toBeUndefined();
  });
});
