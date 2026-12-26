import { adWord } from '../ads/ads';
import { GEAR, RARITIES, RARITY_COLORS } from '../meta/gear';
import type { RunRewards } from '../meta/profile';
import type { RunResult } from '../sim/game';
import { gearIcon, skillIcon } from '../render/icons';
import { BOSSES, RUN_LENGTH, WEAPONS, starTimes, type BossKind } from '../sim/data';
import { DAILY_TIERS } from '../sim/modes';

/** Headline for a run that wasn't won: leaving from the pause menu is a retreat, not a death. */
export const resultTitle = (r: { retreated?: boolean }) => (r.retreated ? 'RETREATED' : 'SIGNAL LOST');

/** "What got me, and what do I do about it" — one line, shown on a loss. */
export function deathTip(src?: string, boss?: string): [string, string] | null {
  if (!src) return null;
  const bn = boss ? BOSSES[boss as BossKind]?.name ?? 'The boss' : 'The boss';
  const T: Record<string, [string, string]> = {
    'boss-shot': [`${bn}'s spores`, 'Strafe sideways through the gaps in the fan instead of running straight back.'],
    'boss-aoe': [`${bn}'s strike zone`, 'Red circles land a moment later: step out as soon as they appear.'],
    'boss-line': [`${bn}'s charge`, 'The red lane shows where it will charge. Sidestep, then punish it.'],
    'boss-laser': [`${bn}'s laser`, 'Circle around the boss in the same direction the beam sweeps.'],
    'boss-touch': [bn, 'Bosses hit hard up close. Keep a little distance and let your weapons work.'],
    brute: ['a Brute', 'Brutes hit hardest. Kite them in wide circles rather than standing your ground.'],
    spitter: ['a Spitter', 'Keep moving and the acid lands where you were.'],
    shot: ['Spitter acid', 'Keep moving and the acid lands where you were.'],
    bloater: ['a Bloater', 'Bloaters burst when they die. Pop them at range.'],
    'bone-bloom': ['Bone Bloom', 'Leave the amber circle or crack the bone plates to stop the eruption.'],
    'bloater-pop': ['a Bloater burst', 'Bloaters burst when they die. Pop them at range.'],
    runner: ['Runners', 'Runners are fast but fragile. Area weapons like Arc or Napalm clear them.'],
    crawler: ['Crawlers', 'Crawlers swarm low. Blades and Plasma Field shred them.'],
    shambler: ['the horde', 'Move in big loops so the horde trails behind you in one clump.'],
  };
  return T[src] ?? ['the horde', 'Move in big loops so the horde trails behind you in one clump.'];
}
import { NATIVE } from '../native';
import { feedbackHref, rateUrl, shareGame } from '../support';
import { coin, controlsPicker, docLink, fmtNum, fmtTime, h, toast } from './dom';
import { nativePrivacyOptions, showNativePrivacyOptions } from '../native';

export function remainingTime(seconds: number) {
  return seconds > 0 && seconds < 1 ? 'Less than a second' : fmtTime(Math.ceil(seconds));
}

export function damageRows(damage: RunResult['damage']) {
  const rows = Object.entries(damage ?? {}).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((sum, [, amount]) => sum + amount, 0);
  return rows.map(([id, value]) => {
    const name = WEAPONS[id as keyof typeof WEAPONS]?.name ?? (id === 'emp' ? 'EMP' : id === 'sentry' ? 'Sentry' : 'Other');
    return { name, amount: Math.round(value).toLocaleString(), share: Math.round(100 * value / total) };
  });
}

function buildSummary(r: RunResult) {
  const rows = damageRows(r.damage);
  if (!rows.length) return null;
  return h('details.build-report',
    h('summary', `Top damage · ${rows[0].name} ${rows[0].share}%`),
    rows.map(row => h('div', h('span', row.name), h('b', `${row.amount} · ${row.share}%`))),
    r.nextEvolution ? h('p', 'Try next run · ' + r.nextEvolution) : null);
}

