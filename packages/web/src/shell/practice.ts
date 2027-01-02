// How the page practises: it keeps where it was, has the main process change its services over
// and loads again; the bar on top says so and leaves, as Esc does when nothing else takes it.
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { holdSaves } from '../save-problems.ts';
import { blockInput } from '../ui/block-input.ts';
import { NOT_WHILE_PRACTISING, setPractising } from '../ui/practice-lock.ts';
import { showToast } from '../ui/toast.ts';
import './practice.css';

const RETURN_KEY = 'ord.practiceReturn';

export async function readPractising(): Promise<boolean> {
  const { practising } = await call('practice.state', {}).catch(() => ({ practising: false }));
  setPractising(practising);
  return practising;
}

/** What was kept to come back to when the practice started; null when nothing was. */
export function takeReturnPlace(): unknown {
  const text = sessionStorage.getItem(RETURN_KEY);
  sessionStorage.removeItem(RETURN_KEY);
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function changeToPractice(reloading: () => void): Promise<string | null> {
  // Once the main process answers with the new services, nothing of the ones before is to reach them.
  const release = holdSaves();
  try {
    await call('practice.start', {});
  } catch (error) {
    release();
    return describeError(error);
  }
  reloading();
  location.reload();
  return null;
}

/** Starts a practice; the page loads again when it has. Resolves with why it could not. */
export function startPractice(place: unknown): Promise<string | null> {
  return changeToPractice(() => sessionStorage.setItem(RETURN_KEY, JSON.stringify(place)));
}

/**
 * Has a new practice take the place of this one; `reloading` runs before the page loads again.
 * Resolves with why it could not, and this one goes on.
 */
export async function practiceAnew(reloading: () => void): Promise<string | null> {
  const unblock = blockInput('Going back…');
  const refused = await changeToPractice(reloading);
  if (refused !== null) unblock();
  return refused;
}

/** Leaves the practice, with what the page holds written first; the page loads again. */
export async function leavePractice(settle: () => Promise<unknown>): Promise<void> {
  const unblock = blockInput('Leaving the practice…');
  await settle();
  // Kept for good once it has left: the main process answers with the user's services again.
  const release = holdSaves();
  try {
    await call('practice.leave', {});
  } catch (error) {
    release();
    unblock();
    throw error;
  }
  location.reload();
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') === true;
}

const OPEN = 'dialog[open], [role="dialog"], .menu.is-open';

const somethingOpen = (): boolean =>
  [...document.querySelectorAll(OPEN)].some((open) => open.checkVisibility());

export function mountPracticeBar(settle: () => Promise<unknown>): {
  readonly element: HTMLElement;
  leave(): Promise<void>;
} {
  document.documentElement.toggleAttribute('data-practising', true);
  const leave = async (): Promise<void> => {
    await leavePractice(settle).catch((error: unknown) => {
      showToast(describeError(error), 'error');
    });
  };
  const button = el('button', {
    class: 'btn btn--sm',
    text: 'Leave',
    attrs: { type: 'button', 'data-action': 'practice-leave' },
  });
  button.addEventListener('click', () => void leave());
  const element = el('div', { class: 'practice-bar', attrs: { role: 'status' } }, [
    el('span', {
      class: 'practice-bar__text',
      text: 'Practice: sample beatmaps and replays. Nothing here is saved.',
    }),
    button,
  ]);
  document.body.prepend(element);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.repeat) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (somethingOpen()) return;
    // After the other listeners: the player's, added later, takes Esc to go back first.
    setTimeout(() => {
      if (!event.defaultPrevented) void leave();
    });
  });
  for (const type of ['dragenter', 'dragover', 'drop'] as const) {
    window.addEventListener(
      type,
      (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
        if (type === 'drop') showToast(NOT_WHILE_PRACTISING, 'info');
      },
      { capture: true },
    );
  }
  return { element, leave };
}
