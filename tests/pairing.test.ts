import { describe, expect, it } from 'vitest';
import { loadoutFor, MAX_SKILL_LEVEL, type WeaponId, type PassiveId } from '../src/sim/data';
import { pairingHint, type PairingCtx } from '../src/sim/offers';
import type { WeaponState } from '../src/sim/types';

const w = (id: WeaponId, level = 1, evolved = false) => ({ id, level, evolved, timer: 0, active: 0, angle: 0 }) as unknown as WeaponState;
const p = (id: PassiveId, level = 1) => ({ id, level });
const ctx = (weapons: WeaponState[], passives: { id: PassiveId; level: number }[], sector = 5): PairingCtx => ({ weapons, passives, loadout: loadoutFor(sector, true) });

describe('level-up pairing hint', () => {
  it('support card: partner gun can still be found', () => {
    const t = pairingHint(ctx([w('pistol')], []), { type: 'passive', id: 'adrenal', level: 1, isNew: true });
    expect(t?.text).toContain("you don't have it yet");
  });

  it("support card: attack slots full, so it doesn't promise an evolution", () => {
    // Sector 1 training: 3 attack slots, all taken, none of them the Cleaver
    const g = ctx([w('pistol'), w('blades'), w('arc')], [], 0);
    const t = pairingHint(g, { type: 'passive', id: 'adrenal', level: 1, isNew: true });
    expect(t?.text).not.toContain("you don't have it yet");
    expect(t?.text).toContain("can't pick up this run");
  });

  it("support card: partner gun isn't unlocked in this sector", () => {
    // Sector 1 only offers the starter weapons; the Field isn't one of them
    const t = pairingHint(ctx([w('pistol')], [], 0), { type: 'passive', id: 'medkit', level: 1, isNew: true });
    expect(t?.text).toContain("can't pick up this run");
  });

  it('support card for a held, maxed gun says the next chest evolves it', () => {
    const t = pairingHint(ctx([w('arc', MAX_SKILL_LEVEL)], []), { type: 'passive', id: 'capacitor', level: 1, isNew: true });
    expect(t?.tone).toBe('hot');
  });

  it('weapon card: support slots full and partner not held', () => {
    const g = ctx([w('arc', 2)], [p('chip'), p('plating'), p('fuel')], 0);
    const t = pairingHint(g, { type: 'weapon', id: 'arc', level: 3, isNew: false });
    expect(t?.text).toContain('support slots are full');
  });

  it('weapon card that reaches max with the partner held', () => {
    const g = ctx([w('arc', MAX_SKILL_LEVEL - 1)], [p('capacitor')]);
    const t = pairingHint(g, { type: 'weapon', id: 'arc', level: MAX_SKILL_LEVEL, isNew: false });
    expect(t?.tone).toBe('hot');
    expect(t?.text).toContain('next chest evolves it');
  });

  it('evolved weapons and other cards get no line', () => {
    expect(pairingHint(ctx([w('arc', 5, true)], []), { type: 'weapon', id: 'arc', level: 5, isNew: false })).toBeNull();
    expect(pairingHint(ctx([], []), { type: 'heal' } as never)).toBeNull();
  });
});
