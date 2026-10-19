/**
 * The library screen: the imported beatmap sets with their difficulties and
 * the replays of each difficulty, the replays whose beatmap is missing, the
 * import button (files can also be dropped anywhere on the window), the
 * playback options (skin, Auto's cursor and keys, 300 judgements) and the button that
 * plays the selected difficulty with Auto. The lists follow the library: they
 * are reloaded whenever the main process announces `library.changed`.
 */

import type {
  AutoCursorStyle,
  AutoKeyStyle,
  BeatmapSetInfo,
  DifficultyInfo,
  ImportResult,
  ReplayInfo,
} from '@ord/core';
import { el } from '../dom.ts';
import { bridge, call, onLibraryChanged } from '../library/ipc.ts';
import { DEFAULT_PREFS } from '../prefs.ts';
import type { Prefs } from '../prefs.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { showToast } from '../ui/toast.ts';
import { describeError, importSummary } from './messages.ts';
import { difficultyLabel, pickSkin, sortDifficulties, sortSets } from './library-model.ts';
import { groupReplays } from './replay-model.ts';
import type { ReplayGroups } from './replay-model.ts';
import { replayRow, unmatchedReplaysSection } from './replay-rows.ts';

/** A difficulty chosen in the list. */
export interface Selection {
  readonly setId: string;
  readonly filename: string;
}

interface PlayRequest extends Selection {
  /** "Artist - Title [Version]", for the playback's title while it loads. */
  readonly title: string;
  /** The replay to play; null plays Auto. */
  readonly replay: ReplayInfo | null;
}

export interface LibraryViewOptions {
  readonly prefs: Prefs;
  /** The difficulty selected when the screen was last shown. */
  readonly selection: Selection | null;
  onPrefsChange(prefs: Prefs): void;
  onPlay(request: PlayRequest): void;
}

const CURSOR_STYLES: readonly { value: AutoCursorStyle; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'lazer', label: 'lazer' },
  { value: 'dancer', label: 'Dancer' },
];

/** How the natural cursor uses its keys (the other cursors always alternate). */
const KEY_STYLES: readonly { value: AutoKeyStyle; label: string }[] = [
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'single', label: 'Single tap' },
  { value: 'alternate', label: 'Alternate' },
];

/** Elements that handle Enter themselves; elsewhere Enter plays. */
const ENTER_HANDLED_BY =
  'button, a, input, textarea, select, [contenteditable], [role="option"], [role="switch"], .menu';

