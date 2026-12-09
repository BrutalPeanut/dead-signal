import { describe, expect, it } from 'vitest';
import { backAction, type BackState } from '../src/backbutton';
import { feedbackHref, rateUrl, shareGame } from '../src/support';

const base: BackState = { mode: 'hub', modalFor: '', modalOpen: false, docOpen: false, hubTab: 'deploy' };

describe('Android back button', () => {
  it('closes a Terms sheet first, even mid-run', () => {
    expect(backAction({ ...base, docOpen: true })).toBe('closeDoc');
    expect(backAction({ ...base, mode: 'run', docOpen: true })).toBe('closeDoc');
  });
  it('pauses a run, resumes from the pause menu, and never skips a choice screen', () => {
    expect(backAction({ ...base, mode: 'run' })).toBe('pause');
    expect(backAction({ ...base, mode: 'run', modalFor: 'pause', modalOpen: true })).toBe('resume');
    for (const k of ['levelup', 'chest', 'revive', 'results']) expect(backAction({ ...base, mode: 'run', modalFor: k, modalOpen: true })).toBe('ignore');
  });
  it('in the lobby: close sheet, then Deploy tab, then leave', () => {
    expect(backAction({ ...base, modalOpen: true })).toBe('closeModal');
    expect(backAction({ ...base, modalFor: 'settings', modalOpen: true })).toBe('closeModal');
    expect(backAction({ ...base, hubTab: 'gear' })).toBe('tabHome');
    expect(backAction(base)).toBe('exit');
  });
});

describe('rate / share / feedback', () => {
  it('rate target per edition', () => {
    expect(rateUrl('ios', '')).toContain('apps.apple.com/app/id6833741540?action=write-review');
    expect(rateUrl('android', '')).toContain('play.google.com/store/apps/details?id=info.deadsignal.game');
    expect(rateUrl('', 'Mozilla/5.0 (Linux; Android 14)')).toBe('./android.html');
    expect(rateUrl('', 'Mozilla/5.0 (Windows NT 10.0)')).toContain('apps.apple.com');
  });
  it('feedback mailto has only the version', () => {
    const h = feedbackHref('1.0.2');
    expect(h.startsWith('mailto:')).toBe(true);
    expect(decodeURIComponent(h)).toContain('feedback (v1.0.2)');
  });
  it('share falls back to copying the link', async () => {
    let copied = '';
    const nav = { clipboard: { writeText: async (t: string) => void (copied = t) } } as unknown as Navigator;
    expect(await shareGame(nav)).toBe('copied');
    expect(copied).toContain('utm_source=share');
    const sharing = { share: async () => {} , clipboard: nav.clipboard } as unknown as Navigator;
    expect(await shareGame(sharing)).toBe('shared');
    const cancelled = { share: async () => { throw new DOMException('x', 'AbortError'); }, clipboard: nav.clipboard } as unknown as Navigator;
    expect(await shareGame(cancelled)).toBe('shared');
  });
});
