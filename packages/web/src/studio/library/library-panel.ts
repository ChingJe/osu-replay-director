/**
 * The studio's library, beside the monitor, in four tabs:
 * - **Layouts**: the built-in presets and the user's layout presets, each a whole look in one
 *   click (see `layouts-tab.ts`).
 * - **Elements**: text, and the element types the time line has no clip of ("Not in the
 *   video"), to add: a click selects a row; a double click, its plus button or Enter adds a track
 *   with a clip of it where the rules put it, a drag puts it on a track of the timeline.
 * - **Media**: the files the project uses (pictures, videos and sound files; a missing one is
 *   red), with buttons to add pictures, videos and sound files to the timeline.
 * - **Transitions**: the transitions to drag onto a clip's edge or a cut (see `transitions-tab.ts`).
 */

import { ELEMENT_TYPE_INFO } from '@ord/core';
import type { ProjectMediaParams } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { keepingOpenMenu } from '../../ui/dropdown.ts';
import { holdWhilePressed } from '../../ui/press-hold.ts';
import type { PressHold } from '../../ui/press-hold.ts';
import { icon } from '../../ui/icons.ts';
import { keepingFocus } from '../../ui/keep-focus.ts';
import { bin } from './bin.ts';
import { addBeatmapVideo } from '../media/beatmap-video.ts';
import { describeAdded } from '../../assets/beatmap-video-result.ts';
import type { BeatmapVideoFile } from '../../assets/beatmap-video-import.ts';
import { addAndReport } from './library-add.ts';
import type { LibraryItem } from './library-add.ts';
import { addableTypes } from '../../project/element-clips.ts';
import { MediaTab } from '../media/media-tab.ts';
import { projectMediaParams } from '../media/project-media-params.ts';
import { LayoutsTab } from '../layout-presets/layouts-tab.ts';
import type { LayoutsTabConfig } from '../layout-presets/layouts-tab.ts';
import type { MediaPrefs } from '../../prefs/media-prefs.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { startItemDrag } from '../drop/item-drag.ts';
import { lookAtFiles } from './place-file.ts';
import { transitionsTab } from './transitions-tab.ts';

type Tab = 'layouts' | 'elements' | 'media' | 'transitions';

const TABS: readonly { readonly value: Tab; readonly label: string }[] = [
  { value: 'layouts', label: 'Layouts' },
  { value: 'elements', label: 'Elements' },
  { value: 'media', label: 'Media' },
  { value: 'transitions', label: 'Transitions' },
];

export interface LibraryConfig extends Omit<LayoutsTabConfig, 'changed'> {
  readonly state: StudioState;
  /** The playhead, video ms: new sound clips start there. */
  playhead(): number;
  /** Zooms the timeline to show the whole video. */
  fitTimeline(): void;
  /** How files are chosen (the Media tab's buttons). */
  readonly files: FileChooser;
  /** The id of the project's file; null while it is a draft with none. */
  projectId(): string | null;
  /** How media files are brought in. */
  readonly media: {
    prefs(): MediaPrefs;
    openSettings(page: 'video'): void;
    /** The beatmap's video, which the Media tab's Project section can add. */
    readonly beatmapVideo: BeatmapVideoFile;
  };
}

/** What the panel shows that is not in the project: the tab and its scroll. */
export interface LibraryView {
  readonly tab: Tab;
  readonly top: number;
}

export class LibraryPanel {
  readonly element: HTMLElement;
  private readonly config: LibraryConfig;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly media: MediaTab;
  private tab: Tab = 'elements';
  /** The Elements row that is selected (the key of its attributes); null for none. */
  private selectedRow: string | null = null;
  /** The Layouts tab (its content, and what it does). */
  readonly layouts: LayoutsTab;
  /** Holds the drawing back while a button of the panel is pressed. */
  private readonly press: PressHold;
  /** A drawing was held back by `press`. */
  private heldBack = false;

