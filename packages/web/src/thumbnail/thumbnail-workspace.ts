/**
 * The studio's thumbnail workspace (its "Thumbnail" switch): the video's thumbnail on a still
 * 1280×720 canvas in place of the monitor, with the templates, the elements to add and the
 * layers at the left, the selected element's properties, the data source and the YouTube title
 * and description at the right, and in the top bar undo and redo, "Save as thumbnail style" and
 * the PNG export. The thumbnail is part of the project: every edit is a step of the project's
 * history (undone as the video's edits are), and its accent is the video's.
 */

import {
  THUMBNAIL_LIMITS,
  THUMBNAIL_SIZES,
  THUMBNAIL_TEMPLATES,
  THUMBNAIL_TYPE_NAMES,
  applyTemplate,
  isUserElement,
  thumbnailData,
} from '@ord/core';
import type {
  AddableThumbnailType,
  AssetRef,
  ComponentTheme,
  ThumbnailDesign,
  ThumbnailElement,
} from '@ord/core';
import { assetName, assetType } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { describeError } from '../messages.ts';
import type { LayoutPresetLibrary } from '../layout-presets-ui/layout-preset-library.ts';
import { libraryFileChooser } from '../studio/asset-chooser.ts';
import { Nudge } from '../studio/nudge.ts';
import type { StudioState } from '../studio/studio-state.ts';
import { openContextMenu } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import type { ToastKind } from '../ui/toast.ts';
import { ThumbnailCanvas } from './canvas-view.ts';
import { dataContent } from './data-panel.ts';
import {
  addElement,
  findElement,
  hasRoom,
  moveInOrder,
  newName,
  updateElement,
} from './design-edit.ts';
import { elementAction, elementMenu } from './element-actions.ts';
import { exportThumbnail } from './export-png.ts';
import { loadThumbnailFonts } from './fonts.ts';
import { LibraryColumn } from './library-column.ts';
import { propertiesContent } from './properties-panel.ts';
import type { ElementAction } from './property-editor.ts';
import type { ThumbnailScene } from './render.ts';
import { saveThumbnailStyle } from './save-style.ts';
import type { SourceData } from './source-data.ts';
import { ThumbnailSources } from './thumbnail-sources.ts';
import { YoutubePanel } from './youtube-panel.ts';

