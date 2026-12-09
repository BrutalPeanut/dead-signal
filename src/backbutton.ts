/**
 * Android hardware/gesture Back. Pure decision so it can be tested: what should Back do right now?
 *  - a Terms / Privacy sheet is open: close it
 *  - in a run: pause; Back on the pause menu resumes; choice screens (level-up, chest, revive,
 *    results) ignore it so a pick is never skipped by accident
 *  - in the lobby: close the open sheet, else go back to the Deploy tab, else leave the app
 */
export interface BackState {
  mode: 'hub' | 'run';
  /** Key of the modal shown by the app ('pause', 'chest', 'results'...), '' when none. */
  modalFor: string;
  /** A .modal element is on screen (lobby sheets included). */
  modalOpen: boolean;
  /** A Terms / Privacy / Guide sheet is open on top. */
  docOpen: boolean;
  hubTab: string;
}

export type BackAction = 'closeDoc' | 'pause' | 'resume' | 'ignore' | 'closeModal' | 'tabHome' | 'exit';

export function backAction(s: BackState): BackAction {
  if (s.docOpen) return 'closeDoc';
  if (s.mode === 'run') {
    if (s.modalFor === 'pause') return 'resume';
    if (s.modalFor === '') return 'pause';
    return 'ignore';
  }
  if (s.modalFor !== '' || s.modalOpen) return 'closeModal';
  if (s.hubTab !== 'deploy') return 'tabHome';
  return 'exit';
}
