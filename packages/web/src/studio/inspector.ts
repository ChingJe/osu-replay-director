/**
 * The studio's inspector: what is selected and how to change it. For an element of the layout:
 * its style (thumbnails of the styles of its type the renderer draws), the style's options (a
 * form made from the style's option schema), its place, size, turn, opacity and anchor, the
 * scenes it shows in, and a reset to its defaults. For a clip of the time line: whether an intro
 * or outro card plays and how long, and its scene's style and options, a playfield clip's bounds.
 * Every change is one step of the studio's history.
 */

import { ANCHORS, ELEMENT_TYPE_INFO, MAX_ELEMENT_NAME, VIDEO_SCENES } from '@ord/core';
import type { Anchor, LayoutRect, PlacedElement, SceneData, VideoScene } from '@ord/core';
import { isWholeLink } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { assetsVersion } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import {
  canDelete,
  canHide,
  canRotate,
  deleteElement,
  elementName,
  normalizeDegrees,
  renameElement,
  resetElement,
  roundRect,
  toggleScene,
  updateElement,
} from '../project/layout-edit.ts';
import { formRow, numberField } from '../ui/options-form.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';
import { editLayout } from './panel/edit-layout.ts';
import { styleRows } from './panel/element-rows.ts';
import type { StyleFolds } from './style-fold.ts';
import type { FileChooser } from '../ui/options-form.ts';
import type { StudioState } from '../project/studio-state.ts';
import { isScrubbing } from '../ui/number-scrub.ts';
import { elementNames } from './timeline/labels.ts';
import type { KeyController } from './timeline/key-controller.ts';
import { clipPanel } from './panel/clip-panel.ts';
import type { PanelContext } from './panel/context.ts';
import { keepTyping } from './keep-typing.ts';
import type { SkinDefaults } from '../project/skin-gameplay.ts';
import { projectPanel } from './panel/project-panel.ts';
import { gapPanel, multiPanel, trackPanel } from './panel/selection-panels.ts';
import { transitionPanel } from './panel/transition-panel.ts';

/** The names of the scenes in "Visible in". */
export const SCENE_LABELS: Readonly<Record<VideoScene, string>> = {
  gameplay: 'Gameplay',
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
};

const ANCHOR_LABELS: Readonly<Record<Anchor, string>> = {
  auto: 'Auto',
  left: 'Left',
  center: 'Centre',
  right: 'Right',
};

export interface InspectorConfig {
  readonly state: StudioState;
  /** The boxes of the elements drawn (`GameRenderer.elementBoxes`), reference pixels. */
  boxes(): ReadonlyMap<string, LayoutRect>;
  /** The settings a new project starts from (the Project panel's reset goes back to them). */
  defaults(): SkinDefaults;
  /** The play's facts and the project's frame length, for the panel's frame-sized steps. */
  facts(): PlayFacts;
  frameMs(): number;
  /** How pictures are chosen for the elements the user adds. */
  readonly files: FileChooser;
  /** What the style picker has folded. */
  readonly styleFolds: StyleFolds;
  /** The acronyms of the replay's mods. */
  replayMods(): readonly string[];
  /** The play's scene data, once the preview has it. */
  sceneData(): SceneData | null;
  /** The playhead, video ms. */
  playhead(): number;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
  /** Starts playing from the playhead (nothing when it plays). */
  play(): void;
  /** The timeline's keyframe controls (the curve editor lives in the panel). */
  keys(): KeyController;
  /** Brings the timeline's row of the track or group `id` into view. */
  reveal(id: string): void;
  /** Reads the library's files again and draws what shows them. */
  refreshFiles(): void;
  /** Shows the Mixer tab of the timeline panel. */
  openMixer(): void;
}

/** A section heading. */
function section(text: string): HTMLElement {
  return el('div', { class: 'studio-sec', text });
}

/** Whether the lists `a` and `b` hold the same things (compared with `===`). */
function same(a: readonly unknown[] | null, b: readonly unknown[]): boolean {
  return a !== null && a.length === b.length && a.every((item, index) => item === b[index]);
}

export class Inspector {
  readonly element: HTMLElement;
  private readonly body: HTMLElement;
  private readonly config: InspectorConfig;
  /** What the panel was last drawn for. */
  private shown: readonly unknown[] | null = null;

