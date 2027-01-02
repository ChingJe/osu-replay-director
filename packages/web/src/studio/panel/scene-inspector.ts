/**
 * The inspector's part for a card clip (an intro card or the results): its length against its
 * style's natural length, what it does to the picture under it, then the style section it shares with the HUD elements (the style
 * picked from thumbnails, the style's options, the pack's info). The look is the clip's own: every
 * change is a `setLook` of the clips shown, one step of the studio's history, and shows on the
 * monitor, which draws the card while its clip is selected.
 */

import { isBoardDataKey, resolveOptions, themeAfterStyleChange } from '@ord/core';
import type { SceneKind } from '@ord/core';
import { comparesPlays, letterFactsOfClip, shapeOf, themeItemsUsedByAny } from '@ord/core/edit';
import type { SceneClip, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { drawnSceneTiming, drawnTimedLength, lengthText } from '../../scenes/drawn-timing.ts';
import { infoRow, withTip } from './parts.ts';
import type { PanelContext } from './context.ts';
import { commonLook, drawnValuesIn } from './common-look.ts';
import { lookEdits, themeEdits } from './look-edits.ts';
import { clipBeatmapRows } from './beatmap-data.ts';
import { clipBoardDataRows } from './board-data.ts';
import { clipPlayerRows, shownUnderCountry } from './player-data.ts';
import { clipTopPlayRows } from './top-plays-list.ts';
import { sourceRows } from './clip-replay.ts';
import { cardBehindRows } from './card-behind-rows.ts';
import { hiddenModsRows } from './hidden-mods-rows.ts';
import { modIconRows } from './mod-icon-rows.ts';
import { namedSide } from './play-rows.ts';
import { styleSection } from './style-section.ts';
import { clipFolderTarget } from '../style/clip-folder-target.ts';
import { sceneStillThumb } from '../style/scene-still-thumb.ts';

/** What the "Length" row tells beside the clip's length, as a tip. */
function lengthTip(naturalMs: number): string {
  return `The clip's length on the timeline (drag its right edge). When it is shorter than the style's natural length (${(naturalMs / 1000).toFixed(1)} s), the enter animations run faster and finish proportionally earlier; the card's own fade in and out keep their length.`;
}

/**
 * The card clip's length and how it sits with the style's natural length: when the clip is
 * shorter, the factor the style's animations run faster by. Nothing can be typed here: the
 * clip's length is dragged on the timeline.
 */
function lengthRow(ctx: PanelContext, clip: Extract<VideoClip, { kind: 'scene' }>): HTMLElement {
  const timing = drawnSceneTiming(clip, ctx.state.timeline);
  const timed = drawnTimedLength(ctx.state.timeline, clip);
  const text = timing === null ? null : lengthText(clip.duration, timed, timing);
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

/**
 * The style section of `cards`, card clips of one kind (one clip, or several selected together: a
 * change is made to all of them in one step; see `commonLook` for what the picker and the fields
 * show when they differ). The look belongs to each clip: nothing is shared with another card of the
 * same kind.
 */
export function cardStyleRows(ctx: PanelContext, cards: readonly SceneClip[]): HTMLElement[] {
  const first = cards[0];
  if (first === undefined) return [];
  const { state } = ctx;
  const kind = first.scene;
  const styles = currentStyles().stylesOf(kind);
  const drawn = drawnValuesIn(styles);
  const looks = cards.map((card) => ({
    type: card.scene,
    styleId: card.styleId,
    options: card.options,
    theme: card.theme,
  }));
  const look = commonLook(looks, drawn);
  const single = cards.length === 1 ? first : null;
  // One card shows the values it is drawn with (a card stored before an option existed is drawn
  // with that option's stored meaning, not its default); a style that is not installed keeps
  // what the card stores.
  const options = single === null ? look.options : (drawn(looks[0]!) ?? single.options);
  const shape = shapeOf(state.timeline);
  const rows = styleSection({
    state,
    type: kind,
    describeType,
    styleId: look.styleId,
    options,
    mixed: look.mixed,
    undrawn: ctx.undrawnLine(cards),
    styles,
    folds: ctx.styleFolds,
    files: ctx.files,
    theme: first.theme,
    themeSection: {
      themes: cards.map((card) => card.theme),
      used: themeItemsUsedByAny(cards, currentStyles(), shape),
      letters: cards.map((card) => letterFactsOfClip(card, currentStyles(), shape)),
      edits: themeEdits(state, cards),
    },
    thumb: (style) =>
      sceneStillThumb(
        style,
        style.id === look.styleId ? resolveOptions(style.options, options).values : null,
        // The tile shows the card as choosing the style would make it: a style of a set in the
        // set's theme while the theme is unedited.
        style.id === look.styleId ? first.theme : themeAfterStyleChange(first.theme, style.id),
        ctx.sceneData,
        ctx.secondSceneData,
      ),
    ...lookEdits(
      state,
      cards.map((card) => card.id),
      kind,
    ),
    folder: clipFolderTarget(
      state,
      cards.map((card) => card.id),
      kind,
    ),
    hidden: (spec) =>
      // Several cards are not given one file together: a card's file is its own.
      (single === null && spec.kind === 'asset') ||
      shownUnderCountry(spec, first, shape) ||
      // The board data have a section of their own.
      isBoardDataKey(spec.key),
    named: (spec) => (comparesPlays(first) ? namedSide(ctx, spec) : spec),
    before: () =>
      clipBoardDataRows(
        state,
        cards,
        ctx.replayMods,
        ctx.modsDraft,
        ctx.sceneData,
        ctx.unsetScoresFrom,
      ),
    after: () => [...modIconRows(state, cards), ...hiddenModsRows(state, cards)],
  });
  // Clips in different styles have no style form; the choice of skin is still theirs.
  if (look.styleId === null)
    rows.push(...modIconRows(state, cards), ...hiddenModsRows(state, cards));
  return rows;
}

/** The rows of the card clip `clip` in the inspector: its length, what it shows of the play, what is behind it, then its style. */
export function sceneRows(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'scene' }>,
): HTMLElement[] {
  return [
    lengthRow(ctx, clip),
    ...sourceRows(ctx, [clip]),
    ...cardBehindRows(ctx.state, [clip]),
    ...cardStyleRows(ctx, [clip]),
    ...clipBeatmapRows(ctx, [clip]),
    ...clipTopPlayRows(ctx, [clip]),
    ...clipPlayerRows(ctx, [clip]),
  ];
}

/** The kind of a card clip, for the panel's head: `Card clip · playerCard`. */
export const cardClipKind = (kind: SceneKind): string => `Card clip · ${kind}`;
