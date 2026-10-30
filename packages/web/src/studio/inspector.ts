/**
 * The studio's inspector: what is selected and how to change it. For an element of the layout:
 * its style (thumbnails of the styles of its type the renderer draws), the style's options (a
 * form made from the style's option schema), its place, size, turn, opacity and anchor, the
 * scenes it shows in, and a reset to its defaults. For a clip of the time line: whether an intro
 * or outro card plays and how long, and its scene's style and options (the failure clip's card
 * too), a gameplay clip's bounds, a transition's kind and length.
 * Every change is one step of the studio's history.
 */

import { ANCHORS, ELEMENT_TYPE_INFO, TRANSITION_KINDS, VIDEO_SCENES } from '@ord/core';
import type {
  Anchor,
  LayoutRect,
  PlacedElement,
  TimelineClip,
  TransitionKind,
  VideoScene,
} from '@ord/core';
import { el } from '../dom.ts';
import { boxOnStyleChange, drawnStylesOf } from '../render/hud/hud-styles.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { TRANSITION_INFO, played, transitionLabel } from './transition-labels.ts';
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
import { sceneLookParts } from './scene-inspector.ts';
import { styleThumb } from './thumbs.ts';
import { formatTenths, sceneClipName } from './clip-names.ts';
import {
  deleteClip,
  sceneDuration,
  clearElementSpans,
  setAllTransitions,
  setSceneClip,
  setTransition,
  transitionSegments,
} from './timeline-edit.ts';
import type { PlaySpan } from './timeline-edit.ts';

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
  /** What the time line can keep of the play, and the play's clock rate. */
  readonly play: PlaySpan;
  readonly clockRate: number;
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
    const { state } = this.config;
    // What was selected last, the element or the clip, is what the inspector shows.
    const element =
      state.lastSelected === 'element'
        ? state.layout.elements.find((entry) => entry.id === state.element)
        : undefined;
    const clip =
      state.lastSelected === 'clip'
        ? state.timeline.clips.find((entry) => entry.id === state.clip)
        : undefined;
    const shown = JSON.stringify([
      state.element,
      state.clip,
      element ?? null,
      clip ?? null,
      clip === undefined ? null : state.project.scenes,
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

  private draw(element: PlacedElement | undefined, clip: TimelineClip | undefined): void {
    if (element !== undefined) this.body.replaceChildren(...this.elementParts(element));
    else if (clip !== undefined) this.body.replaceChildren(...this.clipParts(clip));
    else {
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
    // The elements the user adds show in the gameplay only for now: the scenes do not draw the
    // layout's elements yet.
    const scenes = info.userAdded ? ['gameplay'] : info.scenes;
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
    if (this.config.state.timeline.spans.some((span) => span.elementId === element.id)) {
      const throughout = el('button', {
        class: 'btn btn--sm btn--ghost',
        text: 'Show throughout',
        attrs: { type: 'button', 'data-studio': 'clear-spans' },
      });
      throughout.addEventListener('click', () =>
        this.config.state.commit(
          { timeline: clearElementSpans(this.config.state.timeline, element.id) },
          `Show ${name} throughout`,
        ),
      );
      actions.append(throughout);
    }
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

  private transformRows(element: PlacedElement, name: string): HTMLElement[] {
    // The box as drawn, as the monitor shows it: a skin element's width follows the skin.
    const box = this.config.boxes().get(element.id) ?? element.rect ?? null;
    const rows: HTMLElement[] = [];
    if (box !== null) {
      // The box as these fields last set it: a field committed before the panel is drawn again
      // (X, then Y at once) builds on the one before, not on the box the panel was drawn with.
      let current = box;
      const setRect = (change: Partial<LayoutRect>, label: string): void => {
        current = roundRect({ ...current, ...change });
        const rect = current;
        this.edit(`${label} of ${name}`, (layout) => updateElement(layout, element.id, { rect }));
      };
      const uniform =
        ELEMENT_TYPE_INFO[element.type].sizing === 'uniform' || element.styleId.endsWith('.skin');
      const field = (key: keyof LayoutRect, prefix: string): HTMLElement =>
        numberField({
          value: box[key],
          name: `transform-${key}`,
          prefix,
          onCommit: (value) => {
            if ((key === 'width' || key === 'height') && value < 1) return;
            if (uniform && key === 'width') {
              setRect({ width: value, height: (current.height * value) / current.width }, 'Size');
            } else if (uniform && key === 'height') {
              setRect({ height: value, width: (current.width * value) / current.height }, 'Size');
            } else {
              setRect({ [key]: value }, key === 'x' || key === 'y' ? 'Position' : 'Size');
            }
          },
        });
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
      rows.push(
        formRow(
          'Rotation',
          numberField({
            value: element.rotation,
            name: 'transform-rotation',
            unit: '°',
            onCommit: (value) =>
              this.edit(`Rotation of ${name}`, (layout) =>
                updateElement(layout, element.id, { rotation: normalizeDegrees(value) }),
              ),
          }),
        ),
      );
    }
    rows.push(
      formRow(
        'Opacity',
        numberField({
          value: Math.round(element.opacity * 100),
          name: 'transform-opacity',
          unit: '%',
          onCommit: (value) =>
            this.edit(`Opacity of ${name}`, (layout) =>
              updateElement(layout, element.id, {
                opacity: Math.min(1, Math.max(0, Math.round(value) / 100)),
              }),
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

  private clipParts(clip: TimelineClip): HTMLElement[] {
    const { state } = this.config;
    const head = (kind: string, name: string): HTMLElement =>
      el('div', { class: 'studio-insp__head' }, [
        el('div', { class: 'studio-insp__kind', text: kind }),
        el('div', { class: 'studio-insp__name', text: name }),
      ]);
    const commit = (label: string, timeline: StudioState['timeline'] | null): void => {
      if (timeline !== null) state.commit({ timeline }, label, false);
    };
    switch (clip.kind) {
      case 'scene':
        return [
          head('Scene clip', sceneClipName(clip.scene)),
          formRow(
            'Plays',
            createSwitch({
              label: 'Plays in the video',
              name: 'clip-enabled',
              checked: clip.enabled,
              onChange: (enabled) =>
                commit(
                  `${enabled ? 'Show' : 'Hide'} ${sceneClipName(clip.scene)}`,
                  setSceneClip(state.timeline, clip.id, { enabled }),
                ),
            }),
          ),
          formRow(
            'Length',
            numberField({
              value: clip.durationMs / 1000,
              name: 'clip-length',
              unit: 's',
              step: 0.1,
              onCommit: (seconds) =>
                commit(
                  `Length of ${sceneClipName(clip.scene)}`,
                  setSceneClip(state.timeline, clip.id, {
                    durationMs: sceneDuration(seconds * 1000),
                  }),
                ),
            }),
          ),
          ...sceneLookParts(state, clip.scene),
        ];
      case 'gameplay': {
        const remove = el('button', {
          class: 'btn btn--sm',
          text: 'Delete clip',
          attrs: { type: 'button', 'data-studio': 'delete-clip' },
        });
        remove.addEventListener('click', () => {
          commit('Delete clip', deleteClip(state.timeline, clip.id));
          state.selectClip(null);
        });
        const bounds =
          clip.start === null || clip.end === null
            ? 'The whole play'
            : `${formatTenths(clip.start)} – ${formatTenths(clip.end)}`;
        return [
          head('Gameplay clip', bounds),
          el('p', {
            class: 'studio-note',
            text: 'Drag its edges on the timeline to trim it; S splits it at the playhead.',
          }),
          el('div', { class: 'studio-actions' }, [remove]),
        ];
      }
      case 'transition': {
        const info = TRANSITION_INFO[clip.transition.kind];
        const around = transitionSegments(state.timeline, clip.id, this.config.play);
        const label =
          around === null
            ? info.name
            : transitionLabel(
                clip.transition,
                played(around.before, around.after, this.config.clockRate),
              );
        const all = el('button', {
          class: 'btn btn--sm',
          text: 'Use for every cut',
          attrs: { type: 'button', 'data-studio': 'transition-all' },
        });
        all.addEventListener('click', () =>
          commit('Transitions', setAllTransitions(state.timeline, clip.transition)),
        );
        return [
          head('Transition', label),
          formRow(
            'Kind',
            new Select<TransitionKind>({
              label: 'Transition',
              name: 'clip-transition',
              small: true,
              options: TRANSITION_KINDS.map((kind) => ({
                value: kind,
                label: TRANSITION_INFO[kind].name,
              })),
              value: clip.transition.kind,
              onChange: (kind) =>
                commit(
                  'Transition',
                  setTransition(state.timeline, clip.id, { ...clip.transition, kind }),
                ),
            }).element,
          ),
          el('p', { class: 'studio-note', text: info.description }),
          el('div', { class: 'studio-actions' }, [all]),
        ];
      }
      case 'fail':
        return [
          head('Failure', 'When the play fails'),
          el('p', {
            class: 'studio-note',
            text: 'Plays only when the play fails; the failure effect is in the export settings.',
          }),
          ...sceneLookParts(state, 'failCard'),
        ];
    }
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
