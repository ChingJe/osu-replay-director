/**
 * The inspector's part for a scene of the video (an intro card or the results):
 * its style, picked from thumbnails of the scene's styles, and the style's options, a form made
 * from the style's option schema. Every change is one step of the studio's history and shows on
 * the monitor, which draws the scene while its clip is selected.
 */

import { BUILTIN_STYLES, defaultOptions, resolveOptions } from '@ord/core';
import type { SceneChoice, SceneKind, SceneTemplate } from '@ord/core';
import { el } from '../dom.ts';
import { sceneName } from './timeline/labels.ts';
import { optionRows } from '../ui/options-form.ts';
import type { StudioState } from '../project/studio-state.ts';
import { sceneStyleThumb } from './thumbs.ts';

/** A section heading. */
function section(text: string): HTMLElement {
  return el('div', { class: 'studio-sec', text });
}

/** `state`'s scenes with scene `kind` in `choice`, as one step called `label`. */
function setScene(state: StudioState, kind: SceneKind, choice: SceneChoice, label: string): void {
  state.commit({ scenes: { ...state.project.scenes, [kind]: choice } }, label);
}

/** The style picker and the options of scene `kind`. */
export function sceneLookParts(state: StudioState, kind: SceneKind): HTMLElement[] {
  const choice = state.project.scenes[kind];
  const name = sceneName(kind);
  const styles = BUILTIN_STYLES.stylesOf(kind);
  const parts: HTMLElement[] = [section('Style')];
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
 * The moment of a scene lasting `duration` ms that the monitor shows it at: once everything has
 * appeared (a scene shorter than its template's ideal length is played faster), before it goes.
 */
export function settledTime(template: Pick<SceneTemplate, 'outMs'>, duration: number): number {
  return Math.max(0, duration - template.outMs - 1);
}