/** The kinds of picture a thumbnail shows. */
const PICTURE_TYPES = ['png', 'jpeg', 'webp'] as const;
/** What a thumbnail shows before its data is read. */
const NO_FACTS = { values: {}, status: { rank: null, topPlay: null, misses: null } };
/** The arrow keys' moves, reference pixels. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface ThumbnailWorkspaceConfig {
  readonly state: StudioState;
  /** The project's component theme as the video has it (the accent is shared). */
  theme(): Readonly<ComponentTheme>;
  /** The data of the project's own play. */
  projectData(): Promise<SourceData>;
  /** The name of the skin the video is drawn with. */
  skinName(): Promise<string>;
  readonly layoutPresets: LayoutPresetLibrary;
  toast(message: string, kind?: ToastKind): void;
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
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly exportButton: HTMLButtonElement;
  private readonly area: HTMLElement;
  private readonly resize: ResizeObserver;
  private readonly nudging: Nudge<{ x: number; y: number }>;
  private readonly youtube: YoutubePanel;
  private tab: Tab = 'properties';
  private selected: string | null = null;
  private snap = true;
  private size: (typeof THUMBNAIL_SIZES)[number] = THUMBNAIL_SIZES[0];
  /** The panel was not drawn again while one of its fields was being typed in. */
  private panelStale = false;

  constructor(config: ThumbnailWorkspaceConfig) {
    this.config = config;
    const { state } = config;
    this.sources = new ThumbnailSources({
      projectData: () => config.projectData(),
      skinName: () => config.skinName(),
      toast: (message, kind) => config.toast(message, kind),
      changed: () => this.update(),
    });
    this.nudging = new Nudge({
      show: (id, start, dx, dy) =>
        state.preview(
          {
            thumbnail: updateElement(state.committed.thumbnail, id, {
              x: start.x + dx,
              y: start.y + dy,
            }),
          },
          false,
        ),
      finish: (id) =>
        state.finish(`Nudge ${findElement(state.committed.thumbnail, id)?.name ?? 'element'}`),
      cancel: () => state.cancel(),
    });
    this.canvas = new ThumbnailCanvas({
      scene: () => this.scene(),
      selected: () => this.selected,
      select: (id) => this.select(id),
      preview: (id, change) => this.preview(id, change),
      finish: (label) => state.finish(label),
      cancel: () => state.cancel(),
      commit: (id, change, label) => this.change(id, change, label),
      committed: (id) => findElement(state.committed.thumbnail, id),
      snapping: () => this.snap,
      menu: (id, x, y) => this.menu(id, x, y),
    });
    this.library = new LibraryColumn({
      scene: () => this.scene(),
      selected: () => this.selected,
      select: (id) => this.select(id),
      applyTemplate: (id) => this.applyTemplate(id),
      saveStyle: () => void this.saveStyle(),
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
          false,
        ),
      toast: (message, kind) => config.toast(message, kind),
    });

    this.accentPicker = el('input', {
      class: 'studio-colour',
      attrs: { type: 'color', 'aria-label': 'Accent colour', 'data-thumb': 'accent' },
    });
    const accent = (): void =>
      state.preview({ theme: { ...this.config.theme(), accent: this.accentPicker.value } });
    this.accentPicker.addEventListener('input', accent);
    this.accentPicker.addEventListener('change', () => {
      accent();
      state.finish('Accent colour');
    });
    this.zoom = el('span', { class: 'studio-readout' });
    const head = el('div', { class: 'studio-panel__head thumb-head' }, [
      el(
        'span',
        {
          class: 'thumb-accent',
          attrs: { 'data-tip': 'Shared with the video’s widgets and scenes' },
        },
        [
          el('span', { text: 'Accent' }),
          this.accentPicker,
          el('span', { class: 'faint', text: 'shared with the video' }),
        ],
      ),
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
  }

  /** The workspace is shown: its fonts and data are read (again, when they failed). */
  show(): void {
    loadThumbnailFonts().then(
      () => {
        this.library.redrawTemplates();
        this.canvas.draw();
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
    if (this.selected !== null && findElement(design, this.selected) === undefined)
      this.selected = null;
    this.sources.follow(state.project.thumbnailSource, design);
    if (document.activeElement !== this.accentPicker)
      this.accentPicker.value = this.config.theme().accent;
    this.undoButton.disabled = state.undoLabel === null;
    this.redoButton.disabled = state.redoLabel === null;
    this.canvas.draw();
    this.library.update(!hasRoom(design));
    this.drawPanel();
    this.drawStrip();
  }

  private scene(): ThumbnailScene {
    const design = this.config.state.project.thumbnail;
    return {
      design,
      data: thumbnailData(this.sources.data?.facts ?? NO_FACTS, design.fields),
      accent: this.config.theme().accent,
      pictures: this.sources.pictures(),
    };
  }

  private select(id: string | null): void {
    if (id === this.selected) return;
    this.selected = id;
    if (id !== null) this.tab = 'properties';
    this.canvas.draw();
    this.library.update(!hasRoom(this.config.state.project.thumbnail));
    this.drawPanel();
  }

  private commit(design: ThumbnailDesign, label: string): void {
    this.config.state.commit({ thumbnail: design }, label, false);
  }

  private change(id: string, change: Partial<ThumbnailElement>, label: string): void {
    this.commit(updateElement(this.config.state.committed.thumbnail, id, change), label);
  }

  private preview(id: string, change: Partial<ThumbnailElement>): void {
    const { state } = this.config;
    state.preview({ thumbnail: updateElement(state.committed.thumbnail, id, change) }, false);
  }

  private reorder(moved: string, onto: string): void {
    const design = this.config.state.committed.thumbnail;
    const { elements } = design;
    const from = elements.findIndex((entry) => entry.id === moved);
    const to = elements.findIndex((entry) => entry.id === onto);
    const target = elements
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
    // Not while a field of it is being typed in, or a slider dragged (it is drawn after).
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      this.body.contains(active) &&
      active.matches('input:not([type="checkbox"]):not([type="radio"]), textarea')
    ) {
      this.panelStale = true;
      return;
    }
    this.panelStale = false;
    this.drawTabs();
    const { state } = this.config;
    if (this.tab === 'data') {
      this.body.replaceChildren(
        ...dataContent({
          source: () => state.project.thumbnailSource,
          sourceLabel: () => this.sources.data?.label ?? null,
          // As drawn: the status follows the values typed in.
          values: () => (this.sources.data === null ? null : this.scene().data.values),
          fields: () => state.project.thumbnail.fields,
          setSource: (source) => state.commit({ thumbnailSource: source }, 'Thumbnail data', false),
          setField: (token, source) => {
            const fields = { ...state.committed.thumbnail.fields };
            if (source === undefined) delete fields[token];
            else fields[token] = source;
            this.commit({ ...state.committed.thumbnail, fields }, `{${token}}`);
          },
          library: () => this.sources.readIndex(),
        }),
      );
      return;
    }
    this.body.replaceChildren(
      ...propertiesContent({
        element: () => findElement(state.project.thumbnail, this.selected),
        current: (id) => findElement(state.committed.thumbnail, id),
        data: () => this.scene().data,
        accent: () => this.config.theme().accent,
        sourceLabel: () => this.sources.data?.label ?? 'this project',
        preview: (id, change) => this.preview(id, change),
        finish: (label) => state.finish(label),
        commit: (id, change, label) => this.change(id, change, label),
        act: (action) => this.act(action),
        pickPicture: () => this.pickPicture(),
      }),
    );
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

  private applyTemplate(id: string): void {
    const template = THUMBNAIL_TEMPLATES.find((entry) => entry.id === id);
    if (template === undefined) return;
    const before = this.config.state.committed.thumbnail;
    const applied = applyTemplate(before, id);
    this.commit(applied, `Apply ${template.name}`);
    const own = (design: ThumbnailDesign): number =>
      design.elements.filter((element) => isUserElement(element.id)).length;
    const left = own(before) - own(applied);
    if (left > 0) {
      this.config.toast(
        `Applied the template ${template.name} · ${left} of your own elements did not fit (at most ${THUMBNAIL_LIMITS.elements}) and were left out; Ctrl+Z brings them back`,
        'warning',
      );
    } else {
      this.config.toast(`Applied the template ${template.name} · your own elements were kept`);
    }
  }

  private async pickPicture(): Promise<AssetRef | null> {
    const sha256 = await libraryFileChooser(this.config.toast).pick(PICTURE_TYPES);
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
      this.config.toast(
        `A thumbnail has at most ${THUMBNAIL_LIMITS.elements} elements.`,
        'warning',
      );
      return;
    }
    const picture = type === 'image' ? await this.pickPicture() : null;
    if (type === 'image' && picture === null) return;
    const design = this.config.state.committed.thumbnail;
    const kind = THUMBNAIL_TYPE_NAMES[type];
    const name = picture?.name.replace(/\.[^.]+$/, '') || newName(design, kind);
    const added = addElement(design, type, name);
    if (added === null) return;
    const elements = added.design.elements.map((element) =>
      element.id === added.id && element.type === 'image' && picture !== null
        ? { ...element, source: picture }
        : element,
    );
    this.commit({ ...added.design, elements }, `Add ${kind}`);
    this.select(added.id);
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
      await Promise.all([loadThumbnailFonts(), this.sources.ready()]);
      const saved = await exportThumbnail(this.scene(), this.size);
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
    const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey;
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
    if (arrow !== undefined && !ctrl && this.selected !== null) {
      const step = event.shiftKey ? 10 : 1;
      const { state } = this.config;
      this.nudging.move(this.selected, arrow[0] * step, arrow[1] * step, () => {
        const element = findElement(state.committed.thumbnail, this.selected);
        return element === undefined || element.locked || element.type === 'bg'
          ? undefined
          : { x: element.x, y: element.y };
      });
      return true;
    }
    if (this.canvas.dragging || this.selected === null || event.repeat) return false;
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
    if (this.selected !== null) {
      this.select(null);
      return true;
    }
    return false;
  }

  destroy(): void {
    this.nudging.end();
    this.nudging.dispose();
    this.resize.disconnect();
    this.canvas.dispose();
    this.sources.dispose();
    this.element.remove();
    this.actions.remove();
  }
}
