/**
 * The library screen's top bar: the tabs, the Filters button (with the number of active
 * conditions), the search box (with its syntax "?" and the `/` hint), the song preview's switch,
 * the import menu, the manual and the settings (the gear). Rescan (given by the sources bar) and
 * the export queue's button (given by its panel) sit between them.
 */

import { el } from '../../dom.ts';
import { openManual } from '../../help/manual.ts';
import { shortcutLabel } from '../../keys/shortcuts.ts';
import { LIBRARY_TABS } from '../../library/filter.ts';
import type { LibraryTab } from '../../library/filter.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import type { PreviewStatus } from '../detail/preview-audio.ts';
import { helpButton } from '../../help/help-button.ts';
import { icon } from '../../ui/icons.ts';
import { lockWhilePractising } from '../../ui/practice-lock.ts';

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
  /** Whether the song preview is on when the bar is made. */
  readonly musicPreview: boolean;
  /** The song preview's switch was clicked; the owner shows the new state with `setMusicPreview`. */
  onMusicPreview(on: boolean): void;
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
  private readonly previewSwitch: HTMLButtonElement;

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
    this.previewSwitch = el(
      'button',
      {
        class: 'preview-switch',
        attrs: {
          id: 'music-preview-switch',
          type: 'button',
          role: 'switch',
          'aria-checked': String(options.musicPreview),
          'aria-label': 'Music preview',
          'data-action': 'music-preview',
          'data-tip': `Music preview (${shortcutLabel('library.musicPreview')}): plays a preview of the selected beatmap’s song. It fades out after about 10 s and starts again, until you select another beatmap or turn this off.`,
        },
      },
      [
        el('span', { class: 'preview-switch__eq', attrs: { 'aria-hidden': 'true' } }, [
          el('i'),
          el('i'),
          el('i'),
        ]),
        el('span', { class: 'preview-switch__label', text: 'Music preview' }),
        el('span', {
          class: 'switch',
          attrs: { 'aria-hidden': 'true', 'aria-checked': String(options.musicPreview) },
        }),
      ],
    );
    this.previewSwitch.addEventListener('click', () => {
      const on = this.previewSwitch.getAttribute('aria-checked') !== 'true';
      options.onMusicPreview(on);
    });
    this.element = el('div', { class: 'toolbar' }, [
      el('span', { class: 'brand', text: 'osu-replay-director' }),
      el('nav', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': 'Library' } }, this.tabs),
      this.filterButton,
      search,
      el('span', { class: 'toolbar__spacer' }),
      this.previewSwitch,
      lockWhilePractising(importButton),
      options.rescan,
      options.queue,
      manualButton,
      lockWhilePractising(gearButton),
    ]);
  }

  setTab(tab: LibraryTab): void {
    for (const button of this.tabs) {
      button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    }
    // The conditions apply to beatmaps and replays; projects are found by the search box's words.
    this.filterButton.hidden = tab === 'projects';
  }

  /** Shows the song preview's switch on or off. */
  setMusicPreview(on: boolean): void {
    this.previewSwitch.setAttribute('aria-checked', String(on));
    this.previewSwitch.querySelector('.switch')?.setAttribute('aria-checked', String(on));
    if (!on) this.setPreviewStatus(null);
  }

  /** Shows what the preview is doing: `phase` and `round` for tests, bars moving while it sounds. */
  setPreviewStatus(status: PreviewStatus | null): void {
    const { dataset } = this.previewSwitch;
    if (status === null) {
      delete dataset.phase;
      delete dataset.round;
    } else {
      dataset.phase = status.phase;
      dataset.round = String(status.round);
    }
    this.previewSwitch.classList.toggle(
      'is-sounding',
      status !== null && status.phase !== 'gap' && status.phase !== 'loading',
    );
  }

  /** The number of active conditions, on the Filters button. */
  setFilterCount(count: number): void {
    this.filterCount.textContent = count > 0 ? String(count) : '';
    this.filterButton.classList.toggle('has-filters', count > 0);
  }
}
