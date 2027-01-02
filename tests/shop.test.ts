import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Profile, normalizeSave } from '../src/meta/profile';
import { PRODUCTS, RECRUIT, STARTER, SUPPLY, applyPurchases, offers, type PurchaseRow } from '../src/meta/shop';
import { seasonOf } from '../src/meta/pass';

class Mem {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  key() { return null; }
  get length() { return this.m.size; }
}
const mk = () => new Profile(new Mem() as unknown as Storage);
const row = (id: string, product: string, fresh = true, season: number | null = null): PurchaseRow => ({ id, product, season, fresh });

describe('web shop', () => {
  it('shows the same prices the server charges', () => {
    const fn = readFileSync(new URL('../supabase/functions/shop-checkout/index.ts', import.meta.url), 'utf8');
    for (const p of Object.values(PRODUCTS)) {
      const m = fn.match(new RegExp(`${p.id}: \\{[^}]*amount: (\\d+)`));
      expect(m, p.id).not.toBeNull();
      expect(Number(m![1]), p.id).toBe(p.cents);
    }
  });

  it('delivers the Starter Pack exactly once', () => {
    const p = mk();
    const g0 = p.data.gold, k0 = p.data.keys, n0 = p.data.gear.length;
    const got = applyPurchases(p, [row('cs_1', 'starter')]);
    expect(got.map((g) => g.product)).toEqual(['starter']);
    expect(p.data.gold).toBe(g0 + STARTER.gold);
    expect(p.data.keys).toBe(k0 + STARTER.keys);
    expect(p.data.gear.length).toBe(n0 + 1);
    const it = got[0].item!;
    expect(it.rarity).toBe(STARTER.rarity);
    expect(p.data.equipped.weapon).toBe(it.uid); // the Epic mod goes on
    // the same row again (fresh by a race, or not fresh) pays nothing more
    expect(applyPurchases(p, [row('cs_1', 'starter')])).toEqual([]);
    expect(applyPurchases(p, [row('cs_1', 'starter', false)])).toEqual([]);
    expect(p.data.gold).toBe(g0 + STARTER.gold);
    expect(offers(p, false).find((o) => o.product.id === 'starter')!.owned).toBe(true);
  });

  it('a starter already delivered elsewhere only marks it owned', () => {
    const p = mk();
    const g0 = p.data.gold;
    expect(applyPurchases(p, [row('cs_9', 'starter', false)])).toEqual([]);
    expect(p.data.gold).toBe(g0);
    expect(p.data.shop!.starter).toBe(true);
  });

  it('Signal Pass+ unlocks for the season it was bought in only', () => {
    const now = new Date();
    const cur = seasonOf(now).n;
    const p = mk();
    expect(applyPurchases(p, [row('cs_old', 'pass', false, cur - 1)], now)).toEqual([]);
    expect(p.pass(now).premium).toBe(false);
    expect(applyPurchases(p, [row('cs_2', 'pass', true, cur)], now).map((g) => g.product)).toEqual(['pass']);
    expect(p.pass(now).premium).toBe(true);
    // a restored save that lost premium gets it back from the server list
    p.data.pass.premium = false;
    expect(applyPurchases(p, [row('cs_2', 'pass', false, cur)], now).map((g) => g.product)).toEqual(['pass']);
  });

  it('Skip Ads is permanent and only offered while ads exist', () => {
    const p = mk();
    expect(offers(p, false).some((o) => o.product.id === 'adfree')).toBe(false);
    expect(offers(p, true).some((o) => o.product.id === 'adfree')).toBe(true);
    applyPurchases(p, [row('cs_3', 'adfree')]);
    expect(p.adFree()).toBe(true);
    expect(offers(p, false).find((o) => o.product.id === 'adfree')!.owned).toBe(true);
  });

  it('save migration: old saves are untouched, junk shop data is cleaned', () => {
    const p = mk();
    const raw = JSON.parse(JSON.stringify(p.data));
    expect(normalizeSave(raw)!.shop).toBeUndefined();
    raw.shop = { starter: true, adfree: 'yes', got: ['cs_1', 5, 'cs_2'], ids: [null] };
    const d = normalizeSave(raw)!;
    expect(d.shop).toEqual({ starter: true, got: ['cs_1', 'cs_2'] });
    raw.shop = 'nope';
    expect(normalizeSave(raw)!.shop).toBeUndefined();
  });

  it('a cloud restore keeps purchases and the old player id', () => {
    const p = mk();
    const oldId = p.playerId();
    applyPurchases(p, [row('cs_5', 'adfree')]);
    const other = mk();
    other.playerId();
    other.data.unlocked = 9;
    expect(p.adopt(JSON.parse(JSON.stringify(other.data)))).toBe(true);
    expect(p.data.unlocked).toBe(9);
    expect(p.adFree()).toBe(true);
    expect(p.buyerIds()).toEqual([other.data.online.id, oldId]);
  });

  it('Recruit Pack pays once; Supply Crates pay once per purchase', () => {
    const p = mk();
    const g0 = p.data.gold, k0 = p.data.keys;
    const got = applyPurchases(p, [row('cs_r', 'recruit')]);
    expect(got.map((g) => g.product)).toEqual(['recruit']);
    expect(got[0].item!.rarity).toBe(RECRUIT.rarity);
    expect(p.data.gold).toBe(g0 + RECRUIT.gold);
    expect(p.data.keys).toBe(k0 + RECRUIT.keys);
    applyPurchases(p, [row('cs_r', 'recruit')]);
    applyPurchases(p, [row('cs_r2', 'recruit')]); // a second Recruit row can't pay again
    expect(p.data.gold).toBe(g0 + RECRUIT.gold);
    // Supply Crates: each new row pays, the same row never twice, and a replayed old row (not fresh) pays nothing
    applyPurchases(p, [row('cs_s1', 'supply')]);
    applyPurchases(p, [row('cs_s1', 'supply')]);
    applyPurchases(p, [row('cs_s2', 'supply')]);
    applyPurchases(p, [row('cs_s3', 'supply', false)]);
    expect(p.data.gold).toBe(g0 + RECRUIT.gold + 2 * SUPPLY.gold);
    expect(p.data.keys).toBe(k0 + RECRUIT.keys + 2 * SUPPLY.keys);
    expect(offers(p, false).find((o) => o.product.id === 'supply')!.owned).toBe(false); // can always buy another
  });

  it('keeps the Recruit Pack flag through a save round trip', () => {
    const p = mk();
    applyPurchases(p, [row('cs_r', 'recruit')]);
    const back = normalizeSave(JSON.parse(JSON.stringify(p.data)));
    expect(back!.shop?.recruit).toBe(true);
  });
});