export function resultsModal(
  r: RunResult,
  rw: RunRewards,
  sectorName: string,
  onContinue: () => void,
  powerUp: string | null = null,
  onPowerUp: () => void = onContinue,
  onDoubleAd?: () => Promise<boolean>,
  onGunInfo?: (id: string) => void,
  retry?: () => void,
) {
  const title = rw.mode === 'endless' ? (rw.newBest ? 'NEW RECORD' : resultTitle(r)) : rw.mode === 'daily' ? (r.won ? 'CHALLENGE CLEARED' : 'CHALLENGE OVER') : rw.mode === 'outbreak' ? (r.won ? 'OUTBREAK CONTAINED' : 'OUTBREAK OVER') : r.won ? 'SECTOR CLEARED' : resultTitle(r);
  const color = r.won || (rw.mode === 'endless' && rw.newBest) ? '#43ffa4' : '#ff3b5c';
  const goldChip = h('div.reward', coin('gold'), `+${fmtNum(rw.gold)}`);
  const scrapChip = h('div.reward', coin('scrap'), `+${rw.scrap}`);
  const rewards: HTMLElement[] = [goldChip, h('div.reward', coin('xp'), `+${fmtNum(rw.xp)} XP`), scrapChip];
  if (rw.keys) rewards.push(h('div.reward', coin('key'), `+${rw.keys}`));
  for (const it of rw.items) {
    const d = GEAR[it.def];
    rewards.push(
      h(
        'div.reward',
        { style: { borderColor: RARITY_COLORS[it.rarity] } },
        h('img', { src: gearIcon(d.slot, RARITY_COLORS[it.rarity], it.def), style: { width: '26px', height: '26px' } }),
        h('span', { style: { color: RARITY_COLORS[it.rarity], fontSize: '12px' } }, `${RARITIES[it.rarity]} ${d.name}`),
      ),
    );
  }
  // stars: earned before (dim gold), earned this run (bright + "NEW"), not yet (grey)
  const LEN = r.runLength ?? RUN_LENGTH;
  const [S1, S2] = starTimes(LEN);
  const starDefs: [number, string][] = [
    [1, `Survive ${fmtTime(S1).replace(/^0/, '')}`],
    [2, `Survive ${fmtTime(S2).replace(/^0/, '')}`],
    [4, 'Clear'],
  ];
  const stars = rw.mode === 'daily'
    ? h(
        'div.res-stars',
        DAILY_TIERS.map((t) => {
          const has = r.score! >= t.score || (rw.tiersNew ?? []).includes(t.name);
          const isNew = (rw.tiersNew ?? []).includes(t.name);
          return h('div.rs' + (has ? '.on' : '') + (isNew ? '.new' : ''), { style: { '--tc': t.color } as any }, h('i'), h('small', `${t.name} ${Math.round(t.score / 1000)}K`), isNew ? h('b', 'NEW') : null);
        }),
      )
    : rw.mode === 'endless' || rw.mode === 'outbreak'
    ? null
    : h(
    'div.res-stars',
    starDefs.map(([bit, label]) => {
      const had = !!(rw.starsBefore & bit);
      const has = !!(rw.starsAfter & bit);
      return h('div.rs' + (has ? '.on' : '') + (has && !had ? '.new' : ''), h('i'), h('small', label), has && !had ? h('b', 'NEW') : null);
    }),
  );
  // the single most useful "what next" line
  let next = '';
  if (rw.mode === 'daily') {
    const nt = DAILY_TIERS.find((t) => (r.score ?? 0) < t.score);
    next = nt ? `${(nt.score - (r.score ?? 0)).toLocaleString()} points from ${nt.name}. Same run all day — try again!` : 'Gold tier! Come back tomorrow for a new challenge.';
  } else if (rw.mode === 'outbreak') {
    const o = rw.outbreak;
    next = o ? `${o.pts ? `+${o.pts} Outbreak point${o.pts === 1 ? '' : 's'}` : 'No points: survive 2:00 to score'} · ${o.total} this week${o.steps.length ? ` · unlocked: ${o.steps.join(', ')}` : ''}` : '';
  } else if (rw.mode === 'endless') next = rw.newBest ? 'New personal best!' : `Best score ${rw.prevBest.toLocaleString()}. Push a little further!`;
  else if (r.won) next = rw.unlockedSector ? 'Next sector unlocked. Keep the streak going!' : 'Cleared again. Push your score higher!';
  else if (r.bossLeft && !r.retreated) next = `${r.bossLeft.name} · ${r.bossLeft.percent}% HP left`;
  else if (r.time < S1) next = `${remainingTime(S1 - r.time)} short of your first star. ${powerUp ? 'Go again!' : 'Upgrade in the Armory, then go again!'}`;
  else if (r.time < S2) next = `${remainingTime(S2 - r.time)} short of the ${fmtTime(S2).replace(/^0/, '')} star!`;
  else next = r.time >= LEN ? 'Defeat the final boss to clear the sector.' : `${remainingTime(LEN - r.time)} until the final boss.`;
  if (rw.levelsGained) next += ` Account level up!`;
  if (rw.newCharacter) next += ` New courier unlocked: ${rw.newCharacter}! (Armory)`;
  if (rw.newLoadout) next += ` ${rw.newLoadout}`;
  return h(
    'div.modal.results',
    h('h2', { style: { color, textShadow: `0 0 24px ${color}` } }, title),
    h('div.sub', sectorName),
    h(
      'div.res-score',
      h('small', 'SCORE'),
      h('b', rw.score.toLocaleString()),
      rw.newBest ? h('span.best-badge', rw.prevBest ? 'NEW BEST!' : 'FIRST SCORE!') : h('span.prev', `Best ${rw.prevBest.toLocaleString()}`),
    ),
    stars,
    rw.newGun
      ? h(
          'div.new-gun',
          { style: { borderColor: WEAPONS[rw.newGun].color, cursor: onGunInfo ? 'pointer' : undefined }, onclick: onGunInfo ? () => onGunInfo(rw.newGun!) : undefined },
          h('img', { src: skillIcon(rw.newGun), alt: '' }),
          h('div', h('small', 'NEW GUN UNLOCKED'), h('b', { style: { color: WEAPONS[rw.newGun].color } }, WEAPONS[rw.newGun].name), h('span', 'Equipped for your next run · swap any time in the Armory'), onGunInfo ? h('span.ng-stats', 'Tap for stats ›') : null),
        )
      : null,
    h(
      'div.stats',
      h('div', h('b', fmtTime(r.elapsed ?? r.time)), h('span', 'Survived')),
      h('div', h('b', fmtNum(r.kills)), h('span', 'Kills')),
      h('div', h('b', r.level), h('span', 'Level')),
    ),
    buildSummary(r),
    h('div.rewards', rewards),
    h('div.next-goal', next),
    (() => {
      if (r.retreated && !r.won) return h('div.death-tip', h('small', 'You retreated'), h('span', 'Everything you earned this run is kept.'));
      const tip = r.won ? null : deathTip(r.killedBy, r.killedByBoss);
      return tip ? h('div.death-tip', h('small', `Downed by ${tip[0]}`), h('span', tip[1])) : null;
    })(),
    retry ? h('div.retry-row',
      h('button.btn.primary', { onclick: retry }, 'Retry sector'),
      powerUp ? h('button.btn.cyan', { onclick: onPowerUp }, 'Power up') : null) : null,
    powerUp && retry ? h('div.rp-hint', powerUp) : null,
    onDoubleAd && rw.gold > 0
      ? (() => {
          const btn = h('button.btn.cyan.ad-btn', { style: { margin: '8px auto 0' } }, h('span.ad-play', '▶'), `${adWord()} · Double rewards (+${fmtNum(rw.gold)} gold${rw.scrap ? `, +${rw.scrap} scrap` : ''})`) as HTMLButtonElement;
          btn.onclick = () =>
            onDoubleAd().then((ok) => {
              if (!ok) return;
              btn.disabled = true;
              // the chips above show the doubled totals too, so the numbers match what landed
              goldChip.replaceChildren(coin('gold'), `+${fmtNum(rw.gold * 2)}`);
              scrapChip.replaceChildren(coin('scrap'), `+${rw.scrap * 2}`);
              btn.replaceChildren(`✓ Rewards doubled: +${fmtNum(rw.gold * 2)} gold${rw.scrap ? `, +${rw.scrap * 2} scrap` : ''}`);
            });
          return h('div', { style: { textAlign: 'center' } }, btn);
        })()
      : null,
    retry ? h('button.btn.ghost.small', { onclick: onContinue }, 'Continue') :
    powerUp
      ? h(
          'div.res-powerup',
          h('small', 'Power up before your next try'),
          h('button.btn.cyan.big', { onclick: onPowerUp }, '⚡ Power Up'),
          h('div.rp-hint', powerUp),
          h('button.btn.ghost.small', { onclick: onContinue }, 'Continue'),
        )
      : h('div.actions', h('button.btn.primary.big', { onclick: onContinue }, 'Continue')),
  );
}

