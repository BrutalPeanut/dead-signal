import { GEAR_IDS, GEAR } from './gear';
import type { Profile } from './profile';
import type { GearItem } from './gear';
import { Rng } from '../sim/math';
import { seasonOf } from './pass';

/**
 * Web shop (Stripe Checkout). The server (supabase/functions/shop-checkout) decides prices; these
 * are the labels the game shows, kept equal by tests/shop.test.ts.
 *
 *  - recruit: $0.99 one-off bundle (a Rare mod and a little of everything), once per player.
 *  - starter: one-off bundle, once per player.
 *  - supply:  $0.99 crate of keys, gold and scrap. Can be bought again and again.
 *  - pass:    Signal Pass+ for the season it was bought in.
 *  - card:    $4.99 Supply Card: 30 days of a daily key, gold and Pass SP (buying again adds 30 days).
 *  - pack5/10/15: $1.99 Sector Packs, once each, offered when you reach that sector.
 *  - adfree:  every rewarded ad pays out instantly without the ad. Only sold while ads exist.
 */
export type ProductId = 'recruit' | 'starter' | 'supply' | 'pass' | 'adfree' | 'card' | 'pack5' | 'pack10' | 'pack15';

/** Sector Packs: one-time, sold once the player has reached that sector. */
export const PACK_IDS = ['pack5', 'pack10', 'pack15'] as const;
export const PACK_AT: Record<(typeof PACK_IDS)[number], number> = { pack5: 5, pack10: 10, pack15: 15 };

export interface Product {
  id: ProductId;
  name: string;
  cents: number;
  blurb: string;
  lines: string[];
}

export const STARTER = { gold: 3000, scrap: 100, keys: 10, rarity: 3 } as const;

export const RECRUIT = { gold: 1000, scrap: 40, keys: 5, rarity: 2 } as const;
export const SUPPLY = { gold: 600, scrap: 30, keys: 3 } as const;

export const PACKS = {
  pack5: { gold: 2000, scrap: 60, keys: 4, rarity: 2 },
  pack10: { gold: 4000, scrap: 120, keys: 6, rarity: 3 },
  pack15: { gold: 8000, scrap: 200, keys: 8, rarity: 4 },
} as const;
/** Supply Card daily payout and length. */
export const CARD = { days: 30, gold: 500, keys: 1, sp: 10 } as const;

const packLines = (b: { gold: number; scrap: number; keys: number; rarity: number }) => [`${['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'][b.rarity] ?? 'Rare'} Gun Mod`, `${b.keys} crate keys`, `${b.gold.toLocaleString('en-US')} gold`, `${b.scrap} scrap`];

