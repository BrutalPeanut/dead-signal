import { describe, expect, it } from 'vitest';
import { needsFrameFocus } from '../src/input';

describe('keyboard focus in portal iframes', () => {
  it('takes focus on a tap only when embedded and unfocused', () => {
    expect(needsFrameFocus(true, false)).toBe(true);
    expect(needsFrameFocus(true, true)).toBe(false);
    expect(needsFrameFocus(false, false)).toBe(false);
  });
});