/** Android players on the website: invite them into the free Google Play beta. */
export function androidBetaModal(onGo: () => void, onLater: () => void) {
  return h(
    'div.modal',
    { onclick: onLater },
    h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation(), style: { textAlign: 'center' } },
      h('img', { src: './icon-192.png', alt: '', width: 84, height: 84, style: { borderRadius: '20px', boxShadow: '0 0 30px rgba(94,242,255,.35)' } }),
      h('h2', { style: { fontSize: '22px', marginTop: '12px' } }, 'Get the Android app (free beta)'),
      h('p', { style: { margin: '8px 0 4px', color: '#dfe6f2' } }, 'Full screen, faster, and your progress comes with you. Takes about a minute.'),
      h('p', { style: { margin: '0 0 14px', fontWeight: '700', color: '#ffd34d' } }, "Beta players get a Founder's Pack at launch"),
      h('button.btn.primary.big', { style: { width: '100%' }, onclick: onGo }, 'Show me how'),
      h('button.btn.small', { style: { width: '100%', marginTop: '10px' }, onclick: onLater }, 'Not now'),
    ),
  );
}

/**
 * Website version of the rating ask (the phone apps show the OS review sheet instead, with no
 * question first). Shown after a win to players who keep coming back; rate-limited by the caller.
 * Rate and Share sit side by side so nobody is steered by how they feel about the game.
 */
