/**
 * The tabs of the library screen and what filters them: the beatmap sets and the replays beside
 * their detail panels, the projects, the top bar with the search box, the condition chips and the
 * filter panel, and the lists' headers.
 */

import { el } from '../../dom.ts';
import { createQueuePanel } from '../../export-ui/queue-panel.ts';
import { activeConditions } from '../../library/filter.ts';
import { showsOnboarding } from '../../library/source-model.ts';
import { openSettings } from '../../settings/settings-screen.ts';
import { icon } from '../../ui/icons.ts';
import { ConditionChips, FilterPanel } from './filter-panel.ts';
import type { LibraryScreen } from './library-screen.ts';
import { LibraryProjects } from '../projects/library-projects.ts';
import {
  beatmapCountText,
  replayCountText,
  withFilter,
  withScroll,
  withSearch,
  withoutCondition,
} from './library-state.ts';
import { ListHead } from '../lists/list-head.ts';
import { ReplaysTab } from '../lists/replays-tab.ts';
import { SetList } from '../lists/set-list.ts';
import { SourcesBar } from './sources-bar.ts';
import { TopBar } from './top-bar.ts';
import './corner-card.css';

export class LibraryTabs {
  readonly listElement: HTMLElement;
  readonly setList: SetList;
  readonly replaysTab: ReplaysTab;
  readonly projects: LibraryProjects;
  readonly sourcesBar: SourcesBar;
  readonly queuePanel = createQueuePanel();
  readonly topBar: TopBar;
  readonly chips: ConditionChips;
  readonly filterPanel: FilterPanel;
  readonly listHead: ListHead;
  readonly replaysHead: ListHead;
  readonly emptyNote: HTMLElement;
  readonly beatmapsView: HTMLElement;
  readonly body: HTMLElement;
  readonly #lib: LibraryScreen;
  #card: HTMLElement | null = null;

  constructor(lib: LibraryScreen) {
    this.#lib = lib;
    this.listElement = el('div', {
      class: 'library-list',
      attrs: {
        id: 'beatmap-sets',
        role: 'listbox',
        'aria-label': 'Beatmaps',
        'data-state': 'loading',
        tabindex: '0',
      },
    });
    this.setList = new SetList({
      element: this.listElement,
      onSelect: (setId) => lib.selection.chooseSet(setId),
      onPlay: (setId) => {
        lib.selection.chooseSet(setId);
        lib.selection.play();
      },
      onScroll: (scrollTop) => {
        lib.state = withScroll(lib.state, 'beatmaps', scrollTop);
      },
    });
    this.replaysTab = new ReplaysTab({
      replayMenu: (replay) => lib.actions.replayMenu(replay),
      lookup: lib.detail.online.lookup,
      onSelect: (id) => lib.selection.chooseReplay(id),
      onPlay: (replay) => lib.selection.playReplay(replay),
      onOpenInStudio: (replay) => lib.selection.openReplayInStudio(replay),
      onSort: (replaySort) => {
        lib.state = { ...lib.state, replaySort };
        lib.data.recompute(false);
        lib.scheduleSave();
      },
      onScroll: (scrollTop) => {
        lib.state = withScroll(lib.state, 'replays', scrollTop);
      },
    });
    this.projects = new LibraryProjects({
      index: () => lib.data.index,
      onSelect: () => lib.detail.followPreview(),
      play: (difficulty, replay, projectId, openStudio) =>
        lib.selection.play(difficulty, replay, projectId, openStudio),
      onProblem: (problem) => lib.showProblem(problem),
      onError: (error) => lib.reportError(error),
      deleting: {
        confirmDelete: () => lib.prefs.library.confirmDelete,
        stopConfirming: () => lib.stopConfirming(),
        exporting: () => this.queuePanel.busy(),
      },
    });
    this.sourcesBar = new SourcesBar({
      onStatuses(next) {
        const shown = (): boolean =>
          showsOnboarding(
            lib.statuses,
            lib.data.index.sets.map((set) => set.info),
            lib.data.index.replays.map((r) => r.info),
          );
        const was = shown();
        const wasReading = lib.reading;
        lib.statuses = next;
        if (wasReading !== lib.reading) {
          // The replays are there now (or the sources just reported): the lists are read again,
          // which restores what the partial list could not.
          lib.render();
          if (wasReading) lib.data.refresh().catch((error) => lib.reportError(error));
        } else if (shown() !== was) lib.detail.renderBody();
      },
      onError: (error) => lib.reportError(error),
    });
    this.topBar = new TopBar({
      rescan: this.sourcesBar.rescanGroup,
      queue: this.queuePanel.button,
      onTab: (tab) => lib.selection.setTab(tab),
      onSearch: (text) => {
        lib.state = withSearch(lib.state, text);
        lib.data.recompute(true);
        lib.scheduleSave();
      },
      onPickFiles: () => lib.pickFiles(),
      onSettings: () => openSettings(),
      onScoreLink: () => lib.detail.online.openScoreLink(),
      apiUsable: () => lib.detail.online.api.usable,
      musicPreview: lib.prefs.songSelect.musicPreview,
      onMusicPreview: (musicPreview) => lib.detail.setMusicPreview(musicPreview),
    });
    const { filterButton, searchInput } = this.topBar;
    this.chips = new ConditionChips({
      onRemove: (id) => {
        lib.state = withoutCondition(lib.state, id);
        searchInput.value = lib.state.search;
        lib.data.recompute(true);
        lib.scheduleSave();
      },
      onClear: () => lib.selection.clearFilters(),
      onOpen: () => this.filterPanel.open(),
    });
    this.filterPanel = new FilterPanel({
      button: filterButton,
      onChange: (filter) => {
        lib.state = withFilter(lib.state, filter);
        searchInput.value = lib.state.search;
        lib.data.recompute(true);
        lib.scheduleSave();
      },
      onReset: () => lib.selection.clearFilters(),
      onToggle: (open) => filterButton.setAttribute('aria-expanded', String(open)),
    });
    filterButton.addEventListener('click', () => {
      this.filterPanel.update(lib.state.filter, lib.state.tab, lib.data.index);
      this.filterPanel.toggle();
    });
    this.listHead = new ListHead({
      list: 'beatmaps',
      sort: lib.state.beatmapSort,
      scanLabel: this.sourcesBar.scanLabel,
      onSort: (beatmapSort) => {
        lib.state = { ...lib.state, beatmapSort };
        lib.data.recompute(false);
        this.setList.revealSelection();
        lib.scheduleSave();
      },
    });
    this.emptyNote = el('div', { class: 'list-empty', attrs: { hidden: '' } });
    const listColumn = el(
      'section',
      { class: 'list-col', attrs: { 'aria-label': 'Beatmap sets' } },
      [this.listHead.element, this.listElement, this.emptyNote],
    );
    this.beatmapsView = el('div', { class: 'beatmaps-view' }, [
      listColumn,
      lib.detail.panel.element,
    ]);
    this.replaysHead = new ListHead({ list: 'replays' });
    const replaysView = el('div', { class: 'replays-col' }, [
      this.replaysHead.element,
      this.replaysTab.element,
    ]);
    this.body = el('main', { class: 'library-body', attrs: { 'data-tab': lib.state.tab } }, [
      this.beatmapsView,
      replaysView,
      this.projects.tab.element,
      this.filterPanel.element,
    ]);
  }

