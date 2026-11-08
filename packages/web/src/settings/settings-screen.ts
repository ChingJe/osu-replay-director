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

import type { IpcEventName, IpcEvents } from '@ord/core';
import { refreshUnusedFiles, unusedFilesControl } from './asset-rows.ts';
import { el } from '../dom.ts';
import { openShortcuts } from '../help/manual.ts';
import { highlightPieces, queryWords } from '../help/search.ts';
import { matchCommonShortcut } from '../keys/shortcuts.ts';
import { call, onEvent } from '../ipc.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { describeError } from '../messages.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { helpButton } from '../help/help-button.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { apiControl } from './api-wizard.ts';
import {
  arcControl,
  audioOffsetControl,
  autoCursorControl,
  automaticCursorSizeControl,
  backdropControl,
  backgroundDimControl,
  cursorSizeControl,
  ignoreBeatmapControl,
  detailSideControl,
  hit300Control,
  listStyleControl,
  skinControl,
  skipIntroControl,
  themeControl,
  volumeControl,
  volumeKeysControl,
} from './look-rows.ts';
import type {
  SettingsContext,
  SettingsData,
  SettingsHost,
  ShortcutEditState,
  WizardState,
} from './settings-context.ts';
import { CATEGORY_INFO, SETTINGS_CATEGORIES, SETTING_ROWS, rowMatches } from './setting-rows.ts';
import type { SettingRow, SettingsCategory } from './setting-rows.ts';
import { shortcutSearchText, shortcutsControl } from './shortcut-rows.ts';
import {
  cacheFolderControl,
  dataFolderControl,
  locationControl,
  privacyControl,
  sourceControl,
  usageControl,
  versionControl,
} from './system-rows.ts';
import { autoLoadLeaderboardControl } from './online-rows.ts';
import { libraryUseControl, settingsFileControl } from './portability-rows.ts';
import {
  audioCodecControl,
  codecControl,
  encoderControl,
  fileNameControl,
  findFfmpeg,
  ffmpegControl,
  fpsControl,
  loudnessControl,
  motionBlurControl,
  outputFolderControl,
  qualityControl,
  resolutionControl,
  usesFfmpeg,
} from './video-rows.ts';
import { cardTransitionControl } from './transition-rows.ts';

export { SETTINGS_CATEGORIES };
export type { SettingsCategory };

const CATEGORY_ICONS: Readonly<Record<SettingsCategory, IconName>> = {
  general: 'settings',
  folders: 'folder',
  library: 'folder-open',
  api: 'key-round',
  appearance: 'sliders-horizontal',
  playback: 'play',
  video: 'film',
  shortcuts: 'keyboard',
  privacy: 'lock',
};

type Builder = (ctx: SettingsContext) => HTMLElement;

/** Each row's controls; a row whose `shown` says no is left out (the codec with ffmpeg, say). */
const BUILDERS: Readonly<
  Record<string, { build: Builder; shown?: (ctx: SettingsContext) => boolean }>
> = {
  version: { build: versionControl },
  'data-folder': { build: dataFolderControl },
  'cache-folder': { build: cacheFolderControl },
  stable: { build: (ctx) => sourceControl(ctx, 'stable') },
  lazer: { build: (ctx) => sourceControl(ctx, 'lazer') },
  'read-only': {
    build: () => el('span', { class: 'setting-lock faint' }, [icon('lock'), 'Always']),
  },
  'library-location': { build: locationControl },
  'library-use': { build: libraryUseControl },
  'settings-file': { build: settingsFileControl },
  'disk-usage': { build: usageControl },
  'unused-files': { build: unusedFilesControl },
  api: { build: apiControl },
  'auto-load-leaderboard': { build: autoLoadLeaderboardControl },
  theme: { build: themeControl },
  'list-style': { build: listStyleControl },
  'detail-side': { build: detailSideControl },
  arc: { build: arcControl },
  backdrop: { build: backdropControl },
  skin: { build: skinControl },
  'auto-cursor': { build: autoCursorControl },
  'show-hit300': { build: hit300Control },
  'background-dim': { build: backgroundDimControl },
  'cursor-size': { build: cursorSizeControl },
  'automatic-cursor-size': { build: automaticCursorSizeControl },
  'skip-intro': { build: skipIntroControl },
  'ignore-beatmap-skin': { build: (ctx) => ignoreBeatmapControl(ctx, 'ignoreBeatmapSkin') },
  'ignore-beatmap-colours': { build: (ctx) => ignoreBeatmapControl(ctx, 'ignoreBeatmapColours') },
  'audio-offset': { build: audioOffsetControl },
  'ignore-beatmap-hitsounds': {
    build: (ctx) => ignoreBeatmapControl(ctx, 'ignoreBeatmapHitsounds'),
  },
  'volume-master': { build: (ctx) => volumeControl(ctx, 'master') },
  'volume-music': { build: (ctx) => volumeControl(ctx, 'music') },
  'volume-effects': { build: (ctx) => volumeControl(ctx, 'effects') },
  'volume-keys': { build: volumeKeysControl },
  encoder: { build: encoderControl },
  codec: { build: codecControl, shown: (ctx) => !usesFfmpeg(ctx) },
  ffmpeg: { build: ffmpegControl, shown: usesFfmpeg },
  resolution: { build: resolutionControl },
  fps: { build: fpsControl },
  quality: { build: qualityControl },
  'motion-blur': { build: motionBlurControl },
  'audio-codec': { build: audioCodecControl },
  'card-transition': { build: cardTransitionControl },
  loudness: { build: loudnessControl },
  'output-folder': { build: outputFolderControl },
  'file-name': { build: fileNameControl },
  shortcuts: { build: shortcutsControl },
  privacy: { build: privacyControl },
};

