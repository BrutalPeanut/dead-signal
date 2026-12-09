/** Rate / share / feedback rows in Settings. Same on every edition; only the target differs. */
export const APP_STORE_ID = '6833741540';
export const PLAY_ID = 'info.deadsignal.game';
export const SUPPORT_EMAIL = 'deadsignalsupportchannel@gmail.com';
export const SHARE_URL = 'https://deadsignal.info/?utm_source=share';
export const SHARE_TEXT = 'Final Transmission: a free one-thumb zombie survivor. Play in your browser or on your phone.';

/**
 * Where "Rate this app" goes. The iPhone app and Play app open their own store page. On the web,
 * Android players get the Android page (Play isn't public until production) and everyone else the
 * App Store review page.
 */
export function rateUrl(native: '' | 'android' | 'ios', ua: string): string {
  if (native === 'android') return `https://play.google.com/store/apps/details?id=${PLAY_ID}`;
  if (native === '' && /Android/i.test(ua)) return './android.html';
  return `https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`;
}

/** mailto link for feedback; carries only the game version, never anything personal. */
export function feedbackHref(version: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Final Transmission feedback (v${version})`)}`;
}

/** Share sheet where the browser or phone has one; otherwise copy the link. Returns what happened. */
export async function shareGame(nav: Pick<Navigator, 'share' | 'clipboard'> = navigator): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (nav.share) {
      await nav.share({ title: 'Final Transmission', text: SHARE_TEXT, url: SHARE_URL });
      return 'shared';
    }
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return 'shared'; // they closed the sheet: not an error
  }
  try {
    await nav.clipboard.writeText(SHARE_URL);
    return 'copied';
  } catch {
    return 'failed';
  }
}
