/**
 * What a person who does not see the rows is told, and where the keyboard is, while the rows of
 * a watched folder are drawn again (they are, at every change of the folder and of the project):
 * - one place announces the folder's version and what is wrong with it, and it is the same element
 *   for good, so that a screen reader follows it; a version is announced when it changes, and
 *   what is wrong once, when it appears;
 * - the keyboard stays on the control it was on: when that control is gone or cannot be used any
 *   more (`›` at the newest version, `Use this version` once used) it goes to the nearest one;
 * - a control whose action is under way does nothing when it is clicked again, says it is busy
 *   and keeps the focus (`guardedButton`); when a row is gone (`Stop watching`) the keyboard goes
 *   to the next row, or to the control that makes a folder (`focusAfterRemoval`).
 */

import { el } from '../../dom.ts';
import { button } from '../panel/parts.ts';

/** The controls of the rows in the order they are reached; the nearest one takes the focus of a gone one. */
const CONTROLS = [
  'folder-previous',
  'folder-next',
  'folder-use',
  'folder-apply',
  'folder-open-again',
  'folder-save-layout',
  'folder-save-as',
  'folder-install',
  'folder-stop',
] as const;

let region: HTMLElement | null = null;

/** The one element that announces the folders (made when first needed, kept for the page's life). */
function liveRegion(): HTMLElement {
  if (region === null || !region.isConnected) {
    region = el('div', {
      class: 'sr-only',
      attrs: {
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': 'true',
        'data-studio': 'folder-live',
      },
    });
    document.body.append(region);
  }
  return region;
}

/** What was last said of each link, so that the same thing is not said again. */
const said = new Map<string, { version: string; problems: string }>();

/**
 * Announces the version `version` of the folder `name` when it is not the one said last, and the
 * lines `problems` when they are not those said last (nothing is said when they are gone).
 */
export function announceFolder(
  link: string,
  name: string,
  version: string,
  problems: readonly string[],
): void {
  const before = said.get(link);
  const now = { version, problems: problems.join('\n') };
  said.set(link, now);
  const live = liveRegion();
  if (before === undefined) {
    // First seen: the rows are new, not changed; only what is wrong is told.
    if (now.problems !== '') live.textContent = `${name}: ${problems.join('. ')}`;
    return;
  }
  if (now.problems !== '' && now.problems !== before.problems) {
    live.textContent = `${name}: ${problems.join('. ')}`;
  } else if (now.version !== before.version) {
    live.textContent = `${name}: ${version}`;
  } else if (now.problems === '' && before.problems !== '') {
    live.textContent = '';
  }
}

/** The control of the rows the keyboard was on last, while it is not known to have moved elsewhere. */
let last: { link: string; control: string } | null = null;

function controlOf(target: EventTarget | null): { link: string; control: string } | null {
  if (!(target instanceof HTMLElement)) return null;
  const rows = target.closest<HTMLElement>('[data-studio="style-folder"]');
  const control = target.dataset.studio;
  const link = rows?.dataset.link;
  return control === undefined || link === undefined ? null : { link, control };
}

let watching = false;

function watchFocus(): void {
  if (watching) return;
  watching = true;
  // A control that takes the focus is remembered; focus that goes to anything else is forgotten.
  document.addEventListener('focusin', (event) => {
    last = controlOf(event.target);
  });
}

/**
 * Called as the rows of `link` are drawn again: when the keyboard was on one of their controls,
 * it is put back on it (or on the nearest usable one) once the new rows are in the page.
 */
export function keepFocus(link: string, rows: HTMLElement): void {
  watchFocus();
  const wanted = last !== null && last.link === link ? last.control : null;
  if (wanted === null) return;
  const put = (): void => {
    // Only when the focus was lost with the old rows: otherwise the person went elsewhere. This is
    // asked once the new rows are in the page, not while they are made (the old ones are still
    // there then, and have the focus).
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost || !rows.isConnected) return;
    const at = CONTROLS.indexOf(wanted as (typeof CONTROLS)[number]);
    const order = at < 0 ? [] : [...CONTROLS.slice(0, at + 1).reverse(), ...CONTROLS.slice(at + 1)];
    for (const control of order) {
      const node = rows.querySelector<HTMLButtonElement>(`[data-studio="${control}"]`);
      if (node !== null && !node.disabled) {
        node.focus();
        return;
      }
    }
  };
  queueMicrotask(() => (rows.isConnected ? put() : requestAnimationFrame(put)));
}

/** The controls whose action is under way (`link` and control name). */
const busy = new Set<string>();

function markBusy(node: Element | null, on: boolean): void {
  if (node === null) return;
  if (on) {
    node.setAttribute('aria-busy', 'true');
    node.setAttribute('aria-disabled', 'true');
    node.classList.add('is-busy');
  } else {
    node.removeAttribute('aria-busy');
    node.removeAttribute('aria-disabled');
    node.classList.remove('is-busy');
  }
}

/**
 * A button of the rows of `link` that runs `run` (which does not fail) once at a time: a click
 * while it runs does nothing. The button says it is busy (`aria-busy`, `aria-disabled`; it is not
 * disabled, so the keyboard stays on it), also when the rows are drawn again meanwhile.
 */
export function guardedButton(
  link: string,
  text: string,
  control: string,
  run: () => Promise<void>,
): HTMLButtonElement {
  const key = `${link}\n${control}`;
  const node = button(text, control, () => {
    if (busy.has(key)) return;
    busy.add(key);
    markBusy(node, true);
    void run().finally(() => {
      busy.delete(key);
      markBusy(node, false);
      markBusy(
        document.querySelector(
          `[data-studio="style-folder"][data-link="${link}"] [data-studio="${control}"]`,
        ),
        false,
      );
    });
  });
  if (busy.has(key)) markBusy(node, true);
  return node;
}

/**
 * Once the rows of the folder `gone` are out of the page: the keyboard goes to the control `control`
 * of the rows of `next` (none: the element `fallback`, by its `data-studio`), if it was lost with
 * the rows.
 */
export function focusAfterRemoval(
  gone: string,
  next: string | null,
  control: string,
  fallback: string,
): void {
  let frames = 0;
  const step = (): void => {
    if (document.querySelector(`[data-studio="style-folder"][data-link="${gone}"]`) !== null) {
      if (frames++ < 60) requestAnimationFrame(step);
      return;
    }
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost) return;
    const target =
      (next === null
        ? null
        : document.querySelector<HTMLElement>(
            `[data-studio="style-folder"][data-link="${next}"] [data-studio="${control}"]`,
          )) ?? document.querySelector<HTMLElement>(`[data-studio="${fallback}"]`);
    target?.focus();
  };
  requestAnimationFrame(step);
}