export function rateCardModal(onRate: () => void, onShare: () => void, onLater: () => void) {
  return h(
    'div.modal',
    { onclick: onLater },
    h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation(), style: { textAlign: 'center' } },
      h('img', { src: './icon-192.png', alt: '', width: 72, height: 72, style: { borderRadius: '18px', boxShadow: '0 0 30px rgba(94,242,255,.35)' } }),
      h('h2', { style: { fontSize: '22px', marginTop: '12px' } }, 'Nice run, courier'),
      h('p', { style: { margin: '8px 0 14px', color: '#dfe6f2' } }, 'Final Transmission is a small indie game. A rating or a share with a friend helps other players find it.'),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        h('button.btn.primary', { style: { flex: '1' }, onclick: onRate }, '★ Rate it'),
        h('button.btn', { style: { flex: '1' }, onclick: onShare }, 'Share'),
      ),
      h('button.btn.small', { style: { width: '100%', marginTop: '10px' }, onclick: onLater }, 'Not now'),
    ),
  );
}

/** One-time opt-in for reminders (phone apps). Nothing is scheduled unless they say yes. */
export function remindAskModal(onYes: () => void, onNo: () => void) {
  return h(
    'div.modal',
    { onclick: onNo },
    h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation(), style: { textAlign: 'center' } },
      h('h2', { style: { fontSize: '22px' } }, 'Want a heads-up?'),
      h('p', { style: { margin: '8px 0 6px', color: '#dfe6f2' } }, 'Get a ping when your Signal Relay is full and when new daily missions are up.'),
      h('p', { style: { margin: '0 0 14px', fontSize: '13px', color: '#8d97ab' } }, 'At most one a day, never at night. Change it any time in Settings.'),
      h('button.btn.primary.big', { style: { width: '100%' }, onclick: onYes }, 'Turn on reminders'),
      h('button.btn.small', { style: { width: '100%', marginTop: '10px' }, onclick: onNo }, 'No thanks'),
    ),
  );
}

/**
 * The one-time Starter Pack, offered after a sector clear (never during a run): a gentle nudge for
 * players who are clearly enjoying the game. "Not now" is as big as it needs to be, and the caller
 * rate-limits it (a few times total, days apart).
 */
export function starterOfferModal(lines: string[], priceLabel: string, onBuy: () => void, onLater: () => void) {
  return h(
    'div.modal',
    { onclick: onLater },
    h(
      'div.sheet.starter-offer',
      { onclick: (e: Event) => e.stopPropagation(), style: { textAlign: 'center' } },
      h('div.ps-head', h('small', 'SUPPLY DROP'), h('h2', { style: { fontSize: '24px' } }, 'Starter Pack')),
      h('p', { style: { margin: '6px 0 10px', color: '#dfe6f2' } }, 'Nice clear, courier. A one-time bundle to speed up the next sectors:'),
      h('ul.shop-lines', { style: { textAlign: 'left', margin: '0 auto 14px', maxWidth: '260px' } }, lines.map((l) => h('li', l))),
      h('button.btn.primary.big', { style: { width: '100%' }, onclick: onBuy }, `Get it · ${priceLabel}`),
      h('button.btn.small', { style: { width: '100%', marginTop: '10px' }, onclick: onLater }, 'Not now'),
      h('div.help', { style: { marginTop: '8px' } }, 'One per player. Everything in it can also be earned by playing.'),
    ),
  );
}