import { CARD, PACKS, cardDaysLeft, cardReady, claimCard } from '../src/meta/shop';

describe('supply card and sector packs', () => {
  it('Supply Card adds 30 days per paid row, pays once a day, and stacks', () => {
    const p = mk();
    const t0 = new Date('2026-12-20T10:00:00');
    applyPurchases(p, [row('c1', 'card')], t0);
    expect(cardDaysLeft(p, t0)).toBe(30);
    expect(cardReady(p, t0)).toBe(true);
    const k0 = p.data.keys, g0 = p.data.gold, sp0 = p.pass(t0).sp;
    expect(claimCard(p, t0)).toEqual({ gold: CARD.gold, keys: CARD.keys, sp: CARD.sp });
    expect(claimCard(p, t0)).toBeNull(); // once per calendar day
    expect(p.data.keys).toBe(k0 + CARD.keys);
    expect(p.data.gold).toBe(g0 + CARD.gold);
    expect(p.pass(t0).sp).toBe(sp0 + CARD.sp);
    // next day pays again
    const t1 = new Date('2026-12-21T09:00:00');
    expect(claimCard(p, t1)).not.toBeNull();
    // the same row twice adds nothing; a second paid row adds 30 more days
    applyPurchases(p, [row('c1', 'card')], t1);
    expect(cardDaysLeft(p, t1)).toBeLessThanOrEqual(30); // no extra days from a repeated row
    applyPurchases(p, [row('c2', 'card')], t1);
    expect(cardDaysLeft(p, t1)).toBeGreaterThanOrEqual(58);
    // expired card pays nothing
    expect(cardReady(p, new Date('2027-03-01T09:00:00'))).toBe(false);
  });

  it('Sector Packs deliver once each and only list when reached', () => {
    const p = mk();
    expect(offers(p, false).some((o) => o.product.id === 'pack5')).toBe(false);
    p.data.unlocked = 12;
    const ids = offers(p, false).map((o) => o.product.id);
    expect(ids).toContain('pack5');
    expect(ids).toContain('pack10');
    expect(ids).not.toContain('pack15');
    const g0 = p.data.gold, n0 = p.data.gear.length;
    const got = applyPurchases(p, [row('p5', 'pack5')]);
    expect(got.map((g) => g.product)).toEqual(['pack5']);
    expect(p.data.gold).toBe(g0 + PACKS.pack5.gold);
    expect(p.data.gear.length).toBe(n0 + 1);
    expect(got[0].item!.rarity).toBe(PACKS.pack5.rarity);
    // replay (different row, fresh) pays nothing more; restoring on a new device (not fresh) keeps it owned
    expect(applyPurchases(p, [row('p5b', 'pack5')])).toHaveLength(0);
    expect(offers(p, false).find((o) => o.product.id === 'pack5')!.owned).toBe(true);
    const q = mk();
    applyPurchases(q, [row('x', 'pack10', false)]);
    expect(q.data.shop?.packs).toEqual(['pack10']);
  });

  it('save round trip keeps card and packs, and drops junk', () => {
    const p = mk();
    applyPurchases(p, [row('c1', 'card'), row('p5', 'pack5')]);
    const back = normalizeSave(JSON.parse(JSON.stringify(p.data)))!;
    expect(back.shop?.packs).toEqual(['pack5']);
    expect(back.shop?.cardUntil).toBeGreaterThan(Date.now());
    const junk = JSON.parse(JSON.stringify(p.data));
    junk.shop.packs = ['pack5', 'hax', 7];
    junk.shop.cardUntil = 'x';
    const c = normalizeSave(junk)!;
    expect(c.shop?.packs).toEqual(['pack5']);
    expect(c.shop?.cardUntil).toBeUndefined();
  });
});
