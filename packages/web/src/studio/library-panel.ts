/**
 * The studio's library, beside the monitor, in four tabs:
 * - **Layouts**: the built-in presets and the user's layout presets, each a whole look in one
 *   click (see `layouts-tab.ts`).
 * - **Elements**: elements of the user's own (text, a picture, a video, a channel logo), and the
 *   built-in elements the video does not show (hidden, or left out by a layout preset), to add: a press
 *   on one adds it where the rules put it, a drag puts it on a track of the timeline.
 * - **Media**: the files the project uses (pictures, videos and sound files; a missing one is
 *   red), with buttons to add pictures, videos and sound files to the timeline.
 * - **Transitions**: the transitions to drag onto a clip's edge or a cut (see `transitions-tab.ts`).
 */

import { BUILTIN_ELEMENTS, ELEMENT_TYPE_INFO } from '@ord/core';
import type { ElementType, PlacedElement, VideoScene } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { bin } from './bin.ts';
import { importBeatmapVideo, placeBeatmapVideo } from './beatmap-video.ts';
import type { BeatmapVideoFile } from './beatmap-video.ts';
import { addAndReport } from './library-add.ts';
import type { LibraryItem } from './library-add.ts';
import { ADDED_TYPES, addableBuiltins, addableTypes } from '../project/layout-edit.ts';
import { MediaTab } from './media/media-tab.ts';
import { projectMediaParams } from './media/project-media-params.ts';
import { LayoutsTab } from './layouts-tab.ts';
import type { LayoutsTabConfig } from './layouts-tab.ts';
import type { MediaPrefs } from '../prefs/media-prefs.ts';
import type { FileChooser } from '../ui/options-form.ts';
import type { StudioState } from '../project/studio-state.ts';
import { styleThumb } from './thumbs.ts';
import { startItemDrag } from './drop/item-drag.ts';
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
  /** The scene the monitor shows: elements the user adds go into it. */
  scene(): VideoScene;
  /** The style name of an element, for the layers. */
  styleName(element: Readonly<PlacedElement>): string;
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

export class LibraryPanel {
  readonly element: HTMLElement;
  private readonly config: LibraryConfig;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly media: MediaTab;
  private tab: Tab = 'elements';
  /** The Layouts tab (its content, and what it does). */
  readonly layouts: LayoutsTab;

