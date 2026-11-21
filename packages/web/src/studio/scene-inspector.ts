/**
 * The inspector's part for a card clip (an intro card or the results): its length against the
 * style's natural length, then the style section it shares with the HUD elements (the style
 * picked from thumbnails, the style's options, the pack's info). Every change is one step of the
 * studio's history and shows on the monitor, which draws the scene while its clip is selected.
 */

import { defaultOptions, resolveOptions } from '@ord/core';
import type { OptionValue, SceneChoice, SceneKind, StyleDefinition } from '@ord/core';
import type { VideoClip } from '@ord/core/edit';
import { el } from '../dom.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { scenePackOf } from '../scenes/create-scene-view.ts';
import { drawnSceneTiming, lengthText } from '../scenes/drawn-timing.ts';
import type { StudioState } from '../project/studio-state.ts';
import { sceneName } from './timeline/labels.ts';
import { infoRow, withTip } from './panel/parts.ts';
import type { PanelContext } from './panel/context.ts';
import { styleSection } from './panel/style-section.ts';
import { sceneStillThumb } from './scene-still-thumb.ts';
import { sceneStyleThumb } from './thumbs.ts';
import { projectTheme } from '../playback/video-look.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';

/** What the "Length" row tells beside the clip's length, as a tip. */
function lengthTip(naturalMs: number): string {
  return `The clip's length on the timeline (drag its right edge). When it is shorter than the style's natural length (${(naturalMs / 1000).toFixed(1)} s), the enter animations run faster and finish proportionally earlier; the card's own fade in and out keep their length.`;
}

/**
 * The card clip's length and how it sits with the style's natural length: when the clip is
 * shorter, the factor the style's animations run faster by. Nothing can be typed here: the
 * clip's length is dragged on the timeline.
 */
function lengthRow(state: StudioState, clip: Extract<VideoClip, { kind: 'scene' }>): HTMLElement {
  const timing = drawnSceneTiming(state.project.scenes, clip.scene);
  const text =
    timing === null ? null : lengthText(clip.duration, clip.inPoint + clip.duration, timing);
  const value = el(
    'span',
    { class: 'studio-row__value', attrs: { 'data-studio': 'clip-length' } },
    [
      el('span', { text: text?.length ?? `${(clip.duration / 1000).toFixed(1)} s` }),
      ...(text === null ? [] : [el('span', { class: 'faint', text: ` · ${text.note}` })]),
    ],
  );
  const row = infoRow('Length', value);
  return timing === null ? row : withTip(row, lengthTip(timing.natural));
}

/** `state`'s scenes with scene `kind` in `choice`, as one step called `label`. */
function setScene(state: StudioState, kind: SceneKind, choice: SceneChoice, label: string): void {
  state.commit({ scenes: { ...state.project.scenes, [kind]: choice } }, label);
}

/** The choice with every option of `style` at its default. */
function freshChoice(style: StyleDefinition): SceneChoice {
  return { styleId: style.id, options: defaultOptions(style.options) };
}

/** What a pack of `type` styles, for the refusal of a pack of another type. */
function describeType(type: string): string {
  switch (type) {
    case 'playerCard':
      return 'player cards';
    case 'beatmapCard':
      return 'beatmap cards';
    case 'results':
      return 'the results';
    default:
      return `${type} elements`;
  }
}

/** The style section of scene `kind`. */
function sceneStyleRows(ctx: PanelContext, kind: SceneKind): HTMLElement[] {
  const { state } = ctx;
  const choice = state.project.scenes[kind];
  const name = sceneName(kind);
  const styles = currentStyles().stylesOf(kind);
  /** The choice as it stands now with `key` changed: the dialog or the form may be open across edits. */
  const withOption = (key: string, value: OptionValue): SceneChoice | null => {
    const now = state.project.scenes[kind];
    const style = currentStyles().get(now.styleId);
    if (style === undefined) return null;
    return {
      styleId: style.id,
      options: { ...resolveOptions(style.options, now.options).values, [key]: value },
    };
  };
  return styleSection({
    state,
    type: kind,
    describeType,
    styleId: choice.styleId,
    options: choice.options,
    styles,
    folds: ctx.styleFolds,
    files: ctx.files,
    thumb: (style) =>
      scenePackOf(style.id) === undefined
        ? sceneStyleThumb(style.id)
        : sceneStillThumb(
            style,
            style.id === choice.styleId
              ? resolveOptions(style.options, choice.options).values
              : null,
            projectTheme(state.project, loadPrefs()),
            ctx.sceneData,
          ),
    onStyle: (styleId) => {
      const style = currentStyles().get(styleId);
      if (style !== undefined) setScene(state, kind, freshChoice(style), `Style of ${name}`);
    },
    onInstalled: (pack) => {
      const style = currentStyles().get(pack.manifest.id);
      if (style !== undefined) setScene(state, kind, freshChoice(style), `Style of ${name}`);
    },
    onOption: (key, value) => {
      const next = withOption(key, value);
      if (next !== null) setScene(state, kind, next, `Option of ${name}`);
    },
    onReset: () => {
      const style = currentStyles().get(state.project.scenes[kind].styleId);
      if (style !== undefined)
        setScene(state, kind, freshChoice(style), `Reset options of ${name}`);
    },
  });
}

/** The rows of the card clip `clip` in the inspector: its length, then its style. */
export function sceneRows(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'scene' }>,
): HTMLElement[] {
  return [lengthRow(ctx.state, clip), ...sceneStyleRows(ctx, clip.scene)];
}

/** The kind of a card clip, for the panel's head: `Card clip · playerCard`. */
export const cardClipKind = (kind: SceneKind): string => `Card clip · ${kind}`;
