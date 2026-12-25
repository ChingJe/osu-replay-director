/**
 * The studio's thumbnail workspace (its "Thumbnail" switch): the video's thumbnail on a still
 * 1280×720 canvas in place of the monitor, with the style, the layers to add and the layers
 * (the style's own, locked, at the bottom) at the left, the selected layer's properties (the
 * style's options for the style's row), the data source and the YouTube title and description
 * at the right, and in the top bar undo and redo, "Save as thumbnail style" and
 * the PNG export. The thumbnail is part of the project: every edit is a step of the project's
 * history (undone as the video's edits are), and its accent is the video's.
 */

import { THUMBNAIL_LIMITS, THUMBNAIL_SIZES, THUMBNAIL_TYPE_NAMES, withThemeItem } from '@ord/core';
import type {
  AddableThumbnailType,
  AssetRef,
  BoardQuery,
  PictureFrame,
  ThumbnailDesign,
  ThumbnailElement,
} from '@ord/core';
import { assetName, assetType } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { describeError } from '../messages.ts';
import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import { libraryFileChooser } from '../ui/asset-chooser.ts';
import { Nudge } from '../ui/nudge.ts';
import type { StudioState } from '../project/studio-state.ts';
import {
  currentStyles,
  installedPacks,
  onInstalledPacksChanged,
} from '../render/pack/installed-packs.ts';
import { keepingOpenMenu, openContextMenu } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { holdWhilePressed } from '../ui/press-hold.ts';
import { keepingFocus } from '../ui/keep-focus.ts';
import { keepingInvalid } from '../ui/keep-invalid.ts';
import type { PressHold } from '../ui/press-hold.ts';
import type { ToastKind } from '../messages.ts';
import { ThumbnailCanvas } from './canvas-view.ts';
import { dataContent } from './data-panel.ts';
import {
  addElement,
  addPicture,
  findElement,
  hasRoom,
  moveInOrder,
  newName,
  updateElement,
} from './design-edit.ts';
import { elementAction, elementMenu } from './element-actions.ts';
import { exportThumbnail } from './export-png.ts';
import { loadThumbnailFonts } from './fonts.ts';
import { createModIconsControl } from './mod-icons-control.ts';
import type { ModIconsControl } from './mod-icons-control.ts';
import { LibraryColumn, STYLE_LAYER } from './library-column.ts';
import { propertiesContent } from './properties-panel.ts';
import type { ElementAction } from './property-editor.ts';
import type { EditorScene } from './render.ts';
import { SceneCache } from './scene-cache.ts';
import { saveThumbnailStyle } from './save-style.ts';
import { forgetFailedStyles, resolvedStyle } from './style-layer.ts';
import { linksOf } from '../project/style-links.ts';
import { dataTabConfig } from './data-config.ts';
import { styleContent, thumbnailStyleInput } from './style-input.ts';
import { websiteLines } from '../ui/website-line.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import type { WebsiteStatus } from '../project/website-status.ts';
import { youtubeNeeds } from './website-places.ts';
import type { StyleInputHost, ThumbnailStyleInput, ThumbnailStyleRows } from './style-input.ts';
import { NO_FACTS, THUMBNAIL_PICTURE_TYPES } from './source-data.ts';
import type { SourceData } from './source-data.ts';
import { ThumbnailSources } from './thumbnail-sources.ts';
import { YoutubePanel } from './youtube-panel.ts';

/** The arrow keys' moves, reference pixels. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface ThumbnailWorkspaceConfig {
  readonly state: StudioState;
  readonly styleRows: ThumbnailStyleRows;
  /** The acronyms of the replay's mods ("Same as replay" lists those). */
  replayMods(): readonly string[];
  /** The data of the project's own play. */
  projectData(query: Readonly<BoardQuery>): Promise<SourceData>;
  save<T>(draw: (design: Readonly<ThumbnailDesign>) => Promise<T>): Promise<T | null>;
  readonly layoutPresets: LayoutPresetLibrary;
  pictures(): readonly AssetRef[];
  toast(message: string, kind?: ToastKind): void;
  readonly website: WebsiteStatus;
}

type Tab = 'properties' | 'data' | 'youtube';