  constructor(config: LibraryConfig) {
    this.config = config;
    this.tabs = el('div', { class: 'studio-panel__head studio-tabs', attrs: { role: 'tablist' } });
    this.body = el('div', { class: 'studio-panel__body', attrs: { 'data-studio': 'library' } });
    this.element = el('section', { class: 'studio-panel studio-lib' }, [this.tabs, this.body]);
    this.layouts = new LayoutsTab({ ...config, changed: () => this.update() });
    this.media = new MediaTab({
      state: config.state,
      bins: config.bins,
      files: config.files,
      projectId: () => config.projectId(),
      toast: (message, kind) => config.toast(message, kind),
      refresh: () => this.update(),
      ...config.media,
      appPrefs: () => config.prefs(),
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

  /** Shows the tab `tab`. */
  show(tab: Tab): void {
    this.tab = tab;
    this.update();
  }

  /** Stops what the panel listens to. */
  destroy(): void {
    this.media.destroy();
    this.layouts.dispose();
  }

  /** Draws it again for the state as it is (not while a name is being typed). */
  update(): void {
    if (this.body.querySelector('input:focus') !== null) return;
    // The panel is drawn again whenever the project changes; a section's fold button keeps the focus.
    const folding = document.activeElement?.closest<HTMLElement>('[data-bin-fold]');
    const foldId = folding && this.body.contains(folding) ? folding.dataset.binFold : undefined;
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
          },
        });
        button.addEventListener('click', () => this.show(value));
        return button;
      }),
    );
    if (this.tab === 'layouts') this.body.replaceChildren(...this.layouts.render());
    else if (this.tab === 'elements') this.body.replaceChildren(...this.elements());
    else if (this.tab === 'transitions')
      this.body.replaceChildren(...transitionsTab(this.config.bins));
    else this.body.replaceChildren(...this.media.render());
    if (foldId !== undefined) {
      this.body.querySelector<HTMLElement>(`[data-bin-fold="${CSS.escape(foldId)}"]`)?.focus();
    }
  }

  /** Puts `item` on the timeline where the rules put it (a button pressed); says why if it cannot. */
  private add(item: LibraryItem): Promise<void> {
    return addAndReport(
      this.config.state,
      item,
      {
        scene: this.config.scene(),
        playhead: this.config.playhead(),
        drop: null,
        params: projectMediaParams(this.config.state, this.config.prefs()),
        pictureMs: this.config.prefs().media.pictureSeconds * 1000,
        fit: () => this.config.fitTimeline(),
      },
      (problem) => this.config.toast(problem, 'error'),
    );
  }

  /** Whether the beatmap's video is being brought in (a second press waits for the first). */
  private addingVideo = false;

  /**
   * Brings the beatmap's video in (the Media tab shows the import as it does for any file) and
   * puts it on its track, where the play puts it; says why when it cannot.
   */
  private async addBeatmapVideo(file: Extract<BeatmapVideoFile, { kind: 'found' }>): Promise<void> {
    const { state } = this.config;
    if (this.addingVideo) {
      this.config.toast('The beatmap’s video is already being added', 'info');
      return;
    }
    this.addingVideo = true;
    try {
      const prefs = this.config.prefs();
      const imported = await importBeatmapVideo(file, prefs.media);
      if (!imported.ok) {
        this.config.toast(`The beatmap’s video could not be added: ${imported.problem}.`, 'error');
        return;
      }
      const placed = await placeBeatmapVideo(
        state,
        imported.asset,
        file.offsetMs,
        projectMediaParams(state, prefs),
      );
      if (!placed.ok) {
        this.config.toast(`The beatmap’s video was not added: ${placed.problem}.`, 'error');
      }
    } finally {
      this.addingVideo = false;
    }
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

  /** One row of the Elements tab: a press adds the item, a drag puts it on a track. */
  private addable(
    item: LibraryItem,
    attrs: Record<string, string>,
    type: ElementType,
    styleId: string,
    label: string,
  ): HTMLElement {
    const button = el(
      'button',
      {
        class: 'studio-addable',
        attrs: {
          type: 'button',
          'data-tip': 'Press to add it, or drag it onto the picture or a track',
          ...attrs,
        },
      },
      [styleThumb(type, styleId), el('span', { text: label }), icon('arrow-up', 'sm')],
    );
    button.addEventListener('click', () => void this.add(item));
    this.draggable(button, item);
    return button;
  }

  private elements(): HTMLElement[] {
    const { state } = this.config;
    const customs = ADDED_TYPES.map((type) => {
      const info = ELEMENT_TYPE_INFO[type];
      return this.addable(
        { kind: 'custom', type },
        { 'data-add-custom': type },
        type,
        info.defaultStyle,
        info.name,
      );
    });
    const addable = addableBuiltins(state.layout);
    const rows = BUILTIN_ELEMENTS.filter((builtin) => addable.includes(builtin.id)).map(
      (builtin) => {
        const info = ELEMENT_TYPE_INFO[builtin.type];
        const skin = builtin.styleId.endsWith('.skin');
        return this.addable(
          { kind: 'builtin', id: builtin.id },
          { 'data-add': builtin.id },
          builtin.type as ElementType,
          builtin.styleId,
          skin ? `${info.name} (skin)` : info.name,
        );
      },
    );
    for (const type of addableTypes(state.layout)) {
      const info = ELEMENT_TYPE_INFO[type];
      rows.push(
        this.addable(
          { kind: 'type', type },
          { 'data-add-type': type },
          type,
          info.defaultStyle,
          info.name,
        ),
      );
    }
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
          : [el('p', { class: 'studio-empty', text: 'Every built-in element is in the video.' })],
      ),
    ];
  }
}