export const PRODUCTS: Record<ProductId, Product> = {
  card: {
    id: 'card',
    name: 'Supply Card',
    cents: 499,
    blurb: `Log in each day for ${CARD.days} days. Convenience, not power.`,
    lines: [`${CARD.keys} crate key a day`, `${CARD.gold} gold a day`, `+${CARD.sp} Pass SP a day`, 'Buy again to add 30 days'],
  },
  pack5: { id: 'pack5', name: 'Sector 5 Pack', cents: 199, blurb: 'A boost for the road ahead. One per player.', lines: packLines(PACKS.pack5) },
  pack10: { id: 'pack10', name: 'Sector 10 Pack', cents: 199, blurb: 'Halfway there. One per player.', lines: packLines(PACKS.pack10) },
  pack15: { id: 'pack15', name: 'Sector 15 Pack', cents: 199, blurb: 'The late-game push. One per player.', lines: packLines(PACKS.pack15) },
  recruit: {
    id: 'recruit',
    name: 'Recruit Pack',
    cents: 99,
    blurb: 'A first upgrade for less than a dollar. One per player.',
    lines: ['Rare Gun Mod', `${RECRUIT.keys} crate keys`, `${RECRUIT.gold.toLocaleString('en-US')} gold`, `${RECRUIT.scrap} scrap`],
  },
  supply: {
    id: 'supply',
    name: 'Supply Crate',
    cents: 99,
    blurb: 'Keys and resources whenever you want more. Buy as many as you like.',
    lines: [`${SUPPLY.keys} crate keys`, `${SUPPLY.gold.toLocaleString('en-US')} gold`, `${SUPPLY.scrap} scrap`],
  },
  starter: {
    id: 'starter',
    name: 'Starter Pack',
    cents: 299,
    blurb: 'A big head start. One per player.',
    lines: ['Epic Gun Mod', `${STARTER.keys} crate keys`, `${STARTER.gold.toLocaleString('en-US')} gold`, `${STARTER.scrap} scrap`],
  },
  pass: {
    id: 'pass',
    name: 'Signal Pass+',
    cents: 499,
    blurb: 'Unlock the premium track for this season.',
    lines: ['30 premium rewards', 'Epic and Legendary gear', 'Tiers you already reached are ready to claim'],
  },
  adfree: {
    id: 'adfree',
    name: 'Skip Ads',
    cents: 299,
    blurb: 'Every ad reward, instantly. Forever.',
    lines: ['No ad to watch for revives, doubles, keys, rerolls and more', 'Same rewards, zero waiting', 'Applies on every device with your cloud save'],
  },
};

/** Store-localized price labels (the Play app fills these from Google Play). */
export const priceOverride: Partial<Record<ProductId, string>> = {};
export const price = (p: Product) => priceOverride[p.id] ?? `$${(p.cents / 100).toFixed(2)}`;

/** One row from the shop_claim RPC. */
export interface PurchaseRow {
  id: string;
  product: string;
  season: number | null;
  fresh: boolean;
}

export interface Granted {
  product: ProductId;
  item?: GearItem;
}

/**
 * Apply what the server says this player owns. Lasting things (Skip Ads, this season's Pass+) are
 * re-derived every time, so a lost or rolled-back save gets them back; the Starter Pack's contents
 * are only paid for rows the server marks `fresh` and that this save hasn't seen.
 * Returns what was newly granted (for the thank-you toast).
 */
export function applyPurchases(p: Profile, rows: PurchaseRow[], now = new Date()): Granted[] {
  const d = p.data;
  const shop = (d.shop ??= {});
  const seen = new Set(shop.got ?? []);
  const out: Granted[] = [];
  const cur = seasonOf(now).n;
  for (const r of rows) {
    const isNew = !seen.has(r.id);
    if (r.product === 'adfree') {
      if (!shop.adfree) out.push({ product: 'adfree' });
      shop.adfree = true;
    } else if (r.product === 'pass') {
      const ps = p.pass(now);
      if (r.season === cur && !ps.premium) {
        p.unlockPremiumPass();
        out.push({ product: 'pass' });
      }
    } else if (r.product === 'recruit') {
      if (r.fresh && isNew && !shop.recruit) {
        shop.recruit = true;
        out.push({ product: 'recruit', item: grantMod(p, RECRUIT) });
      } else if (!r.fresh) shop.recruit = true;
    } else if (r.product === 'supply') {
      // repeatable: every new paid row pays once (the ids in `got` stop a row paying twice)
      if (r.fresh && isNew) {
        p.data.gold += SUPPLY.gold;
        p.data.scrap += SUPPLY.scrap;
        p.data.keys += SUPPLY.keys;
        out.push({ product: 'supply' });
      }
    } else if (r.product === 'card') {
      // repeatable: each new paid row adds 30 days on top of whatever is left
      if (r.fresh && isNew) {
        const start = Math.max(now.getTime(), shop.cardUntil ?? 0);
        shop.cardUntil = start + CARD.days * 864e5;
        out.push({ product: 'card' });
      }
    } else if ((PACK_IDS as readonly string[]).includes(r.product)) {
      const k = r.product as (typeof PACK_IDS)[number];
      const had = (shop.packs ?? []).includes(k);
      if (r.fresh && isNew && !had) {
        shop.packs = [...(shop.packs ?? []), k];
        out.push({ product: k, item: grantMod(p, PACKS[k]) });
      } else if (!r.fresh && !had) shop.packs = [...(shop.packs ?? []), k];
    } else if (r.product === 'starter') {
      if (r.fresh && isNew && !shop.starter) {
        shop.starter = true;
        out.push({ product: 'starter', item: grantStarter(p) });
      } else if (!r.fresh) shop.starter = true; // bought, contents already delivered
    }
    if (isNew) seen.add(r.id);
  }
  shop.got = [...seen].slice(-50);
  p.save();
  return out;
}

