/** What Esc closes while the manual is open: what lies over it first, then the manual, then the screen's own. */

import { dialogHasKeys } from '../keys/control-keys.ts';
import { matchCommonShortcut } from '../keys/shortcuts.ts';
import { isAnythingHalfDone } from '../project/half-done.ts';
import { topPopup } from '../ui/dismiss.ts';
import { takeEscRepeats } from '../ui/held-press.ts';

function fieldTakesEscape(target: HTMLElement): boolean {
  if (target.closest('[data-takes-esc]') !== null) return true;
  // Chromium empties a search field at Esc.
  return target.matches('input[type="search"]') && (target as HTMLInputElement).value !== '';
}

export interface EscapedManual {
  readonly search: HTMLInputElement;
  emptySearch(): void;
  close(): void;
}

/**
 * Listens until `signal` aborts. In the capture phase of the body: after the drags, the "?"
 * popovers and the menus that take Esc on the window or the document, and before any control or
 * screen, so that one which stops its keys cannot keep the manual open.
 */
export function closeManualOnEscape(manual: EscapedManual, signal: AbortSignal): void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (event.isComposing || matchCommonShortcut(event, target) !== 'close') return;
    if (dialogHasKeys(target) || isAnythingHalfDone()) return;
    const popup = topPopup();
    // The button of a popup counts as inside it, but its keys do not reach the popup.
    const onButton = target.closest('[aria-expanded="true"]') !== null;
    if (popup?.isInside(target) && !onButton) return;
    if (popup === null && target !== manual.search && fieldTakesEscape(target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (popup !== null) popup.close('pointer');
    else if (target === manual.search && manual.search.value !== '') manual.emptySearch();
    else {
      manual.close();
      takeEscRepeats();
    }
  };
  document.body.addEventListener('keydown', onKey, { capture: true, signal });
}