export class ThumbnailWorkspace {
  /** The workspace's panels (the studio puts it over its own). */
  readonly element: HTMLElement;
  /** Its buttons of the top bar. */
  readonly actions: HTMLElement;
  private readonly config: ThumbnailWorkspaceConfig;
  private readonly sources: ThumbnailSources;
  private readonly canvas: ThumbnailCanvas;
  private readonly library: LibraryColumn;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly strip: HTMLElement;
  private readonly zoom: HTMLElement;
  private readonly accentPicker: HTMLInputElement;
  private readonly modIcons: ModIconsControl;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly exportButton: HTMLButtonElement;
  private readonly area: HTMLElement;
  private readonly resize: ResizeObserver;
  private readonly stopPacks: () => void;
  private readonly stopIcons: () => void;
  private readonly nudging: Nudge<{ x: number; y: number }>;
  private readonly youtube: YoutubePanel;
  private tab: Tab = 'properties';
  /** The selected layer's id, or {@link STYLE_LAYER}. */
  private selected: string = STYLE_LAYER;
  /** Counts the pictures and data that arrived: the style tiles are drawn again for each. */
  private arrivals = 0;
  private snap = true;
  private readonly scenes = new SceneCache();
  private size: (typeof THUMBNAIL_SIZES)[number] = THUMBNAIL_SIZES[0];
  /** The panel was not drawn again while one of its fields was being typed in or a button of it pressed. */
  private panelStale = false;
  /** Holds the drawing back while a button of the panel is pressed. */
  private readonly press: PressHold;