function grantStarter(p: Profile): GearItem {
  return grantMod(p, STARTER);
}

/** A bundle's gold, scrap and keys plus one gun mod of the given rarity (worn if it beats what you have). */
function grantMod(p: Profile, b: { gold: number; scrap: number; keys: number; rarity: number }): GearItem {
  const d = p.data;
  d.gold += b.gold;
  d.scrap += b.scrap;
  d.keys += b.keys;
  const mods = GEAR_IDS.filter((id) => GEAR[id].slot === 'weapon');
  const rng = new Rng(Date.now() ^ (d.uidSeq * 7919));
  const it: GearItem = { uid: p.newUid(), def: rng.pick(mods), rarity: b.rarity, level: 1 };
  d.gear.push(it);
  // an Epic beats anything a new player has: put it on
  const cur = d.equipped.weapon ? p.item(d.equipped.weapon) : undefined;
  if (!cur || cur.rarity < it.rarity) d.equipped.weapon = it.uid;
  return it;
}

/** Which products to offer right now. Skip Ads only makes sense while the game shows ads. */
export function offers(p: Profile, adsShown: boolean, now = new Date()): { product: Product; owned: boolean }[] {
  const shop = p.data.shop ?? {};
  const list: { product: Product; owned: boolean }[] = [
    { product: PRODUCTS.recruit, owned: !!shop.recruit },
    { product: PRODUCTS.starter, owned: !!shop.starter },
    { product: PRODUCTS.pass, owned: p.pass(now).premium },
    { product: PRODUCTS.supply, owned: false },
    { product: PRODUCTS.card, owned: false },
  ];
  // Sector Packs appear once you've reached the sector (and stay listed, marked owned, after buying)
  for (const k of PACK_IDS) if (p.reach() >= PACK_AT[k] || (shop.packs ?? []).includes(k)) list.push({ product: PRODUCTS[k], owned: (shop.packs ?? []).includes(k) });
  if (adsShown || shop.adfree) list.push({ product: PRODUCTS.adfree, owned: !!shop.adfree });
  return list;
}

/** Supply Card: is today's payout waiting? */
export function cardReady(p: Profile, now = new Date()): boolean {
  const sh = p.data.shop;
  return !!sh?.cardUntil && sh.cardUntil > now.getTime() && sh.cardLast !== now.toDateString();
}

/** Days of Supply Card left (0 when none). */
export function cardDaysLeft(p: Profile, now = new Date()): number {
  const u = p.data.shop?.cardUntil ?? 0;
  return u > now.getTime() ? Math.ceil((u - now.getTime()) / 864e5) : 0;
}

/** Pay today's Supply Card (once per calendar day). Returns what was paid, or null. */
export function claimCard(p: Profile, now = new Date()): { gold: number; keys: number; sp: number } | null {
  if (!cardReady(p, now)) return null;
  p.data.shop!.cardLast = now.toDateString();
  p.data.gold += CARD.gold;
  p.data.keys += CARD.keys;
  p.addSp(CARD.sp, now);
  p.save();
  return { gold: CARD.gold, keys: CARD.keys, sp: CARD.sp };
}