  constructor(config: LibraryConfig) {
    this.config = config;
    this.tabs = el('div', { class: 'studio-panel__head studio-tabs', attrs: { role: 'tablist' } });
    this.body = el('div', { class: 'studio-panel__body', attrs: { 'data-studio': 'library' } });
    this.element = el('section', { class: 'studio-panel studio-lib' }, [this.tabs, this.body]);
    // Drawn on the release only when a drawing was held back: one at every release would replace
    // the row just clicked (its focus falls to the page) and, at the cancel a drag sends, the row
    // being dragged.
    this.press = holdWhilePressed(this.element, () => {
      if (!this.heldBack) return;
      this.heldBack = false;
      this.update();
    });
    this.layouts = new LayoutsTab({ ...config, changed: () => this.update() });
    this.media = new MediaTab({
      state: config.state,
      bins: config.bins,
      files: config.files,
      projectId: () => config.projectId(),
      toast: (message, kind) => config.toast(message, kind),
      refresh: () => this.update(),
      ...config.media,
      projectParams: () => this.projectParams(),
      add: (item) => this.add(item),
      addBeatmapVideo: (file) => this.addBeatmapVideo(file),
      draggable: (node, item) => this.draggable(node, item),
    });
    this.media.start();
    // A layout preset's file dropped on the library is imported (with its preview first).
    this.element.addEventListener('dragover', (event) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    });
    this.element.addEventListener('drop', (event) => {
      const file = [...(event.dataTransfer?.files ?? [])].find((entry) =>
        LayoutsTab.isLayoutPresetFile(entry.name),
      );
      if (file === undefined) return;
      event.preventDefault();
      // Handled here: the studio's file drops (on the window) are not for it.
      event.stopPropagation();
      this.show('layouts');
      void this.layouts.importDropped(file);
    });
  }

  /** Whether the Media tab is the one shown. */
  get mediaTabShown(): boolean {
    return this.tab === 'media';
  }

  /** Whether the Layouts tab is the one shown. */
  get layoutsTabShown(): boolean {
    return this.tab === 'layouts';
  }

  /** The tab shown and how far it is scrolled. */
  captureView(): LibraryView {
    return { tab: this.tab, top: this.body.scrollTop };
  }

  /** Shows the tab `view` was on, scrolled to where it was. */
  restoreView(view: LibraryView): void {
    this.show(view.tab);
    this.body.scrollTop = view.top;
  }

  /**
   * Shows the tab `tab`, drawn at once even inside a press: the choice is the answer to the press
   * (its click), not a background redraw that could replace what is being pressed.
   */
  show(tab: Tab): void {
    this.tab = tab;
    this.heldBack = false;
    this.drawKeepingFocus();
  }

  /** Shows the Media tab with the file `sha256` selected. */
  revealMedia(sha256: string): void {
    this.tab = 'media';
    this.media.reveal(sha256);
  }

  /** The file `sha256` is about to be listed: its row stands out when it is first drawn. */
  markArrived(sha256: string): void {
    this.media.markArrived(sha256);
  }

  /** Stops what the panel listens to. */
  destroy(): void {
    this.media.destroy();
    this.layouts.dispose();
  }

  /** Draws it again for the state as it is (not while a name is being typed or a button pressed). */
  update(): void {
    if (this.press.held()) {
      this.heldBack = true;
      return;
    }
    this.drawKeepingFocus();
  }

  /** Draws the panel for the state as it is, unless a name is being typed in it. */
  private drawKeepingFocus(): void {
    if (this.body.querySelector('input:focus') !== null) return;
    // The panel is drawn again whenever the project changes: the control that had the focus (a
    // tab, a section's fold button, a row) has it again.
    keepingFocus(this.element, () => this.draw());
  }

  /** Draws the tabs and the tab shown. */
  private draw(): void {
    this.tabs.replaceChildren(
      ...TABS.map(({ value, label }) => {
        const button = el('button', {
          class: 'studio-tab',
          text: label,
          attrs: {
            type: 'button',
            role: 'tab',
            'aria-selected': String(value === this.tab),
            'data-tab': value,
            'data-focus-key': `tab:${value}`,
          },
        });
        button.addEventListener('click', () => this.show(value));
        return button;
      }),
    );
    // Background updates (a file's state, a thumbnail) redraw the panel while a row's menu may be
    // open: the menu stays, and its button moves into the redrawn row.
    keepingOpenMenu(this.body, () => {
      if (this.tab === 'layouts') this.body.replaceChildren(...this.layouts.render());
      else if (this.tab === 'elements') this.body.replaceChildren(...this.elements());
      else if (this.tab === 'transitions')
        this.body.replaceChildren(...transitionsTab(this.config.bins));
      else this.body.replaceChildren(...this.media.render());
    });
  }

  /** What a clip of the project's own media starts with now. */
  private projectParams(): ProjectMediaParams {
    const { state, layoutPresets } = this.config;
    return projectMediaParams(state, this.config.prefs(), layoutPresets);
  }

  /** Puts `item` on the timeline where the rules put it (a button pressed); says why if it cannot. */
  private add(item: LibraryItem): Promise<void> {
    return addAndReport(
      this.config.state,
      item,
      {
        playhead: this.config.playhead(),
        drop: null,
        params: this.projectParams(),
        pictureMs: this.config.prefs().media.pictureSeconds * 1000,
        fit: () => this.config.fitTimeline(),
      },
      (problem) => this.config.toast(problem, 'error'),
    );
  }

  /**
   * Adds the beatmap's video (see `addBeatmapVideo`; the Media tab shows the import as it does for
   * any file) and selects its clip; says why when it cannot be.
   */
  private async addBeatmapVideo(file: Extract<BeatmapVideoFile, { kind: 'found' }>): Promise<void> {
    const { state } = this.config;
    const added = await addBeatmapVideo(state, file, {
      prefs: () => this.config.prefs().media,
      params: () => this.projectParams(),
      select: true,
    });
    const problem = describeAdded(added);
    if (problem !== null) this.config.toast(problem, 'error');
  }

  /** Makes `node` a thing to drag onto the timeline or the monitor. */
  private draggable(node: HTMLElement, item: LibraryItem): void {
    node.draggable = true;
    node.addEventListener('dragstart', (event) => {
      // The length of a file is read as the drag starts, so that the marks can draw the clip.
      const looking =
        item.kind === 'file'
          ? lookAtFiles(
              this.config.state,
              [item.sha256],
              this.config.prefs().media.pictureSeconds * 1000,
            )
          : null;
      startItemDrag(event, item, looking);
    });
  }

  /**
   * One row of the Elements tab, as a row of the Media tab: a click selects it, a double click, its
   * plus button or Enter adds the item, a drag puts it on a track.
   */
  private addable(item: LibraryItem, attrs: Record<string, string>, label: string): HTMLElement {
    const key = Object.values(attrs).join(':');
    const plus = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm studio-addable__add',
        attrs: {
          type: 'button',
          'aria-label': `Add ${label}`,
          'data-add-use': '',
          // The row handles the keys.
          tabindex: '-1',
        },
      },
      [icon('plus', 'sm')],
    );
    const row = el(
      'div',
      {
        class: 'studio-addable',
        attrs: {
          'data-tip': 'Double-click or press + to add it, or drag it onto the picture or a track',
          'data-selected': String(this.selectedRow === key),
          'data-focus-key': key,
          tabindex: '0',
          ...attrs,
        },
      },
      [el('span', { text: label }), plus],
    );
    const select = (): void => {
      this.selectedRow = key;
      for (const other of row.parentElement?.querySelectorAll('.studio-addable') ?? []) {
        other.setAttribute('data-selected', String(other === row));
      }
    };
    plus.addEventListener('click', () => {
      select();
      void this.add(item);
    });
    row.addEventListener('click', (event) => {
      if (!(event.target as Element).closest('button')) select();
    });
    row.addEventListener('dblclick', (event) => {
      if (!(event.target as Element).closest('button')) void this.add(item);
    });
    row.addEventListener('focus', select);
    row.addEventListener('keydown', (event) => {
      if (event.target !== row) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const rows = [...this.body.querySelectorAll<HTMLElement>('.studio-addable')];
        const next = rows[rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
        event.preventDefault();
        event.stopPropagation();
        next?.focus();
        return;
      }
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      void this.add(item);
    });
    this.draggable(row, item);
    return row;
  }

  private elements(): HTMLElement[] {
    const { state } = this.config;
    // Pictures and videos come from the Media tab; text is the one element made from nothing.
    const customs = [
      this.addable(
        { kind: 'element', type: 'text' },
        { 'data-add-custom': 'text' },
        ELEMENT_TYPE_INFO.text.name,
      ),
    ];
    const rows = addableTypes(state.timeline).map((type) =>
      this.addable({ kind: 'element', type }, { 'data-add': type }, ELEMENT_TYPE_INFO[type].name),
    );
    return [
      ...bin(
        this.config.bins,
        { id: 'elements-own', title: 'Your own', count: customs.length, help: 'studio' },
        customs,
      ),
      ...bin(
        this.config.bins,
        { id: 'elements-hidden', title: 'Not in the video', count: rows.length },
        rows.length > 0
          ? rows
          : [el('p', { class: 'studio-empty', text: 'Every element is in the video.' })],
      ),
    ];
  }
}
