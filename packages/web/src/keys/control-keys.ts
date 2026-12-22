/**
 * Which keys a focused control acts on itself. A panel or popover beside the player keeps
 * those keys from the player's shortcuts and lets every other key through, so that Space
 * still plays and pauses with the focus on, say, a slider.
 */

/** Keys a range slider moves itself with. */
const SLIDER_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/**
 * Whether the focused control `target` acts on `key` itself, so that the player must not act
 * on it as well: a slider on its arrows and paging keys, a field on everything typed into it,
 * a button on Space and Enter.
 */
export function controlUsesKey(target: Element | null, key: string): boolean {
  if (!target?.matches) return false;
  if (target.matches('input[type="range"]')) return SLIDER_KEYS.has(key);
  if (target.matches('input, textarea')) return true;
  // A file of the Media tab: Delete and Backspace take it out of the project.
  if (target.matches('[data-media]')) return key === 'Delete' || key === 'Backspace';
  if (target.matches('button, summary')) return key === ' ' || key === 'Enter';
  return false;
}

/**
 * As `controlUsesKey`, on a screen whose check boxes tick the rows of a list: a box keeps only
 * Space, and the other keys act on what it ticked.
 */
export function listControlUsesKey(target: Element | null, key: string): boolean {
  if (target?.matches?.('input[type="checkbox"]') === true) return key === ' ';
  return controlUsesKey(target, key);
}

/** Whether a dialog has the keyboard: `target` is in one, or one is open. */
export function dialogHasKeys(target: Element | null): boolean {
  return Boolean(target?.closest?.('dialog')) || document.querySelector('dialog[open]') !== null;
}

/**
 * Whether the control or popup `target` is in acts on `key` itself: an open listbox or menu takes
 * every key, and the rest are as `controlUsesKey` says.
 */
export function popupOrControlUsesKey(target: Element | null, key: string): boolean {
  return Boolean(target?.closest?.('select, .menu')) || controlUsesKey(target, key);
}

/**
 * Whether `target` is somewhere to type text (a text-like field, a text area, an editable
 * element): the keys that move its caret are its own then.
 */
export function isTextEntry(target: Element | null): boolean {
  if (!target?.matches) return false;
  return target.matches(
    'input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="color"], [type="file"], [type="image"]), textarea, [contenteditable]:not([contenteditable="false"])',
  );
}