/** Offer to add the game to the home screen (shown after a win, where the browser supports one-tap install). */
export function installModal(keys: number, onInstall: () => void, onLater: () => void) {
  return h(
    'div.modal',
    { onclick: onLater },
    h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation(), style: { textAlign: 'center' } },
      h('img', { src: './icon-192.png', alt: '', width: 84, height: 84, style: { borderRadius: '20px', boxShadow: '0 0 30px rgba(94,242,255,.35)' } }),
      h('h2', { style: { fontSize: '22px', marginTop: '12px' } }, 'Keep Final Transmission one tap away'),
      h('p', { style: { margin: '8px 0 4px', color: '#dfe6f2' } }, 'Add it to your home screen: opens full screen, loads faster, and your progress comes with you.'),
      h('p', { style: { margin: '0 0 14px', fontWeight: '700', color: '#ffd34d' } }, `Bonus: ${keys} crate keys when you install`),
      h('button.btn.primary.big', { style: { width: '100%' }, onclick: onInstall }, 'Add to Home Screen'),
      h('button.btn.small', { style: { width: '100%', marginTop: '10px' }, onclick: onLater }, 'Not now'),
    ),
  );
}

/** Shown on return when the Signal Relay has been earning for a while: collect it in one tap. */
export function welcomeBackModal(hours: number, gold: number, scrap: number, onCollect: () => void, onDoubleAd?: () => Promise<boolean>) {
  const collect = h('button.btn.primary.big', { style: { width: '100%' }, onclick: onCollect }, 'Collect');
  let ad: HTMLButtonElement | null = null;
  if (onDoubleAd) {
    ad = h('button.btn.ad-btn', { style: { width: '100%', marginTop: '10px' } }, h('span.ad-play', '▶'), `${adWord()} · Collect ×2 (+${fmtNum(gold * 2)} gold)`) as HTMLButtonElement;
    ad.onclick = () => {
      ad!.disabled = true;
      onDoubleAd().then((ok) => {
        if (!ok) ad!.disabled = false;
      });
    };
  }
  return h(
    'div.modal',
    h(
      'div.sheet',
      { style: { textAlign: 'center' } },
      h('h2', { style: { fontSize: '24px', color: '#43ffa4' } }, 'WELCOME BACK'),
      h('p', { style: { margin: '8px 0 12px', color: '#dfe6f2' } }, `Your Signal Relay kept salvaging for ${hours >= 1 ? Math.floor(hours) + 'h' : Math.round(hours * 60) + 'm'} while you were away.`),
      h('div.rewards', { style: { justifyContent: 'center', marginBottom: '14px' } }, h('div.reward', coin('gold'), `+${fmtNum(gold)}`), h('div.reward', coin('scrap'), `+${scrap}`)),
      collect,
      ad,
    ),
  );
}

