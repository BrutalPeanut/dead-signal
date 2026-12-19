/**
 * The preview site (deadsignal.info/test/) is built from the `test` branch with VITE_TEST=1.
 * It lives on the same origin as the real site, so it must never touch the real save, cloud sync or stats:
 * it plays on its own local save (KEY + ':test'), with sync and stats off, and shows a TEST BUILD tag.
 */
declare const __TEST__: boolean;
export const TEST_BUILD: boolean = typeof __TEST__ !== 'undefined' && __TEST__ === true;

/** Small corner tag so nobody mistakes the preview for the live game. */
export function showTestTag(version: string) {
  if (!TEST_BUILD || typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.textContent = `TEST BUILD ${version}`;
  el.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;padding:2px 8px;border-radius:6px;background:#b00020;color:#fff;font:700 11px system-ui,sans-serif;letter-spacing:.05em;pointer-events:none;opacity:.9';
  document.body.appendChild(el);
}
