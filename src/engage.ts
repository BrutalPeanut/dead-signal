/**
 * Store rating prompt and opt-in player reminders: the rules only (no DOM, no plugins), so they're
 * easy to test. main.ts decides when to call them; native.ts talks to the phone.
 *
 * Rating prompt
 *  - Only back in the lobby after a won run, never during a run, never after a loss, and never on
 *    a return where another offer (Starter Pack, Android beta, install) is already showing.
 *  - Only for players who are clearly into it: 3+ wins and a save at least a day old.
 *  - At most 3 asks a year, 60 days apart (Apple's own cap is 3 a year); stops for good once the
 *    player taps Rate. The phone apps open the OS review sheet straight away (Apple and Google
 *    don't allow a "do you like it?" question first); the website shows a small card.
 *
 * Reminders (phone apps only, off until the player turns them on)
 *  - Signal Relay full (8 h after the last collect) and "new daily missions" the next evening.
 *  - At most one a day, never between 21:00 and 09:00 local time, and only for the next two days:
 *    a player who stops opening the game stops getting them.
 */

export const RATE_KEY = 'ds.ratePrompt';
export const REMIND_KEY = 'ds.reminders';

export const RATE_MIN_WINS = 3;
export const RATE_MIN_AGE_MS = 864e5; // save at least a day old
export const RATE_GAP_MS = 60 * 864e5;
export const RATE_MAX_PER_YEAR = 3;

export interface RateState {
  /** Times (ms) the prompt was shown. */
  asked: number[];
  /** The player tapped Rate (web card) or the OS sheet was shown 3 times: never ask again. */
  done?: boolean;
}

export function rateGate(o: { now: number; state: RateState; won: boolean; wins: number; since?: number; otherOffer: boolean; portal: boolean }): boolean {
  if (o.portal || !o.won || o.otherOffer || o.state.done) return false;
  if (o.wins < RATE_MIN_WINS) return false;
  if (!o.since || o.now - o.since < RATE_MIN_AGE_MS) return false;
  const year = o.state.asked.filter((t) => o.now - t < 365 * 864e5);
  if (year.length >= RATE_MAX_PER_YEAR) return false;
  const last = Math.max(0, ...o.state.asked);
  return o.now - last >= RATE_GAP_MS;
}

export function readRate(raw: string | null): RateState {
  try {
    const v = JSON.parse(raw || '{}');
    const asked = Array.isArray(v?.asked) ? v.asked.filter((t: unknown) => typeof t === 'number' && isFinite(t)).slice(-10) : [];
    return { asked, ...(v?.done === true ? { done: true } : {}) };
  } catch {
    return { asked: [] };
  }
}

// ------------------------------------------------------------------ reminders

export interface RemindState {
  /** Reminders are on (the player said yes and the phone allowed notifications). */
  on: boolean;
  /** The one-time "want a heads-up?" question was shown (whatever they answered). */
  asked?: boolean;
}

export function readRemind(raw: string | null): RemindState {
  try {
    const v = JSON.parse(raw || '{}');
    return { on: v?.on === true, ...(v?.asked === true ? { asked: true } : {}) };
  } catch {
    return { on: false };
  }
}

/** Ask once, in the phone apps, on a later visit (save a day old) after a few runs. */
export function remindAskGate(o: { native: boolean; state: RemindState; runs: number; since?: number; now: number }): boolean {
  return o.native && !o.state.on && !o.state.asked && o.runs >= 3 && !!o.since && o.now - o.since >= 864e5;
}

export const QUIET_FROM = 21; // 9 PM
export const QUIET_TO = 9; // 9 AM
export const DAILY_HOUR = 18; // "new missions" reminder time, local
export const HORIZON_MS = 2 * 864e5;

export interface Reminder {
  id: number;
  at: number; // ms
  title: string;
  body: string;
}

/** Move a time out of quiet hours (21:00-09:00 local) to the next 09:00. */
export function outOfQuiet(t: number): number {
  const d = new Date(t);
  const hr = d.getHours();
  if (hr >= QUIET_FROM) {
    d.setDate(d.getDate() + 1);
    d.setHours(QUIET_TO, 0, 0, 0);
  } else if (hr < QUIET_TO) {
    d.setHours(QUIET_TO, 0, 0, 0);
  }
  return d.getTime();
}

const dayKey = (t: number) => new Date(t).toDateString();

/**
 * What to schedule when the player leaves the app. `relayAt` = last Relay collect (ms),
 * `relayCapH` = hours until it's full. Returns at most one reminder per local day, all inside the
 * next two days, sorted by time.
 */
export function planReminders(now: number, relayAt: number, relayCapH: number): Reminder[] {
  const out: Reminder[] = [];
  const full = relayAt + relayCapH * 3.6e6;
  // already full (or nearly) when they leave: they just saw it, so no "full" ping
  if (full - now > 30 * 60e3) {
    out.push({ id: 101, at: outOfQuiet(full), title: 'Your Signal Relay is full', body: `${relayCapH} hours of salvage are waiting. Collect it so it keeps earning.` });
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(DAILY_HOUR, 0, 0, 0);
  out.push({ id: 102, at: tomorrow.getTime(), title: 'New daily missions are up', body: 'Fresh missions and your sign-in reward are ready, courier.' });
  const seen = new Set<string>();
  return out
    .filter((r) => r.at > now && r.at - now <= HORIZON_MS)
    .sort((a, b) => a.at - b.at)
    .filter((r) => (seen.has(dayKey(r.at)) ? false : (seen.add(dayKey(r.at)), true)));
}

/** Notification ids this game uses (cancelled before rescheduling). */
export const REMINDER_IDS = [101, 102];
