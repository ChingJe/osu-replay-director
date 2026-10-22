/**
 * The library screen: the beatmap sets of every source (imported, and the
 * local osu! stable and lazer folders) with their difficulties and the
 * replays of each difficulty, the replays whose beatmap is missing, the
 * source chips that filter them, the import button (files can also be
 * dropped anywhere on the window), Rescan, the osu! folder settings and the
 * appearance (theme and layout), the playback options (skin, Auto's cursor,
 * 300 judgements) and the button
 * that plays the selected difficulty with Auto (the natural cursor's keys and
 * other options are set in the player). The lists follow the library: they
 * are reloaded whenever the main process announces
 * `library.changed`. With no osu! found and nothing imported, a welcome with
 * ways to start replaces the list.
 */

import type {
  AutoCursorStyle,
  BeatmapSetInfo,
  DifficultyInfo,
  ImportResult,
  LocalSourceStatus,
  ReplayInfo,
  SkinInfo,
} from '@ord/core';
import { parseLibraryId } from '@ord/core';
import { el } from '../dom.ts';
import { bridge, call, onLibraryChanged } from '../library/ipc.ts';
import { DEFAULT_PREFS } from '../prefs.ts';
import type { Prefs } from '../prefs.ts';
import { openAppearanceDialog } from '../ui/appearance-dialog.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import { helpButton } from '../ui/help.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { showToast } from '../ui/toast.ts';
import { describeError, importSummary } from './messages.ts';
import { difficultyLabel, pickSkin, sortDifficulties, sortSets } from './library-model.ts';
import { openFoldersDialog } from './folders-dialog.ts';
import { onboarding } from './onboarding.ts';
import { difficultyKey } from '../library/library-index.ts';
import { groupReplays } from './replay-model.ts';
import type { ReplayGroups } from './replay-model.ts';
import { replayRow, unmatchedReplaysSection } from './replay-rows.ts';
import { itemBadges } from './source-badges.ts';
import { filterBySource, showsOnboarding, sourceCounts } from './source-model.ts';
import type { FilterSource } from './source-model.ts';
import { SourcesBar } from './sources-bar.ts';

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

/** Where the user was in the list, to come back to after a playback. */
export interface LibraryPosition {
  /** The selected difficulty. */
  readonly selection: Selection | null;
  /** How far the list was scrolled, in CSS pixels. */
  readonly scrollTop: number;
}

export interface LibraryViewOptions {
  readonly prefs: Prefs;
  /** Where the user was when the screen was last shown; null the first time. */
  readonly position: LibraryPosition | null;
  /** The screen is taken down (a playback starts): where the user was, to give back later. */
  onLeave(position: LibraryPosition): void;
  onPrefsChange(prefs: Prefs): void;
  onPlay(request: PlayRequest): void;
}

const CURSOR_STYLES: readonly { value: AutoCursorStyle; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'lazer', label: 'lazer' },
  { value: 'dancer', label: 'Dancer' },
];

/** Elements that handle Enter themselves; elsewhere Enter plays. */
const ENTER_HANDLED_BY =
  'button, a, input, textarea, select, [contenteditable], [role="option"], [role="switch"], .menu';

