// What is off while the page practises: the page is loaded again to start or leave, so the state
// is set once, before any screen is made.

export const NOT_WHILE_PRACTISING = 'Not available while practising';

let practising = false;

export function setPractising(on: boolean): void {
  practising = on;
}

export function isPractising(): boolean {
  return practising;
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