  constructor(config: InspectorConfig) {
    this.config = config;
    this.body = el('div', { class: 'studio-panel__body', attrs: { 'data-studio': 'inspector' } });
    this.element = el('section', { class: 'studio-panel studio-insp' }, [
      el('div', { class: 'studio-panel__head' }, [
        el('span', { class: 'studio-panel__title', text: 'Inspector' }),
      ]),
      this.body,
    ]);
  }

  /** Draws it again even when what it shows did not change (the files' names became known). */
  redraw(): void {
    this.shown = null;
    this.update();
  }

  /** The things the panel is drawn from: it is drawn again when one of them is another. */
  private inputs(element: PlacedElement | undefined): unknown[] {
    const { state } = this.config;
    const timeline = element === undefined;
    // The playhead matters where values are read at it: the transform of a clip.
    const valued = timeline && state.clip !== null;
    return [
      state.settled,
      state.element,
      state.selected,
      element === undefined ? null : JSON.stringify(element),
      timeline ? state.timeline : null,
      timeline ? state.project.scenes : null,
      timeline ? state.project.inOut : null,
      valued ? Math.round(this.config.playhead() / this.config.frameMs()) : null,
      timeline ? this.config.keys().selection : null,
      assetsVersion(),
      installedPacks(),
      // The project panel's Skin & gameplay section, and the settings it resets to.
      timeline ? state.committed.skinId : null,
      timeline ? state.committed.gameplay : null,
      timeline ? this.config.defaults().playback : null,
      timeline ? this.config.defaults().skinId : null,
      timeline ? this.config.defaults().showHit300 : null,
    ];
  }

