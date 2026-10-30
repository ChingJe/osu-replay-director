/**
 * The inspector's part for a scene of the video (an intro card, the results, the failure card):
 * its style, picked from thumbnails of the scene's styles, and the style's options, a form made
 * from the style's option schema. Every change is one step of the studio's history and shows on
 * the monitor, which draws the scene while its clip is selected.
 */

import { BUILTIN_STYLES, defaultOptions, resolveOptions } from '@ord/core';
import type { SceneChoice, SceneKind, SceneTemplate } from '@ord/core';
import { el } from '../dom.ts';
import { sceneClipName } from './clip-names.ts';
import { projectScenes } from '../playback/video-look.ts';
import { createSwitch } from '../ui/switch.ts';
import { formRow, optionRows } from './options-form.ts';
import type { StudioState } from './studio-state.ts';
import { sceneStyleThumb } from './thumbs.ts';

/** The name of a scene, as the studio writes it. */
export function sceneName(kind: SceneKind): string {
  return kind === 'failCard' ? 'Failure card' : sceneClipName(kind);
}

/** A section heading. */
function section(text: string): HTMLElement {
  return el('div', { class: 'studio-sec', text });
}

/**
 * `state`'s scenes with scene `kind` in `choice` (for the failure card, null: following the
 * failure effect), as one step called `label`.
 */
function setScene(
  state: StudioState,
  kind: SceneKind,
  choice: SceneChoice | null,
  label: string,
): void {
  if (choice === null && kind !== 'failCard') return;
  state.commit({ scenes: { ...state.project.scenes, [kind]: choice } }, label);
}

/**
 * The style picker and the options of scene `kind`; for the failure card also whether it follows
 * the failure effect (picking a style chooses it instead).
 */
export function sceneLookParts(state: StudioState, kind: SceneKind): HTMLElement[] {
  const choice = projectScenes(state.project)[kind];
  const name = sceneName(kind);
  const styles = BUILTIN_STYLES.stylesOf(kind);
  const parts: HTMLElement[] = [section('Style')];
  if (kind === 'failCard') {
    const follows = state.project.scenes.failCard === null;
    parts.push(
      formRow(
        'Card',
        createSwitch({
          label: 'Follows the failure effect',
          name: 'fail-card-follows',
          checked: follows,
          onChange: (checked) => setScene(state, kind, checked ? null : choice, `Card of ${name}`),
        }),
      ),
    );
  }
  parts.push(
    el(
      'div',
      { class: 'studio-styles', attrs: { 'data-studio': 'scene-styles' } },
      styles.map((style) => {
        const button = el(
          'button',
          {
            class: 'studio-style',
            attrs: {
              type: 'button',
              'aria-pressed': String(style.id === choice.styleId),
              'data-style': style.id,
            },
          },
          [sceneStyleThumb(style.id), el('span', { text: style.name })],
        );
        button.addEventListener('click', () => {
          if (style.id === choice.styleId) return;
          setScene(
            state,
            kind,
            { styleId: style.id, options: defaultOptions(style.options) },
            `Style of ${name}`,
          );
        });
        return button;
      }),
    ),
  );
  const style = BUILTIN_STYLES.get(choice.styleId);
  if (style !== undefined && style.options.length > 0) {
    const values = resolveOptions(style.options, choice.options).values;
    parts.push(
      section(`${style.name} options`),
      ...optionRows(style.options, values, (key, value) =>
        setScene(
          state,
          kind,
          { styleId: style.id, options: { ...values, [key]: value } },
          `Option of ${name}`,
        ),
      ),
    );
  }
  return parts;
}

/**
 * The scene of the clip selected, and how long it lasts; null when that is no scene, or when the
 * element selected after it does not show in that scene (the monitor shows the gameplay for
 * it). An element of the scene selected after its clip keeps the scene shown, so that it is
 * moved and resized where it shows.
 */
export function selectedScene(state: StudioState): { kind: SceneKind; duration: number } | null {
  const clip = state.timeline.clips.find((entry) => entry.id === state.clip);
  const scene =
    clip?.kind === 'scene'
      ? { kind: clip.scene, duration: clip.durationMs }
      : clip?.kind === 'fail'
        ? { kind: 'failCard' as const, duration: clip.cardMs }
        : null;
  if (scene === null || state.lastSelected === 'clip') return scene;
  const element = state.layout.elements.find((entry) => entry.id === state.element);
  return element === undefined || element.scenes.includes(scene.kind) ? scene : null;
}

/**
 * Selects the element `id` from a list (the layers): the scene shown stays when the element
 * shows in it, else the monitor goes back to the gameplay.
 */
export function selectListedElement(state: StudioState, id: string): void {
  const shown = selectedScene(state);
  const element = state.layout.elements.find((entry) => entry.id === id);
  if (shown === null || !element?.scenes.includes(shown.kind)) state.selectClip(null);
  state.selectElement(id);
}

/**
 * The moment of a scene lasting `duration` ms that the monitor shows it at: once everything has
 * appeared (a scene shorter than its template's ideal length is played faster), before it goes.
 */
export function settledTime(template: Pick<SceneTemplate, 'outMs'>, duration: number): number {
  return Math.max(0, duration - template.outMs - 1);
}
