// What is off while the page practises: the page is loaded again to start or leave, so the state
// is set once, before any screen is made.
import { showToast } from './toast.ts';

export const NOT_WHILE_PRACTISING = 'Not available while practising';

let practising = false;
let takesExport: () => boolean = () => false;

export function setPractising(on: boolean): void {
  practising = on;
}

export function isPractising(): boolean {
  return practising;
}

/** `takes` is asked when `Export` is pressed in the export window; false: the user is told that it was practice. */
export function onPracticeExport(takes: () => boolean): void {
  takesExport = takes;
}

/** What `Export` does in a practice, in place of queueing the video. */
export function exportInPractice(): void {
  if (!takesExport()) showToast('This was practice: no video was made.', 'info');
}

export function lockWhilePractising<T extends HTMLElement>(control: T): T {
  if (!practising) return control;
  control.setAttribute('aria-disabled', 'true');
  control.classList.add('is-practice-locked');
  control.dataset.tip = NOT_WHILE_PRACTISING;
  control.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );
  return control;
}
