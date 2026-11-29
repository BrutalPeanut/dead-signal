/**
 * Slow-device check after a run: a 3D run with at least 15 s of measured play (frames slower than
 * 250 ms aren't counted, see main.ts) that averaged under 25 fps means this device should use the
 * classic 2D art. A player who picked 3D themselves in Settings ('3d') keeps it.
 */
export function tooSlowFor3d(is3d: boolean, setting: '3d' | '2d' | undefined, frames: number, ms: number): boolean {
  if (!is3d || setting === '3d' || ms < 15000) return false;
  return (frames * 1000) / ms < 25;
}

/**
 * Early check, a few seconds after the page loads (lobby or the first run's "drag to move" wait):
 * a 3D scene that can't hold 20 fps once warmed up won't get better, and players on such phones
 * leave in seconds. Only for players who haven't picked a renderer themselves.
 */
export const EARLY_PROBE_MS = 3500;
export function earlyTooSlowFor3d(is3d: boolean, setting: '3d' | '2d' | undefined, frames: number, ms: number): boolean {
  if (!is3d || setting !== undefined || ms < EARLY_PROBE_MS) return false;
  return (frames * 1000) / ms < 20;
}