/** Mounts the library screen into `root`; returns the function that takes it down again. */
export function mountLibrary(root: HTMLElement, options: LibraryViewOptions): () => void {
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let prefs: Prefs = { ...options.prefs };
  /** Every listed set, sorted; `sets` are those the source chips let through. */
  let allSets: BeatmapSetInfo[] = [];
  let sets: BeatmapSetInfo[] = [];
  let allReplays: ReplayInfo[] = [];
  let replays: ReplayGroups = { byBeatmap: new Map(), unmatched: [] };
  let statuses: readonly LocalSourceStatus[] | null = null;
  let filter: ReadonlySet<FilterSource> = new Set();
  let selection: Selection | null = options.position?.selection ?? null;
  /** The scroll position to restore once the list is first shown. */
  let restoreScroll: number | null = options.position?.scrollTop ?? null;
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
  const pickFiles = (): void => {
    void (async () => importPaths(await call('dialog.openImportFiles', {})))().catch(reportError);
  };
  importButton.addEventListener('click', pickFiles, listen);
  const showFolders = (): void => openFoldersDialog({ statuses, onError: reportError });
  const gearButton = el('button', {
    class: 'icon-btn',
    attrs: {
      id: 'settings-button',
      type: 'button',
      'aria-label': 'Settings',
      'data-tip': 'Settings',
    },
  });
  gearButton.append(icon('settings'));
  attachDropdown(gearButton, [
    { label: 'osu! folder settings…', icon: 'folder', name: 'osu-folders', run: showFolders },
    {
      label: 'Appearance…',
      icon: 'sliders-horizontal',
      name: 'appearance',
      run: () =>
        openAppearanceDialog({
          appearance: prefs.appearance,
          onChange: (appearance) => update({ appearance }),
        }),
    },
  ]);
  const sourcesBar: SourcesBar = new SourcesBar({
    onFilterChange(selected) {
      filter = selected;
      applyFilter();
      renderList();
    },
    onStatuses(next) {
      const wasOnboarding = showsOnboarding(statuses, allSets, allReplays);
      statuses = next;
      if (showsOnboarding(statuses, allSets, allReplays) !== wasOnboarding) renderList();
    },
    onError: (error) => reportError(error),
  });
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
    value: prefs.auto.cursor.style,
    onChange: (style) =>
      update({ auto: { ...prefs.auto, cursor: { ...prefs.auto.cursor, style } } }),
  });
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
  const countText = el('span', { attrs: { id: 'set-count' } });
  sourcesBar.rowEnd.append(
    countText,
    el('span', { class: 'lock-legend' }, [
      icon('lock'),
      '= from osu! folder, read-only',
      helpButton(
        'lock',
        'Read-only items',
        "Items with a lock are read directly from the osu! folders. The app never modifies or deletes osu!'s files, so they cannot be deleted here.",
      ),
    ]),
  );
  const screen = el('div', { class: 'library' }, [
    el('div', { class: 'library-top' }, [
      el('div', { class: 'toolbar' }, [
        el('span', { class: 'brand', text: 'osu-replay-director' }),
        el('span', { class: 'toolbar__sep' }),
        importButton,
        sourcesBar.rescanGroup,
        gearButton,
        el('span', { class: 'toolbar__spacer' }),
        skinSelect.element,
        cursorSelect.element,
        show300,
        el('span', { class: 'toolbar__sep' }),
        playButton,
      ]),
      sourcesBar.chipsRow,
      sourcesBar.scanLine,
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
    allSets = sortSets(nextSets);
    allReplays = nextReplays;
    replays = groupReplays(allSets, nextReplays);
    applyFilter();
    skinSelect.setOptions(skins.map((skin) => ({ value: skin.id, label: skinLabel(skin) })));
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
    if (restoreScroll !== null && sets.length > 0) {
      list.scrollTop = restoreScroll;
      restoreScroll = null;
      // Shown, should the list have changed meanwhile.
      list.querySelector('[data-difficulty][aria-selected="true"]')?.scrollIntoView({
        block: 'nearest',
      });
    }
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

  /** Lets through the sets of the selected sources; the selection moves when its set goes. */
  function applyFilter(): void {
    sets = filterBySource(allSets, filter);
    sourcesBar.setCounts(sourceCounts(allSets));
    const difficulties = sets.reduce((total, set) => total + set.difficulties.length, 0);
    countText.textContent = `${sets.length.toLocaleString('en-US')} sets · ${difficulties.toLocaleString('en-US')} difficulties`;
    if (selection && !findDifficulty(selection)) selection = firstSelection();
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
    if (showsOnboarding(statuses, allSets, allReplays)) {
      list.replaceChildren(onboarding({ onPickFiles: pickFiles, onLocateOsu: showFolders }));
      return;
    }
    // The source chips filter the replays without a beatmap too.
    const unmatched = unmatchedReplaysSection(filterBySource(replays.unmatched, filter));
    if (sets.length === 0 && allSets.length > 0) {
      list.replaceChildren(
        el('div', { class: 'empty' }, [
          el('div', { class: 'empty__icon' }, [icon('music')]),
          el('h4', { text: 'No beatmaps from these sources' }),
          el('p', { text: 'Select other source chips, or none to show every source.' }),
        ]),
        ...unmatched,
      );
      return;
    }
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
            el('span', { class: 'library-set__sources' }, itemBadges(set)),
          ]),
          ...sortDifficulties(set.difficulties).flatMap((difficulty) => [
            difficultyRow(set, difficulty),
            ...(replays.byBeatmap.get(difficultyKey(set.id, difficulty.md5)) ?? []).map((replay) =>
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
  sourcesBar.start();
  // Without the bridge (a plain browser) the calls above already report the problem.
  const stopListening = onLibraryChanged(window.ord, () => {
    refresh().catch(reportError);
  });

  return () => {
    options.onLeave({ selection, scrollTop: list.scrollTop });
    disposed = true;
    stopListening();
    sourcesBar.dispose();
    lifetime.abort();
    skinSelect.destroy();
    cursorSelect.destroy();
  };
}

/** A skin's name in the menu: where it comes from, when not imported. */
function skinLabel(skin: SkinInfo): string {
  if (skin.builtin) return `${skin.name} (built-in)`;
  const source = parseLibraryId(skin.id)?.source;
  return skin.readOnly && source !== undefined ? `${skin.name} (osu! ${source})` : skin.name;
}