/** Mounts the library screen into `root`; returns the function that takes it down again. */
export function mountLibrary(root: HTMLElement, options: LibraryViewOptions): () => void {
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let prefs: Prefs = { ...options.prefs };
  let sets: BeatmapSetInfo[] = [];
  let replays: ReplayGroups = { byBeatmap: new Map(), unmatched: [] };
  let selection: Selection | null = options.selection;
  let disposed = false;
  /** Numbers the refreshes in the order they start; only the latest one is shown. */
  let refreshesStarted = 0;
  /** The number of the refresh whose lists are shown. */
  let refreshShown = 0;
  /** A beatmap set just imported, to select as soon as a refresh lists it. */
  let pendingSetId: string | null = null;

  const update = (patch: Partial<Prefs>): void => {
    prefs = { ...prefs, ...patch };
    options.onPrefsChange(prefs);
  };

  const importButton = el(
    'button',
    {
      class: 'btn',
      attrs: {
        id: 'import-button',
        type: 'button',
        'data-tip': 'Import .osz, .osk and .osr files',
      },
    },
    [icon('upload'), 'Import…'],
  );
  importButton.addEventListener(
    'click',
    () => {
      void (async () => importPaths(await call('dialog.openImportFiles', {})))().catch(reportError);
    },
    listen,
  );
  const skinSelect = new Select<string>({
    label: 'Skin',
    prefix: 'Skin',
    name: 'skin',
    options: [{ value: prefs.skinId, label: '…' }],
    value: prefs.skinId,
    onChange: (skinId) => update({ skinId }),
  });
  const cursorSelect = new Select<AutoCursorStyle>({
    label: "Auto's cursor",
    prefix: 'Cursor',
    name: 'cursor',
    options: CURSOR_STYLES,
    value: prefs.autoCursorStyle,
    onChange: (autoCursorStyle) => {
      update({ autoCursorStyle });
      syncKeys();
    },
  });
  const keysSelect = new Select<AutoKeyStyle>({
    label: "Auto's keys (natural cursor)",
    prefix: 'Keys',
    name: 'keys',
    options: KEY_STYLES,
    value: prefs.autoKeys,
    onChange: (autoKeys) => update({ autoKeys }),
  });
  /** Only the natural cursor uses its keys as a player would; the others click on time. */
  function syncKeys(): void {
    keysSelect.setDisabled(
      prefs.autoCursorStyle !== 'natural',
      'Only the natural cursor chooses its keys; the others alternate them',
    );
  }
  syncKeys();
  const show300 = createSwitch({
    label: 'Show 300s',
    checked: prefs.showHit300,
    name: 'showHit300',
    onChange: (showHit300) => update({ showHit300 }),
  });
  const playButton = el(
    'button',
    {
      class: 'btn btn--primary',
      attrs: { id: 'play-button', type: 'button', 'data-kbd': 'Enter' },
    },
    [icon('play', 'solid'), 'Play with Auto'],
  );
  playButton.addEventListener('click', () => play(), listen);

  const list = el('div', {
    class: 'library-list list',
    attrs: {
      id: 'beatmap-sets',
      role: 'listbox',
      'aria-label': 'Beatmaps',
      'data-state': 'loading',
    },
  });
  const footer = el('div', { class: 'library-footer faint', attrs: { id: 'app-info' } });
  const screen = el('div', { class: 'library' }, [
    el('div', { class: 'toolbar' }, [
      el('span', { class: 'brand', text: 'osu-replay-director' }),
      el('span', { class: 'toolbar__sep' }),
      importButton,
      el('span', { class: 'toolbar__spacer' }),
      skinSelect.element,
      cursorSelect.element,
      keysSelect.element,
      show300,
      el('span', { class: 'toolbar__sep' }),
      playButton,
    ]),
    list,
    footer,
  ]);
  root.replaceChildren(screen);

  // ---- Data ----------------------------------------------------------------

  function reportError(error: unknown): void {
    if (disposed) return;
    console.error(error);
    showToast(describeError(error), 'error');
  }

  async function refresh(): Promise<void> {
    const number = ++refreshesStarted;
    const [nextSets, skins, nextReplays] = await Promise.all([
      call('library.listBeatmapSets', {}),
      call('library.listSkins', {}),
      call('library.listReplays', {}),
    ]);
    // A refresh that started later shows newer lists.
    if (disposed || number !== refreshesStarted) return;
    refreshShown = number;
    sets = sortSets(nextSets);
    replays = groupReplays(sets, nextReplays);
    skinSelect.setOptions(
      skins.map((skin) => ({
        value: skin.id,
        label: skin.builtin ? `${skin.name} (built-in)` : skin.name,
      })),
    );
    const skinId = pickSkin(skins, prefs.skinId, DEFAULT_PREFS.skinId);
    if (skinId !== null) {
      skinSelect.setValue(skinId);
      if (skinId !== prefs.skinId) update({ skinId });
    }
    const imported = pendingSetId === null ? null : firstDifficultyOf(pendingSetId);
    if (imported) pendingSetId = null;
    if (selection && !findDifficulty(selection)) selection = null;
    selection ??= firstSelection();
    renderList();
    if (imported) select(imported);
  }

  async function importPaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const refreshesBefore = refreshesStarted;
    const results: ImportResult[] = await call('library.import', { paths });
    if (disposed) return;
    for (const message of importSummary(results)) showToast(message.text, message.kind);
    // The main process announces the change, and the refresh that follows
    // selects the new set. When that refresh has already been shown, select it now.
    const firstSet = results.find((result) => result.ok && result.type === 'beatmapset');
    if (!firstSet?.ok) return;
    const imported = refreshShown > refreshesBefore ? firstDifficultyOf(firstSet.id) : null;
    if (imported) select(imported);
    else pendingSetId = firstSet.id;
  }

  /** The first difficulty of the listed set `setId`; null when it is not listed. */
  function firstDifficultyOf(setId: string): Selection | null {
    const set = sets.find((entry) => entry.id === setId);
    const difficulty = set ? sortDifficulties(set.difficulties)[0] : undefined;
    return set && difficulty ? { setId: set.id, filename: difficulty.filename } : null;
  }

  function findDifficulty(target: Selection): DifficultyInfo | null {
    const set = sets.find((entry) => entry.id === target.setId);
    return set?.difficulties.find((entry) => entry.filename === target.filename) ?? null;
  }

  function firstSelection(): Selection | null {
    const set = sets[0];
    return set ? firstDifficultyOf(set.id) : null;
  }

  // ---- List ----------------------------------------------------------------

  function select(next: Selection): void {
    selection = next;
    for (const row of list.querySelectorAll<HTMLElement>('[data-difficulty]')) {
      const selected = row.dataset.set === next.setId && row.dataset.difficulty === next.filename;
      row.setAttribute('aria-selected', String(selected));
      if (selected) row.scrollIntoView({ block: 'nearest' });
    }
    playButton.disabled = false;
  }

  /** Plays the selected difficulty with Auto, or with `replay`. */
  function play(replay: ReplayInfo | null = null): void {
    if (selection === null) return;
    const difficulty = findDifficulty(selection);
    if (!difficulty) return;
    options.onPlay({
      ...selection,
      title: `${difficulty.artist} - ${difficulty.title} [${difficulty.version}]`,
      replay,
    });
  }

  function renderList(): void {
    list.dataset.state = 'ready';
    list.dataset.count = String(sets.length);
    playButton.disabled = selection === null;
    const unmatched = unmatchedReplaysSection(replays.unmatched);
    if (sets.length === 0) {
      list.replaceChildren(
        el('div', { class: 'empty dropzone' }, [
          el('div', { class: 'empty__icon' }, [icon('music')]),
          el('h4', { text: 'No beatmaps yet' }),
          el('p', {
            text: 'Import .osz beatmap sets and .osk skins, or drop them anywhere on this window.',
          }),
        ]),
        ...unmatched,
      );
      return;
    }
    list.replaceChildren(
      ...sets.map((set) =>
        el('div', { class: 'library-set', attrs: { 'data-set-id': set.id } }, [
          el('div', { class: 'library-set__head' }, [
            el('span', { class: 'library-set__title', text: `${set.artist} - ${set.title}` }),
            el('span', { class: 'faint', text: set.creator }),
          ]),
          ...sortDifficulties(set.difficulties).flatMap((difficulty) => [
            difficultyRow(set, difficulty),
            ...(replays.byBeatmap.get(difficulty.md5) ?? []).map((replay) =>
              replayRow(replay, () => {
                select({ setId: set.id, filename: difficulty.filename });
                play(replay);
              }),
            ),
          ]),
        ]),
      ),
      ...unmatched,
    );
  }

  function difficultyRow(set: BeatmapSetInfo, difficulty: DifficultyInfo): HTMLElement {
    const selected = selection?.setId === set.id && selection.filename === difficulty.filename;
    const row = el(
      'div',
      {
        class: 'row',
        attrs: {
          role: 'option',
          tabindex: '0',
          'aria-selected': String(selected),
          'data-set': set.id,
          'data-difficulty': difficulty.filename,
        },
      },
      [
        el('span', { text: difficulty.version }),
        el('span', { class: 'end meta num', text: difficultyLabel(difficulty) }),
      ],
    );
    const target = { setId: set.id, filename: difficulty.filename };
    row.addEventListener('click', () => select(target));
    row.addEventListener('dblclick', () => {
      select(target);
      play();
    });
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        select(target);
        play();
      } else if (event.key === ' ') {
        event.preventDefault();
        select(target);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const rows = [...list.querySelectorAll<HTMLElement>('[data-difficulty]')];
        const next = rows[rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
        next?.focus();
      }
    });
    return row;
  }

  // Enter plays the selected difficulty from anywhere on the screen, as the
  // play button's shortcut says, except where Enter already means something:
  // on a focused control or row (they handle it themselves) and in an open menu.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.repeat || event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(ENTER_HANDLED_BY)) return;
      event.preventDefault();
      play();
    },
    listen,
  );

  // ---- Drag and drop ----------------------------------------------------------

  window.addEventListener(
    'dragover',
    (event) => {
      event.preventDefault();
      screen.classList.add('is-over');
    },
    listen,
  );
  window.addEventListener('dragleave', () => screen.classList.remove('is-over'), listen);
  window.addEventListener(
    'drop',
    (event) => {
      event.preventDefault();
      screen.classList.remove('is-over');
      const files = [...(event.dataTransfer?.files ?? [])];
      const paths = files.map((file) => bridge().pathForFile(file)).filter((path) => path !== '');
      importPaths(paths).catch(reportError);
    },
    listen,
  );

  // ---- Start ---------------------------------------------------------------------

  call('app.info', {}).then((info) => {
    if (disposed) return;
    footer.replaceChildren(
      el('span', { text: `Version ${info.version}`, attrs: { 'data-field': 'version' } }),
      el('span', { text: info.platform, attrs: { 'data-field': 'platform' } }),
      el('span', { class: 'mono', text: info.dataDir, attrs: { 'data-field': 'dataDir' } }),
    );
    footer.dataset.state = 'ready';
  }, reportError);
  refresh().catch(reportError);
  // Without the bridge (a plain browser) the calls above already report the problem.
  const stopListening = onLibraryChanged(window.ord, () => {
    refresh().catch(reportError);
  });

  return () => {
    disposed = true;
    stopListening();
    lifetime.abort();
    skinSelect.destroy();
    cursorSelect.destroy();
    keysSelect.destroy();
  };
}