/** Text a row shows beyond its label and description, that the search also finds. */
function searchExtra(row: SettingRow): string {
  return row.id === 'shortcuts' ? shortcutSearchText() : '';
}

let host: SettingsHost | null = null;

/** Sets who owns the prefs and the screen behind the settings; done once by the page. */
export function setSettingsHost(next: SettingsHost): void {
  host = next;
}

/** The settings while they are open. */
let open: { show(category: SettingsCategory): void } | null = null;
/** The category shown last, to open at the next time. */
let lastCategory: SettingsCategory = 'general';

/** Opens the settings at `category` (where they were last when absent); closing returns to where the user was. */
export function openSettings(category?: SettingsCategory): void {
  if (open !== null) {
    open.show(category ?? lastCategory);
    return;
  }
  if (host === null) throw new Error('The settings have no host.');
  open = mountSettings(host, category ?? lastCategory);
}

function mountSettings(
  owner: SettingsHost,
  first: SettingsCategory,
): { show(category: SettingsCategory): void } {
  const lifetime = new AbortController();
  const data: SettingsData = {
    app: null,
    statuses: null,
    location: null,
    locationError: null,
    moveProblem: null,
    usage: null,
    unusedFiles: null,
    api: null,
    ffmpeg: null,
    ffmpegBusy: false,
    skins: null,
  };
  const wizard: WizardState = {
    step: 1,
    clientId: '',
    secret: '',
    showSecret: false,
    testing: false,
    result: null,
    redo: false,
  };
  const shortcutEdit: ShortcutEditState = { recording: null, pending: null, refused: null };
  let category = first;
  let query = '';

  const ctx: SettingsContext = {
    host: owner,
    data,
    wizard,
    shortcuts: shortcutEdit,
    get words() {
      return queryWords(query);
    },
    signal: lifetime.signal,
    prefs: () => owner.prefs(),
    update(patch: Partial<Prefs>) {
      owner.setPrefs({ ...owner.prefs(), ...patch });
    },
    refreshRow,
    refresh: () => renderContent(),
    report(error: unknown) {
      if (lifetime.signal.aborted) return;
      console.error(error);
      showToast(describeError(error), 'error');
    },
  };

  // ---- The page ----

  const search = el('input', {
    attrs: {
      id: 'settings-search',
      type: 'search',
      placeholder: 'Search settings',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Search settings',
    },
  });
  const nav = el('div', { class: 'settings__cats', attrs: { role: 'list' } });
  const page = el('div', { class: 'settings__page' });
  const content = el('main', { class: 'settings__content', attrs: { id: 'settings-content' } }, [
    page,
  ]);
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
          nav,
        ]),
        content,
      ]),
    ],
  );

  search.addEventListener('input', () => {
    query = search.value;
    content.scrollTop = 0;
    renderContent();
  });

  // ---- Rendering ----

  function visibleRows(): SettingRow[] {
    return SETTING_ROWS.filter((row) => BUILDERS[row.id]?.shown?.(ctx) ?? true);
  }

  function marked(text: string, words: readonly string[]): (Node | string)[] {
    return highlightPieces(text, words).map((piece) =>
      piece.hit ? el('mark', { text: piece.text }) : piece.text,
    );
  }

  function rowElement(row: SettingRow, words: readonly string[]): HTMLElement {
    const builder = BUILDERS[row.id]!;
    const label = el('div', { class: 'setting__label' }, [
      el('span', {}, marked(row.label, words)),
      helpButton(row.help),
    ]);
    const text = el('div', { class: 'setting__text' }, [label]);
    if (row.description) {
      text.append(el('p', { class: 'setting__desc' }, marked(row.description, words)));
    }
    return el(
      'div',
      {
        class: `setting${row.wide ? ' setting--wide' : ''}`,
        attrs: { id: `setting-${row.id}`, 'data-setting': row.id },
      },
      [text, el('div', { class: 'setting__control' }, [builder.build(ctx)])],
    );
  }

  function renderNav(
    words: readonly string[],
    counts: ReadonlyMap<SettingsCategory, number>,
  ): void {
    nav.replaceChildren(
      ...SETTINGS_CATEGORIES.map((id) => {
        const count = counts.get(id) ?? 0;
        const button = el(
          'button',
          {
            class: 'settings__cat',
            attrs: {
              type: 'button',
              role: 'listitem',
              'data-category': id,
              'aria-current': String(words.length === 0 && id === category),
            },
          },
          [icon(CATEGORY_ICONS[id]), el('span', { text: CATEGORY_INFO[id].title })],
        );
        if (words.length > 0) {
          button.classList.toggle('is-empty', count === 0);
          if (count > 0)
            button.append(el('span', { class: 'settings__count num', text: String(count) }));
        }
        button.addEventListener('click', () => show(id));
        return button;
      }),
    );
  }

  /** Builds the page again: the category, or the search's results. */
  function renderContent(): void {
    const focus = focusPlace();
    const words = queryWords(query);
    const rows = visibleRows();
    const found =
      words.length === 0 ? [] : rows.filter((row) => rowMatches(row, words, searchExtra(row)));
    const counts = new Map<SettingsCategory, number>();
    for (const row of found) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
    for (const shown of counts.keys()) load(shown);
    renderNav(words, counts);
    const children: HTMLElement[] = [];
    if (words.length > 0) {
      children.push(
        el('h2', { text: 'Search results' }),
        el('p', {
          class: 'settings__lead',
          attrs: { 'data-field': 'search-count' },
          text: `${found.length} setting${found.length === 1 ? '' : 's'} matching “${query.trim()}” in every category.`,
        }),
      );
      if (found.length === 0) {
        children.push(
          el('p', {
            class: 'settings__none faint',
            text: 'No settings match. Try “fps”, “keychain”, “lazer” or “blur”.',
          }),
        );
      }
      let shown: SettingsCategory | null = null;
      for (const row of found) {
        if (row.category !== shown) {
          shown = row.category;
          const link = el('button', {
            class: 'settings__group link-btn',
            text: CATEGORY_INFO[row.category].title,
            attrs: { type: 'button', 'data-result-category': row.category },
          });
          const target = row.category;
          link.addEventListener('click', () => show(target));
          children.push(link);
        }
        children.push(rowElement(row, words));
      }
    } else {
      const info = CATEGORY_INFO[category];
      children.push(
        el('h2', { text: info.title }),
        el('p', { class: 'settings__lead', text: info.lead }),
      );
      let group: string | undefined;
      for (const row of rows.filter((candidate) => candidate.category === category)) {
        if (row.group !== undefined && row.group !== group) {
          group = row.group;
          children.push(el('div', { class: 'section-label settings__section', text: row.group }));
        }
        children.push(rowElement(row, words));
      }
    }
    page.dataset.category = words.length > 0 ? 'search' : category;
    page.replaceChildren(...children);
    restoreFocus(focus);
  }

  /** Builds one row again, in place, keeping the focus where it was. */
  function refreshRow(id: string): void {
    if (lifetime.signal.aborted) return;
    const current = page.querySelector<HTMLElement>(`[data-setting="${id}"]`);
    const row = SETTING_ROWS.find((candidate) => candidate.id === id);
    if (!current || !row) return;
    const focus = focusPlace();
    current.replaceWith(rowElement(row, queryWords(query)));
    restoreFocus(focus);
  }

  /** Which control of which row has the focus, to find it again after the row is rebuilt. */
  function focusPlace(): { row: string; index: number } | null {
    const active = document.activeElement;
    const row =
      active instanceof HTMLElement ? active.closest<HTMLElement>('[data-setting]') : null;
    if (!row || !page.contains(row)) return null;
    const index = [...row.querySelectorAll<HTMLElement>(FOCUSABLE)].indexOf(active as HTMLElement);
    return { row: row.dataset.setting!, index };
  }

  function restoreFocus(place: { row: string; index: number } | null): void {
    if (place === null) return;
    const row = page.querySelector<HTMLElement>(`[data-setting="${place.row}"]`);
    const targets = row ? [...row.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
    (targets[place.index] ?? targets[0])?.focus({ preventScroll: true });
  }

  function show(next: SettingsCategory): void {
    category = next;
    lastCategory = next;
    query = '';
    search.value = '';
    content.scrollTop = 0;
    renderContent();
    nav.querySelector<HTMLElement>(`[data-category="${next}"]`)?.focus({ preventScroll: true });
    load(next);
  }

  // ---- What the main process tells ----

  const loaded = new Set<string>();
  /** Asks once for what `next`'s rows show (everything when searching would be too much). */
  function load(next: SettingsCategory): void {
    const once = (key: string, run: () => void): void => {
      if (loaded.has(key)) return;
      loaded.add(key);
      run();
    };
    const fetch = <T>(
      request: Promise<T>,
      apply: (value: T) => void,
      rows: readonly string[],
    ): void => {
      request
        .then((value) => {
          if (lifetime.signal.aborted) return;
          apply(value);
          for (const id of rows) refreshRow(id);
        })
        .catch((error: unknown) => ctx.report(error));
    };
    once('app', () =>
      fetch(call('app.info', {}), (app) => (data.app = app), ['version', 'data-folder']),
    );
    if (next === 'library' || next === 'general') {
      once('location', () =>
        call('library.location', {})
          .then((location) => {
            data.location = location;
          })
          .catch((error: unknown) => {
            data.locationError = describeError(error);
          })
          .finally(() => {
            refreshRow('library-location');
            refreshRow('data-folder');
          }),
      );
    }
    if (next === 'library') {
      once('usage', () =>
        fetch(call('storage.usage', {}), (usage) => (data.usage = usage), ['disk-usage']),
      );
      once('unused-files', () => refreshUnusedFiles(ctx));
    }
    if (next === 'folders')
      once('sources', () =>
        fetch(call('sources.status', {}), (statuses) => (data.statuses = statuses), [
          'stable',
          'lazer',
        ]),
      );
    if (next === 'api' || next === 'privacy')
      once('api', () =>
        fetch(call('osuApi.status', {}), (api) => (data.api = api), ['api', 'privacy']),
      );
    if (next === 'playback')
      once('skins', () =>
        fetch(call('library.listSkins', {}), (skins) => (data.skins = skins), ['skin']),
      );
    if (next === 'video' && usesFfmpeg(ctx))
      once('ffmpeg', () => findFfmpeg(ctx, () => call('ffmpeg.status', {})));
  }

  const listen = <K extends IpcEventName>(
    name: K,
    apply: (payload: IpcEvents[K]) => void,
    rows: readonly string[],
  ): void => {
    const stop = onEvent(window.ord, name, (payload) => {
      apply(payload);
      for (const id of rows) refreshRow(id);
    });
    lifetime.signal.addEventListener('abort', stop);
  };
  listen('sources.changed', ({ statuses }) => (data.statuses = statuses), ['stable', 'lazer']);
  listen('osuApi.changed', (status) => (data.api = status), ['api', 'privacy']);

  // ---- Keys ----

  // The screen behind gets no key while the settings are open (its handlers listen on the
  // window, after this one on the document).
  document.addEventListener(
    'keydown',
    (event) => {
      event.stopPropagation();
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      // A dialog over the settings (the move, a confirmation), a menu or a popover keeps its keys.
      // A dialog just closed may keep the focus until it is removed: its keys are the settings'.
      if (
        target?.closest('dialog[open], .menu') ||
        document.querySelector('dialog[open], .popover.is-open')
      )
        return;
      if (target?.closest('[data-manual="drawer"]')) return;
      if (!event.repeat && matchCommonShortcut(event, target) === 'shortcuts') {
        event.preventDefault();
        openShortcuts(null);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (target === search && search.value !== '') {
          search.value = '';
          query = '';
          renderContent();
        } else {
          dispose();
        }
        return;
      }
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !controlUsesKey(target, event.key)
      ) {
        event.preventDefault();
        search.focus();
        search.select();
      }
    },
    { signal: lifetime.signal },
  );

  // ---- Open and close ----

  const app = document.querySelector<HTMLElement>('#app');
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const closed = owner.opened();
  if (app) {
    app.inert = true;
    app.classList.add('is-covered');
  }
  document.body.append(screen);
  show(first);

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

  return { show };
}

/** What can take the focus in a row. */
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';
