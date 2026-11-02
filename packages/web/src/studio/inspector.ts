/**
 * The studio's inspector: what is selected and how to change it. For an element of the layout:
 * its style (thumbnails of the styles of its type the renderer draws), the style's options (a
 * form made from the style's option schema), its place, size, turn, opacity and anchor, the
 * scenes it shows in, and a reset to its defaults. For a clip of the time line: whether an intro
 * or outro card plays and how long, and its scene's style and options (the failure clip's card
 * too), a gameplay clip's bounds, a transition's kind and length.
 * Every change is one step of the studio's history.
 */

import { ANCHORS, ELEMENT_TYPE_INFO, VIDEO_SCENES } from '@ord/core';
import type { Anchor, LayoutRect, PlacedElement, VideoScene } from '@ord/core';
import type { PlayFacts } from '@ord/core/edit';
import { el } from '../dom.ts';
import { boxOnStyleChange, drawnStylesOf } from '../render/hud/hud-styles.ts';
import { Select } from '../ui/select.ts';
import {
  canDelete,
  canHide,
  canRotate,
  deleteElement,
  elementName,
  normalizeDegrees,
  resetElement,
  roundRect,
  setOption,
  setStyle,
  toggleScene,
  updateElement,
} from './layout-edit.ts';
import { formRow, numberField, optionRows } from './options-form.ts';
import type { FileChooser } from './options-form.ts';
import type { StudioState } from './studio-state.ts';
import { isScrubbing } from './scrub.ts';
import { styleThumb } from './thumbs.ts';
import { clipParts } from './clip-inspector.ts';
import { elementNames } from './timeline/labels.ts';

/** The names of the scenes in "Visible in". */
export const SCENE_LABELS: Readonly<Record<VideoScene, string>> = {
  gameplay: 'Gameplay',
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
  failCard: 'Fail',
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
  /** The play's facts and the project's frame length, for the clips' transitions. */
  facts(): PlayFacts;
  frameMs(): number;
  /** How pictures are chosen for the elements the user adds. */
  readonly files: FileChooser;
}

/** A section heading. */
function section(text: string): HTMLElement {
  return el('div', { class: 'studio-sec', text });
}

export class Inspector {
  readonly element: HTMLElement;
  private readonly body: HTMLElement;
  private readonly config: InspectorConfig;
  /** What the form was last drawn for. */
  private shown = '';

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
    this.shown = '';
    this.update();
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
    const clip = state.lastSelected === 'clip' ? state.clip : null;
    const shown = JSON.stringify([
      state.element,
      state.selected,
      element ?? null,
      clip === null ? null : state.timeline,
      clip === null ? null : state.project.scenes,
    ]);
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
    if (typing !== null && shown === this.shown) return;
    this.shown = shown;
    this.draw(element, clip);
    if (typing !== null) keepTyping(typing, this.body);
  }

  private draw(element: PlacedElement | undefined, clip: string | null): void {
    if (element !== undefined) this.body.replaceChildren(...this.elementParts(element));
    else if (clip !== null) {
      const { state } = this.config;
      this.body.replaceChildren(
        ...clipParts(
          { state, facts: this.config.facts(), frameMs: this.config.frameMs() },
          clip,
          elementNames(state.layout),
        ),
      );
    } else {
      this.body.replaceChildren(
        el('p', {
          class: 'studio-empty',
          text: 'Select an element on the monitor or in the layers, or a clip on the timeline.',
        }),
      );
    }
  }

  private edit(
    label: string,
    change: (layout: StudioState['layout']) => StudioState['layout'],
  ): void {
    const { state } = this.config;
    const layout = change(state.layout);
    // A field committed twice with the same text (as it is left, and drawn over) is one step.
    if (JSON.stringify(layout) === JSON.stringify(state.layout)) return;
    state.commit({ layout }, label);
  }

  private elementParts(element: PlacedElement): HTMLElement[] {
    const info = ELEMENT_TYPE_INFO[element.type];
    const name = elementName(element);
    const styles = drawnStylesOf(element.type);
    const style = styles.find((entry) => entry.id === element.styleId);
    const parts: HTMLElement[] = [
      el('div', { class: 'studio-insp__head' }, [
        el('div', { class: 'studio-insp__kind', text: `${info.name} · ${element.id}` }),
        el('div', { class: 'studio-insp__name', text: name }),
      ]),
    ];
    if (styles.length > 0) {
      parts.push(section('Style'));
      parts.push(
        el(
          'div',
          { class: 'studio-styles', attrs: { 'data-studio': 'styles' } },
          styles.map((entry) => {
            const button = el(
              'button',
              {
                class: 'studio-style',
                attrs: {
                  type: 'button',
                  'aria-pressed': String(entry.id === element.styleId),
                  'data-style': entry.id,
                },
              },
              [styleThumb(element.type, entry.id), el('span', { text: entry.name })],
            );
            button.addEventListener('click', () => {
              if (entry.id === element.styleId) return;
              const box = boxOnStyleChange(element.styleId, entry.id);
              this.edit(`Style of ${name}`, (layout) =>
                setStyle(layout, element.id, entry.id, box),
              );
            });
            return button;
          }),
        ),
      );
    }
    if (style !== undefined && style.options.length > 0) {
      parts.push(section(`${style.name} options`));
      parts.push(
        ...optionRows(
          style.options,
          element.options,
          (key, value) =>
            this.edit(`Option of ${name}`, (layout) => setOption(layout, element.id, key, value)),
          this.config.files,
        ),
      );
    }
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
        attrs: { type: 'button' },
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

/**
 * Gives the field that replaced `typed` (the one of `body` with its name) what was typed in
 * `typed`, its caret and the focus, unless the value it was drawn with changed to something else
 * (an undo, another selection): what the user is typing is never lost to a redraw for another
 * change. Its text is committed when the user is done with it (`whenDone` in `options-form.ts`).
 */
function keepTyping(typed: HTMLInputElement | HTMLTextAreaElement, body: HTMLElement): void {
  const name = typed.dataset.field;
  if (name === undefined || typed.isConnected) return;
  const field = body.querySelector(`[data-field="${CSS.escape(name)}"]`);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field.type !== typed.type) return;
  // Drawn with what was typed (it was committed, as the typed field lost the focus): it only
  // takes the focus back.
  const committed = field.defaultValue === typed.value;
  if (!committed && field.defaultValue !== typed.defaultValue) return;
  field.focus();
  field.value = typed.value;
  if (typed.selectionStart !== null && typed.selectionEnd !== null) {
    try {
      field.setSelectionRange(typed.selectionStart, typed.selectionEnd);
    } catch {
      // A kind of input without a caret (a number field).
    }
  }
}