  constructor(config: ThumbnailWorkspaceConfig) {
    this.config = config;
    const { state } = config;
    this.sources = new ThumbnailSources({
      projectData: (query) => config.projectData(query),
      toast: (message, kind) => config.toast(message, kind),
      changed: () => {
        this.arrivals++;
        this.update();
      },
      version: () => config.website.version,
    });
    this.nudging = new Nudge({
      show: (id, start, dx, dy) =>
        state.preview({
          thumbnail: updateElement(state.committed.thumbnail, id, {
            x: start.x + dx,
            y: start.y + dy,
          }),
        }),
      finish: (id) =>
        state.finish(`Nudge ${findElement(state.committed.thumbnail, id)?.name ?? 'element'}`),
      cancel: () => state.cancel(),
    });
    this.canvas = new ThumbnailCanvas({
      scene: () => this.scene(),
      selected: () => (this.selected === STYLE_LAYER ? null : this.selected),
      styleTag: () => `Style · ${this.styleName()} (locked)`,
      select: (id) => this.select(id),
      pressed: () => this.nudging.end(),
      preview: (id, change) => this.preview(id, change),
      finish: (label) => state.finish(label),
      cancel: () => state.cancel(),
      commit: (id, change, label) => this.change(id, change, label),
      committed: (id) => findElement(state.committed.thumbnail, id),
      snapping: () => this.snap,
      framing: (id) => this.avatarFraming(id),
      previewFraming: (frame) => this.previewAvatarFraming(frame),
      menu: (id, x, y) => this.menu(id, x, y),
    });
    this.library = new LibraryColumn({
      scene: () => this.scene(),
      selected: () => this.selected,
      select: (id) => this.select(id),
      picker: () => config.styleRows.picker(this.styleInput()),
      styleName: () => this.styleName(),
      toggleStyle: () => {
        const design = state.committed.thumbnail;
        this.commit(
          { ...design, styleHidden: !design.styleHidden },
          design.styleHidden ? 'Show Style' : 'Hide Style',
        );
      },
      add: (type) => void this.add(type),
      toggle: (element, kind) =>
        kind === 'visible'
          ? this.change(element.id, { hidden: !element.hidden }, element.hidden ? 'Show' : 'Hide')
          : this.change(
              element.id,
              { locked: !element.locked },
              element.locked ? 'Unlock' : 'Lock',
            ),
      rename: (element, name) =>
        this.change(
          element.id,
          { name: name === '' ? THUMBNAIL_TYPE_NAMES[element.type] : name },
          'Rename',
        ),
      reorder: (moved, onto) => this.reorder(moved, onto),
    });

    this.youtube = new YoutubePanel({
      templates: () => state.project.youtube,
      values: () => this.scene().data.values,
      data: () =>
        this.sources.data !== null ? 'ready' : this.sources.failed ? 'failed' : 'reading',
      commit: (field, text) =>
        state.commit(
          { youtube: { ...state.committed.youtube, [field]: text } },
          field === 'title' ? 'YouTube title' : 'YouTube description',
        ),
      toast: (message, kind) => config.toast(message, kind),
      line: () =>
        websiteLines(config.website)('youtube', () => [
          {
            section: 'youtube',
            needs: youtubeNeeds(state.project.thumbnail, state.project.youtube),
          },
        ]),
    });

    this.accentPicker = el('input', {
      class: 'studio-colour',
      attrs: { type: 'color', 'aria-label': 'Accent colour', 'data-thumb': 'accent' },
    });
    // The accent is the thumbnail's own: no clip of the video follows it.
    const accent = (): void => {
      const design = state.project.thumbnail;
      state.preview({
        thumbnail: {
          ...design,
          theme: withThemeItem(design.theme, 'accent', this.accentPicker.value),
        },
      });
    };
    this.accentPicker.addEventListener('input', accent);
    this.accentPicker.addEventListener('change', () => {
      accent();
      state.finish('Theme accent of Thumbnail');
    });
    this.modIcons = createModIconsControl(state);
    this.zoom = el('span', { class: 'studio-readout' });
    const head = el('div', { class: 'studio-panel__head thumb-head' }, [
      el(
        'span',
        {
          class: 'thumb-accent',
          attrs: { 'data-tip': 'The accent colour of this thumbnail' },
        },
        [el('span', { text: 'Accent' }), this.accentPicker],
      ),
      this.modIcons.element,
      createSwitch({
        label: 'Snap',
        name: 'thumb-snap',
        checked: true,
        onChange: (on) => (this.snap = on),
      }),
      createSwitch({
        label: 'YouTube overlay zones',
        name: 'thumb-zones',
        checked: false,
        onChange: (on) => this.canvas.setZones(on),
      }),
      createSwitch({
        label: 'Export preview',
        name: 'thumb-export-preview',
        checked: false,
        tip: 'Hide what only the editor shows (outlines, the selection) to see the PNG as exported',
        onChange: (on) => this.canvas.setExportPreview(on),
      }),
      el('span', { class: 'sep' }),
      this.zoom,
    ]);
    this.strip = el('div', { class: 'thumb-strip', attrs: { 'data-thumb': 'data-strip' } });
    this.area = el('div', { class: 'thumb-area' }, [this.canvas.element, this.strip]);
    this.tabs = el('div', { class: 'studio-panel__head studio-tabs', attrs: { role: 'tablist' } });
    this.body = el('div', {
      class: 'studio-panel__body thumb-props',
      attrs: { 'data-thumb': 'panel' },
    });
    this.press = holdWhilePressed(this.body, () => {
      if (this.panelStale) this.drawPanel();
    });
    // The panel is drawn once its field is left, when it was not while it was typed in; not
    // when the focus goes to another control of it (that control's change draws it, and drawing
    // it now would take the control away under the click).
    this.body.addEventListener('focusout', (event) => {
      const next = event.relatedTarget;
      if (next instanceof Node && this.body.contains(next)) return;
      queueMicrotask(() => {
        if (this.panelStale) this.drawPanel();
      });
    });
    this.element = el('div', { class: 'thumb-ws', attrs: { 'data-studio': 'thumbnail' } }, [
      this.library.element,
      head,
      this.area,
      el('section', { class: 'studio-panel thumb-insp' }, [this.tabs, this.body]),
    ]);

    const tool = (label: string, name: string, tip: string, run: () => void): HTMLButtonElement => {
      const button = el('button', {
        class: 'btn btn--ghost btn--sm',
        text: label,
        attrs: { type: 'button', 'data-thumb': name, 'data-tip': tip },
      });
      button.addEventListener('click', run);
      return button;
    };
    this.undoButton = tool('Undo', 'undo', 'Undo (Ctrl+Z)', () => this.undo('undo'));
    this.redoButton = tool('Redo', 'redo', 'Redo (Ctrl+Y)', () => this.undo('redo'));
    const sizes = new Select<string>({
      label: 'Export size',
      name: 'thumb-size',
      small: true,
      value: '0',
      options: THUMBNAIL_SIZES.map((size, index) => ({
        value: String(index),
        label: `${size.width} × ${size.height}`,
      })),
      onChange: (value) => (this.size = THUMBNAIL_SIZES[Number(value)]!),
    });
    this.exportButton = el(
      'button',
      { class: 'btn btn--primary btn--sm', attrs: { type: 'button', 'data-thumb': 'export' } },
      [icon('download', 'sm'), 'Export PNG'],
    );
    this.exportButton.addEventListener('click', () => void this.exportPng());
    this.actions = el('div', { class: 'thumb-actions-bar' }, [
      this.undoButton,
      this.redoButton,
      tool(
        'Save as thumbnail style',
        'save-style',
        'Keep this design in a layout preset',
        () => void this.saveStyle(),
      ),
      sizes.element,
      this.exportButton,
    ]);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.area);
    // A pack installed or removed changes the styles on offer and what the thumbnail is drawn in.
    this.stopPacks = onInstalledPacksChanged(() => {
      if (!this.element.isConnected) return;
      this.library.redrawStyles();
      this.update();
    });
    // A skin's Mod icons arrive after the choice of the skin.
    this.stopIcons = windowModIcons().subscribe(() => {
      if (!this.element.isConnected) return;
      this.library.update(!hasRoom(state.project.thumbnail), this.styleKey());
    });
  }

  /** The workspace is shown: its fonts and data are read (again, when they failed). */
  show(): void {
    forgetFailedStyles();
    loadThumbnailFonts().then(
      () => {
        this.library.redrawStyles();
        this.update();
      },
      (error: unknown) => console.warn('The thumbnail fonts did not load:', error),
    );
    this.sources.retry();
    this.update();
    this.fit();
  }

  private fit(): void {
    const { width, height } = this.area.getBoundingClientRect();
    if (width === 0) return;
    this.canvas.fit(width - 32, height - this.strip.offsetHeight - 40);
    this.zoom.textContent = `1280 × 720 · ${Math.round(this.canvas.zoom * 100)}%`;
  }

  /** The project changed (or the selection, or what was read): everything is drawn again. */
  update(): void {
    const { state } = this.config;
    const design = state.project.thumbnail;
    if (this.selected !== STYLE_LAYER && findElement(design, this.selected) === undefined) {
      this.selected = STYLE_LAYER;
    }
    this.sources.follow(design);
    if (document.activeElement !== this.accentPicker) this.accentPicker.value = design.theme.accent;
    this.modIcons.update();
    this.undoButton.disabled = state.undoLabel === null;
    this.redoButton.disabled = state.redoLabel === null;
    this.canvas.draw();
    this.library.update(!hasRoom(design), this.styleKey());
    this.drawPanel();
    this.drawStrip();
  }

  /** The name of the style the thumbnail is drawn in. */
  private styleName(): string {
    return currentStyles().get(resolvedStyle(this.scene()).styleId)?.name ?? 'Style';
  }

  /** What the style tiles are drawn from: they are drawn again only when it changes. */
  private styleKey(): string {
    const { design, data } = this.scene();
    return JSON.stringify([
      design.styleId,
      design.options,
      data.values,
      data.mods,
      data.status,
      design.theme,
      design.player,
      design.skinId,
      windowModIcons().mark(design.skinId),
      this.arrivals,
      installedPacks().map((pack) => pack.sha256),
      linksOf(this.config.state)?.version ?? 0,
    ]);
  }

  /** What the style rows are made with: the design as drawn and as committed, and how it is changed. */
  private styleHost(): StyleInputHost {
    const { state } = this.config;
    return {
      scene: () => this.scene(),
      committed: () => state.committed.thumbnail,
      commit: (design, label) => this.commit(design, label),
      preview: (design) => state.preview({ thumbnail: design }),
      finish: (label) => state.finish(label),
      cancel: () => void state.cancel(),
      replayMods: () => this.config.replayMods(),
      picture: () => this.canvas.element.querySelector('canvas'),
    };
  }

  private styleInput(): ThumbnailStyleInput {
    return thumbnailStyleInput(this.styleHost());
  }

  /** The scene drawn now (see {@link SceneCache}). */
  private scene(): EditorScene {
    const design = this.config.state.project.thumbnail;
    return this.scenes.scene(design, this.sources.data?.facts ?? NO_FACTS, this.sources.pictures());
  }

  /** Selects the layer `id`; null (and {@link STYLE_LAYER}) select the style's own row. */
  private select(id: string | null): void {
    const next = id ?? STYLE_LAYER;
    if (next === this.selected && this.tab === 'properties') return;
    this.selected = next;
    this.tab = 'properties';
    this.canvas.draw();
    this.library.update(!hasRoom(this.config.state.project.thumbnail), this.styleKey());
    this.drawPanel();
  }

  private commit(design: ThumbnailDesign, label: string): void {
    this.config.state.commit({ thumbnail: design }, label);
  }

  private change(id: string, change: Partial<ThumbnailElement>, label: string): void {
    this.commit(updateElement(this.config.state.committed.thumbnail, id, change), label);
  }

  /** The framing of the picture the avatar layer `id` shows, when the design chose one and it is loaded. */
  private avatarFraming(id: string) {
    const design = this.config.state.committed.thumbnail;
    const element = findElement(design, id);
    const own = design.player?.avatar;
    if (element?.type !== 'image' || element.source !== 'avatar' || own?.asset == null) return null;
    const picture = this.sources.pictures().assets.get(own.asset.sha256);
    if (picture === undefined || picture.width === 0) return null;
    return { frame: own.frame, picture: { w: picture.width, h: picture.height } };
  }

  private previewAvatarFraming(frame: PictureFrame): void {
    const { state } = this.config;
    const design = state.committed.thumbnail;
    const own = design.player?.avatar;
    if (own?.asset == null) return;
    state.preview({
      thumbnail: { ...design, player: { ...design.player, avatar: { asset: own.asset, frame } } },
    });
  }

  private preview(id: string, change: Partial<ThumbnailElement>): void {
    const { state } = this.config;
    state.preview({ thumbnail: updateElement(state.committed.thumbnail, id, change) });
  }

  private reorder(moved: string, onto: string): void {
    const design = this.config.state.committed.thumbnail;
    const { layers } = design;
    const from = layers.findIndex((entry) => entry.id === moved);
    const to = layers.findIndex((entry) => entry.id === onto);
    const target = layers
      .filter((entry) => entry.id !== moved)
      .findIndex((entry) => entry.id === onto);
    this.commit(moveInOrder(design, moved, from < to ? target + 1 : target), 'Change the order');
  }

  private drawTabs(): void {
    const tab = (value: Tab, label: string): HTMLButtonElement => {
      const button = el('button', {
        class: 'studio-tab',
        text: label,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.tab === value),
          'data-tab': value,
        },
      });
      button.addEventListener('click', () => {
        this.tab = value;
        this.drawPanel();
      });
      return button;
    };
    this.tabs.replaceChildren(
      tab('properties', 'Properties'),
      tab('data', 'Data'),
      tab('youtube', 'YouTube'),
    );
  }

  private drawPanel(): void {
    if (this.tab === 'youtube') {
      // Built once and updated in place: a field being typed in keeps its text and caret.
      this.drawTabs();
      if (this.body.firstElementChild !== this.youtube.element) {
        this.body.replaceChildren(this.youtube.element);
      }
      this.youtube.update();
      this.panelStale = false;
      return;
    }
    // Not while a field of it is being typed in, a slider dragged or a button pressed (it is drawn after).
    const active = document.activeElement;
    if (
      this.press.held() ||
      (active instanceof HTMLElement &&
        this.body.contains(active) &&
        active.matches('input:not([type="checkbox"]):not([type="radio"]), textarea'))
    ) {
      this.panelStale = true;
      return;
    }
    this.panelStale = false;
    this.drawTabs();
    const replace = (): void =>
      keepingOpenMenu(this.body, () => this.body.replaceChildren(...this.panelContent()));
    const fieldsOf = `${this.tab} ${this.selected}`;
    keepingFocus(this.body, () => keepingInvalid(this.body, fieldsOf, replace));
  }

  /** The panel's content for the tab and the layer shown (not the YouTube tab's). */
  private panelContent(): HTMLElement[] {
    const { state } = this.config;
    if (this.tab === 'data') {
      return dataContent(
        dataTabConfig({
          state,
          sources: this.sources,
          scene: () => this.scene(),
          styleHost: () => this.styleHost(),
          styleRows: this.config.styleRows,
          websiteLine: websiteLines(this.config.website),
          toast: this.config.toast,
        }),
      );
    }
    if (this.selected === STYLE_LAYER) {
      return styleContent(this.styleInput(), this.config.styleRows, this.styleName());
    }
    return propertiesContent({
      element: () => findElement(state.project.thumbnail, this.selected),
      current: (id) => findElement(state.committed.thumbnail, id),
      data: () => this.scene().data,
      undrawn: (id) => this.scene().undrawn.get(id) ?? null,
      accent: () => state.project.thumbnail.theme.accent,
      preview: (id, change) => this.preview(id, change),
      cancel: () => void state.cancel(),
      finish: (label) => state.finish(label),
      commit: (id, change, label) => this.change(id, change, label),
      act: (action) => this.act(action),
      pictures: () => this.config.pictures(),
      pickPicture: () => this.pickPicture(),
    });
  }

  /** The data shown, under the canvas: its source and a few of its values. */
  private drawStrip(): void {
    const { data } = this.scene();
    const tokens = ['player', 'title', 'diff', 'stars', 'mods', 'acc', 'pp', 'combo', 'status'];
    const button = (label: string, name: string, run: () => void): HTMLButtonElement => {
      const made = el('button', {
        class: 'btn btn--ghost btn--sm',
        text: label,
        attrs: { type: 'button', 'data-thumb': name },
      });
      made.addEventListener('click', run);
      return made;
    };
    const edit = button('Data…', 'edit-data', () => {
      this.tab = 'data';
      this.drawPanel();
    });
    const retry = button('Try again', 'retry-data', () => {
      this.sources.retry();
      this.update();
    });
    this.strip.replaceChildren(
      el('div', { class: 'thumb-strip__head' }, [
        el('span', { text: this.sources.label }),
        ...(this.sources.failed ? [retry] : []),
        edit,
      ]),
      el(
        'div',
        { class: 'thumb-chips' },
        tokens.map((token) =>
          el('span', { class: 'thumb-chip' }, [
            el('i', { text: token }),
            data.values[token as keyof typeof data.values] || '—',
          ]),
        ),
      ),
    );
  }

  private async pickPicture(): Promise<AssetRef | null> {
    const sha256 = await libraryFileChooser(this.config.toast, this.config.state).pick(
      THUMBNAIL_PICTURE_TYPES,
    );
    if (sha256 === null) return null;
    const type = assetType(sha256);
    if (type !== 'png' && type !== 'jpeg' && type !== 'webp') {
      this.config.toast('A thumbnail shows PNG, JPEG and WebP pictures only.', 'error');
      return null;
    }
    return { sha256, type, name: assetName(sha256).slice(0, 255) };
  }

  private async add(type: AddableThumbnailType): Promise<void> {
    if (!hasRoom(this.config.state.committed.thumbnail)) {
      this.tellFull();
      return;
    }
    const picture = type === 'image' ? await this.pickPicture() : null;
    if (type === 'image' && picture === null) return;
    const design = this.config.state.committed.thumbnail;
    const kind = THUMBNAIL_TYPE_NAMES[type];
    const name = picture?.name.replace(/\.[^.]+$/, '') || newName(design, kind);
    const added = addElement(design, type, name);
    if (added === null) return;
    const layers = added.design.layers.map((element) =>
      element.id === added.id && element.type === 'image' && picture !== null
        ? { ...element, source: picture }
        : element,
    );
    this.commit({ ...added.design, layers }, `Add ${kind}`);
    this.select(added.id);
  }

  addPicture(picture: AssetRef): void {
    const added = addPicture(this.config.state.committed.thumbnail, picture);
    if (added === null) {
      this.tellFull();
      return;
    }
    this.commit(added.design, `Add ${THUMBNAIL_TYPE_NAMES.image}`);
    this.select(added.id);
  }

  private tellFull(): void {
    this.config.toast(`A thumbnail has at most ${THUMBNAIL_LIMITS.layers} layers.`, 'warning');
  }

  private act(action: ElementAction | 'edit'): void {
    const { state, toast } = this.config;
    const element = findElement(state.committed.thumbnail, this.selected);
    if (element === undefined) return;
    if (action === 'edit') {
      this.canvas.editText(element.id);
      return;
    }
    const result = elementAction(state.committed.thumbnail, element, action);
    if (result.design !== undefined) this.commit(result.design, result.label ?? action);
    if (result.told !== undefined) toast(result.told, result.kind);
    if (result.select !== undefined) this.select(result.select);
  }

  private menu(id: string, x: number, y: number): void {
    const design = this.config.state.committed.thumbnail;
    const element = findElement(design, id);
    if (element === undefined) return;
    openContextMenu(
      elementMenu(element, !hasRoom(design), (action) => this.act(action)),
      x,
      y,
      this.element.querySelector<HTMLElement>('[data-thumb="canvas"]') ?? undefined,
    );
  }

  private undo(which: 'undo' | 'redo'): void {
    this.nudging.end();
    const label = which === 'undo' ? this.config.state.undo() : this.config.state.redo();
    this.config.toast(
      label === null ? `Nothing to ${which}` : `${which === 'undo' ? 'Undid' : 'Redid'}: ${label}`,
    );
  }

  private async saveStyle(): Promise<void> {
    const { state, layoutPresets, toast } = this.config;
    try {
      const told = await saveThumbnailStyle(
        state.committed.thumbnail,
        state.committed.youtube,
        layoutPresets,
        state.project.layoutPresetId,
      );
      if (told !== null) toast(told, 'success');
    } catch (error) {
      console.error(error);
      toast(describeError(error), 'error');
    }
  }

  /** Exports what the canvas shows once everything it shows is read (fonts, data, pictures). */
  private async exportPng(): Promise<void> {
    if (this.exportButton.disabled) return;
    this.exportButton.disabled = true;
    const { toast } = this.config;
    try {
      const saved = await this.config.save(async (design) => {
        await Promise.all([loadThumbnailFonts(), this.sources.ready()]);
        return exportThumbnail({ ...this.scene(), design }, this.size, this.sources.lacking);
      });
      if (saved !== null) toast(saved.told, saved.kind);
    } catch (error) {
      console.error(error);
      toast(describeError(error), 'error');
    } finally {
      this.exportButton.disabled = false;
    }
  }

  /** Handles the workspace's keys; returns whether `event` was one of them. */
  key(event: KeyboardEvent): boolean {
    if (this.canvas.editing) return false;
    const ctrl = event.ctrlKey && !event.altKey;
    const code = event.code;
    if (ctrl && code === 'KeyZ') {
      this.undo(event.shiftKey ? 'redo' : 'undo');
      return true;
    }
    if (ctrl && code === 'KeyY') {
      this.undo('redo');
      return true;
    }
    const arrow = ARROWS[event.key];
    if (arrow !== undefined && !ctrl && this.selected !== STYLE_LAYER) {
      const step = event.shiftKey ? 10 : 1;
      const { state } = this.config;
      this.nudging.move(this.selected, arrow[0] * step, arrow[1] * step, () => {
        const element = findElement(state.committed.thumbnail, this.selected);
        return element === undefined || element.locked ? undefined : { x: element.x, y: element.y };
      });
      return true;
    }
    if (this.canvas.dragging || this.selected === STYLE_LAYER || event.repeat) return false;
    this.nudging.end();
    if (ctrl && code === 'KeyD') this.act('duplicate');
    else if (!ctrl && (event.key === 'Delete' || event.key === 'Backspace')) this.act('delete');
    else if (!ctrl && !event.shiftKey && code === 'KeyH') this.act('hide');
    else if (!ctrl && event.key === 'Enter') this.act('edit');
    else return false;
    return true;
  }

  /** Esc: takes back a drag or the text being typed, else drops the selection. */
  escape(): boolean {
    if (this.nudging.cancel()) return true;
    if (this.canvas.cancel()) return true;
    if (this.selected !== STYLE_LAYER) {
      this.select(null);
      return true;
    }
    return false;
  }

  destroy(): void {
    this.resize.disconnect();
    this.stopPacks();
    this.stopIcons();
    this.modIcons.dispose();
    this.canvas.dispose();
    this.sources.dispose();
    this.element.remove();
    this.actions.remove();
  }
}
