import { describe, expect, it } from 'vitest';
import { tooSlowFor3d, earlyTooSlowFor3d, EARLY_PROBE_MS } from '../src/perf';

describe('auto 2D on slow devices', () => {
  it('switches a slow 3D run to 2D', () => {
    expect(tooSlowFor3d(true, undefined, 200, 20000)).toBe(true); // 10 fps
  });
  it('keeps smooth 3D', () => {
    expect(tooSlowFor3d(true, undefined, 1100, 20000)).toBe(false); // 55 fps
  });
  it('ignores very short runs', () => {
    expect(tooSlowFor3d(true, undefined, 50, 5000)).toBe(false);
  });
  it('respects a player who chose 3D', () => {
    expect(tooSlowFor3d(true, '3d', 200, 20000)).toBe(false);
  });
  it('does nothing in 2D', () => {
    expect(tooSlowFor3d(false, undefined, 200, 20000)).toBe(false);
  });
});

describe('early auto 2D (first seconds)', () => {
  it('switches after a short probe when the scene is a slideshow', () => {
    expect(earlyTooSlowFor3d(true, undefined, 35, EARLY_PROBE_MS)).toBe(true); // 10 fps
    expect(earlyTooSlowFor3d(true, undefined, 70, 5000)).toBe(true); // 14 fps
  });
  it('leaves playable devices, short probes, 2D, and anyone who picked a renderer alone', () => {
    expect(earlyTooSlowFor3d(true, undefined, 100, EARLY_PROBE_MS)).toBe(false); // ~29 fps
    expect(earlyTooSlowFor3d(true, undefined, 10, 1000)).toBe(false); // not enough data yet
    expect(earlyTooSlowFor3d(false, undefined, 10, EARLY_PROBE_MS)).toBe(false);
    expect(earlyTooSlowFor3d(true, '3d', 10, EARLY_PROBE_MS)).toBe(false);
    expect(earlyTooSlowFor3d(true, '2d', 10, EARLY_PROBE_MS)).toBe(false);
  });
});
