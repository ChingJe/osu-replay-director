/**
 * The inspector's part for a scene of the video (an intro card, the results, the failure card):
 * its style, picked from thumbnails of the scene's styles, and the style's options, a form made
 * from the style's option schema. Every change is one step of the studio's history and shows on
 * the monitor, which draws the scene while its clip is selected.
 */

import { BUILTIN_STYLES, defaultOptions, resolveOptions } from '@ord/core';
import type { SceneChoice, SceneKind, SceneTemplate } from '@ord/core';
import type { EffectiveTransition } from '@ord/core/edit';
import { el } from '../dom.ts';
import { sceneName } from './timeline/labels.ts';
import { projectScenes } from '../playback/video-look.ts';
import { createSwitch } from '../ui/switch.ts';
import { formRow, optionRows } from './options-form.ts';
import type { StudioState } from './studio-state.ts';
import { sceneStyleThumb } from './thumbs.ts';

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
 * The moment of a scene lasting `duration` ms that the monitor shows it at: once everything has
 * appeared (a scene shorter than its template's ideal length is played faster), before it goes.
 */
export function settledTime(template: Pick<SceneTemplate, 'outMs'>, duration: number): number {
  return Math.max(0, duration - template.outMs - 1);
}

/**
 * The moment of a card clip (ms from its start) that the monitor shows it at: its settled moment
 * (`settledTime`), kept out of the windows of the transitions into it and out of it, where the
 * card is partly faded and its background not its own. A window that leaves no such moment puts
 * it just after the window into the card.
 */
export function shownTime(
  template: Pick<SceneTemplate, 'outMs'>,
  clip: { start: number; duration: number },
  joins: { into: EffectiveTransition | null; out: EffectiveTransition | null },
): number {
  const { into, out } = joins;
  // One millisecond past the window in, one before the window out: the windows are half open.
  const first = into === null || into.kind === 'cut' ? 0 : into.end - clip.start + 1;
  const last = out === null || out.kind === 'cut' ? clip.duration : out.start - clip.start - 1;
  return Math.max(first, Math.min(settledTime(template, clip.duration), last));
}
