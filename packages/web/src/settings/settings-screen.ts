/**
 * The settings screen: a full page over the screen the user was on (the library or the player,
 * which stays as it was underneath and gets it back on closing), with the categories on the
 * left, a search box over all of them (`/` focuses it; the words found are marked, and the
 * categories show how many settings each has that match) and each setting with its "?" help.
 * The categories and their rows are listed in `setting-rows.ts`; each row's controls are built
 * by its category's module.
 *
 * Changes apply at once and are saved with the prefs (the page's owner applies them to the
 * screen behind, see `setSettingsHost`); there is no Save button. Esc or the close button goes
 * back. While the settings are open the screen behind takes no keys and no clicks.
 */

import type { Prefs } from '../prefs/prefs.ts';
import { helpButton } from '../help/help-button.ts';
import { queryWords } from '../help/search.ts';
import { el } from '../dom.ts';
import { describeError } from '../messages.ts';
import { icon } from '../ui/icons.ts';
import { NOT_WHILE_PRACTISING, isPractising } from '../ui/practice-lock.ts';
import { showToast } from '../ui/toast.ts';
import type { SettingsCategory } from './setting-rows.ts';
import type {
  SettingsContext,
  SettingsData,
  SettingsHost,
  ShortcutEditState,
  WizardState,
} from './settings-context.ts';
import { listenToKeys } from './settings-keys.ts';
import { startSettingsLoader } from './settings-loader.ts';
import { SettingsPage } from './settings-page.ts';

export type { SettingsCategory };

let host: SettingsHost | null = null;

/** Sets who owns the prefs and the screen behind the settings; done once by the page. */
export function setSettingsHost(next: SettingsHost): void {
  host = next;
}

/** The settings while they are open. */
let open: { show(category: SettingsCategory): void; close(): void } | null = null;
/** The category shown last, to open at the next time. */
let lastCategory: SettingsCategory = 'general';

/** Opens the settings at `category` (where they were last when absent); closing returns to where the user was. */
export function openSettings(category?: SettingsCategory): void {
  if (isPractising()) {
    showToast(NOT_WHILE_PRACTISING, 'info');
    return;
  }
  if (open !== null) {
    open.show(category ?? lastCategory);
    return;
  }
  if (host === null) throw new Error('The settings have no host.');
  open = mountSettings(host, category ?? lastCategory);
}

/** Closes the settings if they are open. */
export function closeSettings(): void {
  open?.close();
}

function mountSettings(
  owner: SettingsHost,
  first: SettingsCategory,
): { show(category: SettingsCategory): void; close(): void } {
  const lifetime = new AbortController();
  const data: SettingsData = {
    app: null,
    statuses: null,
    failures: new Map(),
    location: null,
    moveProblem: null,
    usage: null,
    mediaLibrary: null,
    api: null,
    updates: null,
    ffmpeg: null,
    ffmpegBusy: false,
    skins: null,
    skinsFound: null,
    layoutPresets: null,
  };
  const wizard: WizardState = {
    step: 1,
    clientId: '',
    secret: '',
    showSecret: false,
    testing: false,
    result: null,
    redo: false,
    keySteps: null,
    endKeySteps: null,
  };
  const shortcutEdit: ShortcutEditState = { recording: null, pending: null, refused: null };

  const ctx: SettingsContext = {
    host: owner,
    data,
    wizard,
    shortcuts: shortcutEdit,
    get words() {
      return queryWords(page.query);
    },
    signal: lifetime.signal,
    prefs: () => owner.prefs(),
    update(patch: Partial<Prefs>) {
      owner.setPrefs({ ...owner.prefs(), ...patch });
    },
    refreshRow: (id) => page.refreshRow(id),
    refresh: () => page.renderContent(),
    report(error: unknown) {
      if (lifetime.signal.aborted) return;
      console.error(error);
      showToast(describeError(error), 'error');
    },
  };
  const load = startSettingsLoader(ctx);
  const page = new SettingsPage(ctx, first, load, (category) => {
    lastCategory = category;
  });
  const { search } = page;

  const close = el(
    'button',
    {
      class: 'btn btn--ghost btn--sm',
      attrs: { type: 'button', 'data-settings': 'close', 'data-tip': 'Back', 'data-kbd': 'Esc' },
    },
    [icon('x'), 'Close'],
  );
  close.addEventListener('click', () => dispose());
  const screen = el(
    'div',
    {
      class: 'settings',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'Settings',
        'data-settings': 'screen',
      },
    },
    [
      el('header', { class: 'settings__top' }, [
        icon('settings'),
        el('h2', { text: 'Settings' }),
        helpButton('settings'),
        el('span', { class: 'settings__spacer' }),
        close,
      ]),
      el('div', { class: 'settings__body' }, [
        el('nav', { class: 'settings__nav', attrs: { 'aria-label': 'Categories' } }, [
          el('label', { class: 'input settings__search' }, [
            icon('search'),
            search,
            el('span', { class: 'kbd', text: '/' }),
          ]),
          page.nav,
        ]),
        page.content,
      ]),
    ],
  );

  listenToKeys(lifetime.signal, page, () => dispose());

  // ---- Open and close ----

  const app = document.querySelector<HTMLElement>('#app');
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const closed = owner.opened();
  if (app) {
    app.inert = true;
    app.classList.add('is-covered');
  }
  document.body.append(screen);
  page.show(first);

  function dispose(): void {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    screen.remove();
    if (app) {
      app.inert = false;
      app.classList.remove('is-covered');
    }
    open = null;
    closed();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  return { show: (category) => page.show(category), close: dispose };
}