  setCard(card: HTMLElement | null): void {
    this.#card?.remove();
    this.#card = card;
    this.body.classList.toggle('has-card', card !== null);
    if (card === null) return;
    this.body.append(card);
    this.body.style.setProperty('--card-height', `${card.offsetHeight}px`);
  }

  /** Shows the lists, the headers and the filter as the state has them. */
  render(): void {
    const lib = this.#lib;
    const { state, data } = lib;
    this.body.dataset.tab = state.tab;
    this.topBar.setTab(state.tab);
    // The conditions are those of beatmaps and replays; the projects tab has only the search box.
    const filtered = state.tab === 'replays' ? 'replays' : 'beatmaps';
    this.chips.update(state.filter, filtered);
    this.topBar.setFilterCount(activeConditions(state.filter, filtered).length);
    this.filterPanel.update(state.filter, filtered, data.index);
    this.projects.setShown(state.tab === 'projects', state.search);
    this.listHead.update(
      beatmapCountText(data.beatmaps, {
        sets: data.index.sets.length,
        difficulties: data.index.difficulties.size,
        replays: lib.reading ? null : data.index.replays.length,
      }),
      state.beatmapSort,
    );
    this.replaysHead.update(
      replayCountText(
        data.replays.replays.length,
        data.index.replays.length,
        data.replays.filtered,
        lib.reading,
      ),
    );
    this.setList.setSets(data.beatmaps.sets, data.beatmaps.filtered);
    this.setList.setSelection(state.selection);
    this.replaysTab.show(data.replays, state.replaySort, state.replayId, lib.reading);
    this.listElement.dataset.state = data.listed ? 'ready' : 'loading';
    this.renderEmpty();
  }

  renderEmpty(): void {
    const lib = this.#lib;
    const { data } = lib;
    const hasSets = data.index.sets.length > 0;
    if (!data.listed || data.beatmaps.sets.length > 0) {
      this.emptyNote.hidden = true;
      return;
    }
    this.emptyNote.hidden = false;
    if (hasSets) {
      const clear = el('button', {
        class: 'btn btn--sm',
        text: 'Clear filters',
        attrs: { type: 'button', 'data-action': 'clear-filters' },
      });
      clear.addEventListener('click', () => lib.selection.clearFilters());
      this.emptyNote.replaceChildren(
        el('b', { text: 'No beatmaps match the filters' }),
        el('span', { text: 'Remove a condition, or clear them all.' }),
        clear,
      );
    } else {
      const choose = el('button', { class: 'btn btn--sm', attrs: { type: 'button' } }, [
        icon('upload'),
        'Choose files…',
      ]);
      choose.addEventListener('click', () => lib.pickFiles());
      this.emptyNote.replaceChildren(
        el('div', { class: 'empty__icon' }, [icon('music')]),
        el('b', { text: 'No beatmaps yet' }),
        el('span', {
          text: 'Import .osz beatmap sets and .osk skins, or drop them anywhere on this window.',
        }),
        choose,
      );
    }
  }
}
