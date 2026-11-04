/**
 * The library screen's top bar: the tabs, the Filters button (with the number of active
 * conditions), the search box (with its syntax "?" and the `/` hint), the import menu, the
 * manual and the settings (the gear). Rescan (given by the sources bar) and the export queue's button
 * (given by its panel) sit between them.
 */

import { el } from '../dom.ts';
import { openManual } from '../help/manual.ts';
import { shortcutLabel } from '../keys/shortcuts.ts';
import { LIBRARY_TABS } from '../library/filter.ts';
import type { LibraryTab } from '../library/filter.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import { helpButton } from '../help/help-button.ts';
import { icon } from '../ui/icons.ts';

export interface TopBarOptions {
  /** Rescan and its "?". */
  readonly rescan: HTMLElement;
  /** The export queue's button, which opens its panel. */
  readonly queue: HTMLElement;
  onTab(tab: LibraryTab): void;
  /** The user typed into the search box. */
  onSearch(text: string): void;
  onPickFiles(): void;
  /** The gear: opens the settings. */
  onSettings(): void;
  /** "Paste score link…". */
  onScoreLink(): void;
  /** Whether the osu! API is set up (the score link item notes when it is not). */
  apiUsable(): boolean;
}

const TAB_LABELS: Readonly<Record<LibraryTab, string>> = {
  beatmaps: 'Beatmaps',
  replays: 'Replays',
  projects: 'Projects',
};

export class TopBar {
  readonly element: HTMLElement;
  readonly filterButton: HTMLButtonElement;
  readonly searchInput: HTMLInputElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly filterCount: HTMLElement;

  constructor(options: TopBarOptions) {
    this.tabs = LIBRARY_TABS.map((tab) => {
      const button = el('button', {
        text: TAB_LABELS[tab],
        attrs: { type: 'button', role: 'tab', 'data-tab': tab, 'aria-selected': 'false' },
      });
      button.addEventListener('click', () => options.onTab(tab));
      return button;
    });
    this.filterCount = el('span', { class: 'filter-count' });
    this.filterButton = el(
      'button',
      {
        class: 'btn btn--ghost',
        attrs: {
          id: 'filter-button',
          type: 'button',
          'aria-expanded': 'false',
          'aria-controls': 'filter-panel',
        },
      },
      [icon('filter'), 'Filters', this.filterCount],
    );
    const input = el('input', {
      attrs: {
        id: 'library-search',
        type: 'search',
        placeholder: 'Search, or ar>9 stars>6 length<120 …',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': 'Search the library',
      },
    });
    this.searchInput = input;
    input.addEventListener('input', () => options.onSearch(input.value));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && input.value === '') input.blur();
    });
    const search = el('label', { class: 'search' }, [
      icon('search'),
      input,
      helpButton('search-syntax'),
      el('span', { class: 'kbd', text: '/' }),
    ]);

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
      [icon('upload'), 'Import', icon('chevron-down')],
    );
    attachDropdown(importButton, [
      { label: 'Choose files…', icon: 'folder', name: 'import-files', run: options.onPickFiles },
      {
        label: 'Paste score link…',
        icon: 'link',
        name: 'score-link',
        run: options.onScoreLink,
        // Read each time the menu opens; an empty note shows nothing.
        get note() {
          return options.apiUsable() ? '' : 'Needs osu! API';
        },
      },
    ]);
    const manualButton = el('button', {
      class: 'icon-btn',
      attrs: {
        id: 'manual-button',
        type: 'button',
        'aria-label': 'Manual',
        'data-tip': `Manual (${shortcutLabel('common.shortcuts')}: shortcuts)`,
      },
    });
    manualButton.append(icon('book-open'));
    manualButton.addEventListener('click', () => openManual());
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
    gearButton.addEventListener('click', () => options.onSettings());
    this.element = el('div', { class: 'toolbar' }, [
      el('span', { class: 'brand', text: 'osu-replay-director' }),
      el('nav', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': 'Library' } }, this.tabs),
      this.filterButton,
      search,
      el('span', { class: 'toolbar__spacer' }),
      importButton,
      options.rescan,
      options.queue,
      manualButton,
      gearButton,
    ]);
  }

  setTab(tab: LibraryTab): void {
    for (const button of this.tabs) {
      button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    }
    // The conditions apply to beatmaps and replays; projects are found by the search box's words.
    this.filterButton.hidden = tab === 'projects';
  }

  /** The number of active conditions, on the Filters button. */
  setFilterCount(count: number): void {
    this.filterCount.textContent = count > 0 ? String(count) : '';
    this.filterButton.classList.toggle('has-filters', count > 0);
  }
}