export function settingsModal(
  s: { sfx: boolean; music: boolean; haptics: boolean; controls?: string; autoBonus?: boolean; damageNumbers?: boolean },
  onToggle: (k: 'sfx' | 'music' | 'haptics' | 'autoBonus' | 'damageNumbers') => void,
  onReset: () => void,
  onClose: () => void,
  onControls: (m: 'drag' | 'left' | 'right') => void = () => {},
  graphics?: { on3d: boolean; toggle: () => void },
  cloud?: { status: string; open: () => void },
  stats?: { on: boolean; toggle: () => void },
  reminders?: { on: boolean; native: boolean; toggle: () => Promise<boolean> },
) {
  const toggle = (label: string, key: 'sfx' | 'music' | 'haptics' | 'autoBonus' | 'damageNumbers') => {
    const sw = h('span.sw' + (s[key] ? '.on' : ''));
    return h('button.toggle', { onclick: () => (onToggle(key), sw.classList.toggle('on')) }, label, sw);
  };
  let armed = false;
  const reset = h('button.btn.small', { style: { marginTop: '18px', color: '#ff3b5c' } }, 'Reset progress');
  reset.onclick = () => {
    if (!armed) {
      armed = true;
      reset.textContent = cloud ? 'Tap again to erase (undo later in Cloud save)' : 'Tap again to erase everything';
      return;
    }
    onReset();
  };
  return h(
    'div.modal',
    { onclick: onClose },
    h(
      'div.sheet',
      { onclick: (e: Event) => e.stopPropagation() },
      h('h2', { style: { fontSize: '22px' } }, 'Settings'),
      toggle('Sound effects', 'sfx'),
      toggle('Music', 'music'),
      toggle('Vibration', 'haptics'),
      toggle('Damage numbers', 'damageNumbers'),
      toggle('Auto bonus · heal below 70%, else gold', 'autoBonus'),
      graphics
        ? h('button.toggle', { onclick: graphics.toggle }, h('span', { style: { textAlign: 'left' } }, '3D graphics', h('small', { style: { display: 'block', fontSize: '11px', opacity: 0.65, fontWeight: 400 } }, graphics.on3d ? 'On · turn off for the classic 2D art' : 'Off · classic 2D art')), h('span.sw' + (graphics.on3d ? '.on' : '')))
        : null,
      cloud
        ? h('button.toggle', { onclick: cloud.open }, h('span', { style: { textAlign: 'left' } }, 'Cloud save', h('small', { style: { display: 'block', fontSize: '11px', opacity: 0.65, fontWeight: 400 } }, `${cloud.status} · play on any device`)), h('span.chev', '›'))
        : null,
      stats
        ? (() => {
            const sw = h('span.sw' + (stats.on ? '.on' : ''));
            return h('button.toggle', { onclick: () => (stats.toggle(), sw.classList.toggle('on')) }, h('span', { style: { textAlign: 'left' } }, 'Share anonymous stats', h('small', { style: { display: 'block', fontSize: '11px', opacity: 0.65, fontWeight: 400 } }, 'Helps balance the game · no names, no ads tracking')), sw);
          })()
        : null,
      reminders
        ? (() => {
            const sw = h('span.sw' + (reminders.on ? '.on' : ''));
            const sub = reminders.native ? 'Relay full · new daily missions · never at night' : 'Works in the iPhone and Android apps';
            return h(
              'button.toggle',
              { onclick: async () => sw.classList.toggle('on', await reminders.toggle()) },
              h('span', { style: { textAlign: 'left' } }, 'Reminders', h('small', { style: { display: 'block', fontSize: '11px', opacity: 0.65, fontWeight: 400 } }, sub)),
              sw,
            );
          })()
        : null,
      nativePrivacyOptions()
        ? h('button.toggle', { onclick: () => void showNativePrivacyOptions() }, h('span', { style: { textAlign: 'left' } }, 'Ad privacy choices', h('small', { style: { display: 'block', fontSize: '11px', opacity: 0.65, fontWeight: 400 } }, 'Change how ads may use your data')), h('span.chev', '›'))
        : null,
      controlsPicker(s.controls ?? 'drag', onControls),
      h('div.help', { style: { textAlign: 'center' } }, 'Ads are always optional bonuses. They never appear during a run, and skipping them costs you nothing.'),
      h('div', { style: { textAlign: 'center' } }, reset),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', marginTop: '12px' } },
        h('a.btn.small.ghost', { href: rateUrl(NATIVE, navigator.userAgent), target: '_blank', rel: 'noopener', style: { flex: '1', textAlign: 'center', textDecoration: 'none' } }, '★ Rate'),
        h('button.btn.small.ghost', { style: { flex: '1' }, onclick: async () => { const r = await shareGame(); if (r === 'copied') toast('Link copied. Paste it to a friend', '#43ffa4'); else if (r === 'failed') toast('Couldn’t share from here', '#8d97ab'); } }, 'Share'),
        h('a.btn.small.ghost', { href: feedbackHref(__APP_VERSION__.replace(/\.0$/, '')), style: { flex: '1', textAlign: 'center', textDecoration: 'none' } }, 'Feedback'),
      ),
      h('div.help', `Final Transmission · v${__APP_VERSION__.replace(/\.0$/, '')} · ${cloud ? 'progress backs up to the cloud' : 'progress is saved on this device'}`, ' · ', docLink('./guide.html', 'Guide', { color: 'inherit' }), ' · ', docLink('./about.html', 'About', { color: 'inherit' }), ' · ', docLink('./privacy.html', 'Privacy', { color: 'inherit' }), ' · ', docLink('./legal.html', 'Terms', { color: 'inherit' })),
      h('button.btn', { style: { width: '100%', marginTop: '12px' }, onclick: onClose }, 'Done'),
    ),
  );
}