  /** Draws it again for the state as it is (not while one of its fields is being typed in). */
  update(): void {
    // A field being dragged is not drawn over: it would end the drag.
    if (isScrubbing()) return;
    const { state } = this.config;
    // What was selected last, the element or the clip, is what the inspector shows.
    const element =
      state.lastSelected === 'element'
        ? state.layout.elements.find((entry) => entry.id === state.element)
        : undefined;
    const shown = this.inputs(element);
    // A field being typed in keeps its text: nothing is drawn while what it shows is the same,
    // and when it is drawn again for another change (a field committed just before, drawn on
    // the next frame), the field is given back what was typed (see `keepTyping`).
    const active = document.activeElement;
    const typing =
      (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
      this.body.contains(active) &&
      active.type !== 'range'
        ? active
        : null;
    if (same(this.shown, shown)) return;
    // The playhead moving does not take a field away from the user typing in it.
    if (typing !== null && this.shown !== null && same(this.shown.slice(0, 7), shown.slice(0, 7))) {
      this.shown = shown;
      return;
    }
    this.shown = shown;
    // Its text goes to the field drawn in its place, not to the project: losing the focus because
    // it is taken out of the page is no commit.
    if (typing !== null) typing.dataset.replaced = '';
    this.draw(element);
    if (typing !== null) keepTyping(typing, this.body);
  }

  /** What the timeline's panels read of the studio now. */
  private context(): PanelContext {
    const { state } = this.config;
    return {
      state,
      defaults: this.config.defaults(),
      facts: this.config.facts(),
      frameMs: this.config.frameMs(),
      playhead: this.config.playhead(),
      playheadNow: () => this.config.playhead(),
      seek: (ms) => this.config.seek(ms),
      play: () => this.config.play(),
      keys: this.config.keys(),
      elements: elementNames(state.layout),
      files: this.config.files,
      styleFolds: this.config.styleFolds,
      replayMods: this.config.replayMods(),
      sceneData: this.config.sceneData(),
      reveal: (id) => this.config.reveal(id),
      refreshFiles: () => this.config.refreshFiles(),
      openMixer: () => this.config.openMixer(),
    };
  }

  private draw(element: PlacedElement | undefined): void {
    if (element !== undefined) {
      this.body.replaceChildren(...this.elementParts(element));
      return;
    }
    const { state } = this.config;
    const selected = state.selected;
    const ctx = this.context();
    let rows: HTMLElement[];
    if (selected.transition !== null) rows = transitionPanel(ctx);
    else if (selected.gap !== null) rows = gapPanel(ctx);
    else if (selected.clips.length === 1 || isWholeLink(state.timeline, selected.clips)) {
      // A clicked link is selected whole; the inspector shows the clip that was clicked (the last).
      rows = clipPanel(ctx, selected.clips[selected.clips.length - 1]!);
    } else if (selected.clips.length > 1) rows = multiPanel(ctx, selected.clips);
    else if (selected.tracks.length > 0) rows = trackPanel(ctx, selected.tracks);
    else rows = projectPanel(ctx);
    this.body.replaceChildren(...rows);
  }

  private edit(
    label: string,
    change: (layout: StudioState['layout']) => StudioState['layout'],
  ): void {
    editLayout(this.config.state, label, change);
  }

  /** The element's name: what the timeline and the panels call it (empty: its type's). */
  private nameRow(element: PlacedElement): HTMLElement {
    const input = el('input', {
      attrs: {
        type: 'text',
        value: element.name ?? '',
        placeholder: ELEMENT_TYPE_INFO[element.type].name,
        maxlength: String(MAX_ELEMENT_NAME),
        'aria-label': 'Element name',
        'data-field': 'element-name',
      },
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.blur();
    });
    input.addEventListener('change', () =>
      this.edit(`Rename ${elementName(element)}`, (layout) =>
        renameElement(layout, element.id, input.value),
      ),
    );
    return formRow('Name', el('label', { class: 'input input--sm' }, [input]));
  }

  /** Whether the element is locked: a locked element cannot be moved on the monitor. */
  private lockRow(element: PlacedElement): HTMLElement {
    return formRow(
      'Locked',
      createSwitch({
        label: 'Locked on the monitor',
        name: 'element-locked',
        checked: element.locked,
        onChange: (locked) =>
          this.edit(`${locked ? 'Lock' : 'Unlock'} ${elementName(element)}`, (layout) =>
            updateElement(layout, element.id, { locked }),
          ),
      }),
    );
  }

  private elementParts(element: PlacedElement): HTMLElement[] {
    const info = ELEMENT_TYPE_INFO[element.type];
    const name = elementName(element);
    const parts: HTMLElement[] = [
      el('div', { class: 'studio-insp__head' }, [
        el('div', { class: 'studio-insp__kind', text: `${info.name} · ${element.id}` }),
        el('div', { class: 'studio-insp__name', text: name }),
      ]),
      this.nameRow(element),
      this.lockRow(element),
      ...styleRows(
        this.config.state,
        element,
        this.config.files,
        this.config.styleFolds,
        this.config.replayMods(),
      ),
    ];
    parts.push(section('Transform'), ...this.transformRows(element, name));
    const scenes = info.scenes;
    if (scenes.length > 1) {
      parts.push(section('Visible in'));
      parts.push(
        el(
          'div',
          { class: 'studio-scenes' },
          VIDEO_SCENES.filter((scene) => scenes.includes(scene)).map((scene) => {
            const button = el('button', {
              class: 'btn btn--sm studio-scene',
              text: SCENE_LABELS[scene],
              attrs: {
                type: 'button',
                'aria-pressed': String(element.scenes.includes(scene)),
                'data-scene': scene,
              },
            });
            button.addEventListener('click', () =>
              this.edit(`Scenes of ${name}`, (layout) => toggleScene(layout, element.id, scene)),
            );
            return button;
          }),
        ),
      );
    }
    const reset = el('button', {
      class: 'btn btn--sm',
      text: 'Reset to default',
      attrs: { type: 'button', 'data-studio': 'reset-element' },
    });
    reset.addEventListener('click', () =>
      this.edit(`Reset ${name}`, (layout) => resetElement(layout, element.id)),
    );
    const actions = el('div', { class: 'studio-actions' }, [reset]);
    if (canDelete(element)) {
      const remove = el('button', {
        class: 'btn btn--sm btn--ghost',
        text: 'Delete',
        attrs: { type: 'button', 'data-studio': 'delete-element' },
      });
      remove.addEventListener('click', () =>
        this.edit(`Delete ${name}`, (layout) => deleteElement(layout, element.id)),
      );
      actions.append(remove);
    }
    if (canHide(element)) {
      const hide = el('button', {
        class: 'btn btn--sm btn--ghost',
        text: element.visible ? 'Hide' : 'Show',
        attrs: { type: 'button', 'data-studio': 'toggle-element' },
      });
      hide.addEventListener('click', () =>
        this.edit(`${element.visible ? 'Hide' : 'Show'} ${name}`, (layout) =>
          updateElement(layout, element.id, { visible: !element.visible }),
        ),
      );
      actions.append(hide);
    }
    parts.push(actions);
    return parts;
  }

  /** Shows `change` of `element` while a field is dragged; `finishDrag` makes it one step. */
  private previewElement(element: PlacedElement, change: Partial<PlacedElement>): void {
    const { state } = this.config;
    state.preview({ layout: updateElement(state.committed.layout, element.id, change) });
  }

  private transformRows(element: PlacedElement, name: string): HTMLElement[] {
    const { state } = this.config;
    // The box as drawn, as the monitor shows it: a skin element's width follows the skin.
    const box = this.config.boxes().get(element.id) ?? element.rect ?? null;
    const rows: HTMLElement[] = [];
    if (box !== null) {
      // The box as these fields last set it: a field committed before the panel is drawn again
      // (X, then Y at once) builds on the one before, not on the box the panel was drawn with.
      let current = box;
      const uniform =
        ELEMENT_TYPE_INFO[element.type].sizing === 'uniform' || element.styleId.endsWith('.skin');
      /** The box with `key` set to `value`; a uniform element keeps its proportions. */
      const rectWith = (key: keyof LayoutRect, value: number): LayoutRect => {
        if (uniform && key === 'width') {
          return roundRect({
            ...current,
            width: value,
            height: (current.height * value) / current.width,
          });
        }
        if (uniform && key === 'height') {
          return roundRect({
            ...current,
            height: value,
            width: (current.width * value) / current.height,
          });
        }
        return roundRect({ ...current, [key]: value });
      };
      const field = (key: keyof LayoutRect, prefix: string): HTMLElement => {
        const label = `${key === 'x' || key === 'y' ? 'Position' : 'Size'} of ${name}`;
        const sized = key === 'width' || key === 'height';
        return numberField({
          value: box[key],
          name: `transform-${key}`,
          prefix,
          scrub: {
            perPixel: 1,
            ...(sized ? { min: 1 } : {}),
            live: (value) => this.previewElement(element, { rect: rectWith(key, value) }),
            end: () => {
              state.finish(label);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (value) => {
            if (sized && value < 1) return;
            current = rectWith(key, value);
            const rect = current;
            this.edit(label, (layout) => updateElement(layout, element.id, { rect }));
          },
        });
      };
      rows.push(
        formRow(
          'Position',
          el('div', { class: 'studio-pair' }, [field('x', 'X'), field('y', 'Y')]),
        ),
        formRow(
          'Size',
          el('div', { class: 'studio-pair' }, [field('width', 'W'), field('height', 'H')]),
        ),
      );
    }
    if (canRotate(element)) {
      const label = `Rotation of ${name}`;
      rows.push(
        formRow(
          'Rotation',
          numberField({
            value: element.rotation,
            name: 'transform-rotation',
            unit: '°',
            scrub: {
              perPixel: 0.5,
              live: (value) => this.previewElement(element, { rotation: normalizeDegrees(value) }),
              end: () => {
                state.finish(label);
              },
              cancel: () => state.cancel(),
            },
            onCommit: (value) =>
              this.edit(label, (layout) =>
                updateElement(layout, element.id, { rotation: normalizeDegrees(value) }),
              ),
          }),
        ),
      );
    }
    const opacityLabel = `Opacity of ${name}`;
    const opacityOf = (percent: number): number =>
      Math.min(1, Math.max(0, Math.round(percent * 10) / 1000));
    rows.push(
      formRow(
        'Opacity',
        numberField({
          value: Math.round(element.opacity * 1000) / 10,
          name: 'transform-opacity',
          unit: '%',
          scrub: {
            perPixel: 0.5,
            min: 0,
            max: 100,
            decimals: 1,
            live: (value) => this.previewElement(element, { opacity: opacityOf(value) }),
            end: () => {
              state.finish(opacityLabel);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (value) =>
            this.edit(opacityLabel, (layout) =>
              updateElement(layout, element.id, { opacity: opacityOf(value) }),
            ),
        }),
      ),
      formRow(
        'Anchor',
        new Select<Anchor>({
          label: 'Anchor',
          name: 'transform-anchor',
          small: true,
          options: ANCHORS.map((anchor) => ({ value: anchor, label: ANCHOR_LABELS[anchor] })),
          value: element.anchor,
          onChange: (anchor) =>
            this.edit(`Anchor of ${name}`, (layout) =>
              updateElement(layout, element.id, { anchor }),
            ),
        }).element,
      ),
    );
    return rows;
  }
}
