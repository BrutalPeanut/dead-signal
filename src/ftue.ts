/**
 * First-run funnel: milestones of a player's very first run, each reported once as a stats feature
 * (`ftue:<step>`), so stats.ftue shows exactly where new players stop: landed → moved → first kill →
 * first level-up → 30/60/90 s → won / died / retreated → came back for a second run.
 */
export const FTUE_STEPS = ['moved', 'kill', 'levelup', 't30', 't60', 't90'] as const;
export type FtueStep = (typeof FTUE_STEPS)[number];

export interface FtueView {
  moved: boolean;
  kills: number;
  level: number;
  time: number;
}

/** Milestones reached so far, in order. */
export function ftueReached(v: FtueView): FtueStep[] {
  const out: FtueStep[] = [];
  if (v.moved) out.push('moved');
  if (v.kills > 0) out.push('kill');
  if (v.level >= 2) out.push('levelup');
  if (v.time >= 30) out.push('t30');
  if (v.time >= 60) out.push('t60');
  if (v.time >= 90) out.push('t90');
  return out;
}

/** How a first run ended, for the funnel. */
export function ftueEnd(won: boolean, retreated: boolean): 'won' | 'died' | 'retreat' {
  return won ? 'won' : retreated ? 'retreat' : 'died';
}
