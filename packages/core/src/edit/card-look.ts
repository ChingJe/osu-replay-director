/**
 * The looks of the cards on a time line. Every card clip owns its style and options; the project
 * and the layout presets keep one look per kind of card, which is what a card placed without a
 * look of its own takes. These read the clips only.
 */

import { copyData } from '../field-checks.ts';
import { behindField } from '../scenes/card-behind.ts';
import { backgroundsOfCards } from './card-backgrounds.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice, SceneLooks } from '../style-packs/scene-styles.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';
import { lookKey } from './clip-look.ts';
import { withLeftPlay } from './plays.ts';
import type { StyledLook } from './clip-look.ts';

/** Every card clip of the time line, track by track (enabled or not). */
export function cardClipsOf(timeline: Pick<EditTimeline, 'video'>): SceneClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is SceneClip => clip.kind === 'scene'),
  );
}

/** The key of a card's look (see `lookKey`): its scene, style, options and theme, the player and beatmap values it shows, the best scores it lists, the mods it hides and the skin of its mod icons. */
export function cardLookKey(
  card: Readonly<
    Pick<SceneClip, 'scene' | 'styleId' | 'options' | 'theme'> &
      Pick<StyledLook, 'player' | 'secondPlayer' | 'beatmap' | 'topPlays' | 'skinId' | 'hiddenMods'>
  >,
): string {
  return lookKey({
    type: card.scene,
    styleId: card.styleId,
    options: card.options,
    theme: card.theme,
    player: card.player,
    secondPlayer: card.secondPlayer,
    beatmap: card.beatmap,
    topPlays: card.topPlays,
    skinId: card.skinId,
    hiddenMods: card.hiddenMods,
  });
}

/**
 * The key of the look of `clip`, a card or an element: made from the clip itself, so that a field
 * a clip gains later is part of it without another place being changed (a key written out by hand
 * misses the new field, and what is looked up by it is not found).
 */
export function styledLookKey(clip: Readonly<ElementClip | SceneClip>): string {
  return clip.kind === 'scene' ? cardLookKey(clip) : lookKey(clip);
}

/** Every clip that has a style and options of its own, the element clips and the cards (enabled or not). */
export function styledClipsOf(timeline: Pick<EditTimeline, 'video'>): (ElementClip | SceneClip)[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ElementClip | SceneClip => clip.kind === 'element' || clip.kind === 'scene',
    ),
  );
}

/**
 * The cards of `kind` in the order of the time line: by start (a disabled card counts, as in the
 * time line's structure); of two that start together, the one on the lower track first.
 */
export function orderedCardsOf(
  timeline: Pick<EditTimeline, 'video'>,
  kind: SceneKind,
): SceneClip[] {
  // Tracks are listed from the lowest and the sort is stable, so equal starts keep that order.
  return cardClipsOf(timeline)
    .filter((clip) => clip.scene === kind)
    .sort((a, b) => a.start - b.start);
}

/** The card of `kind` that comes first (see `orderedCardsOf`); null when there is none. */
export function firstCardOf(
  timeline: Pick<EditTimeline, 'video'>,
  kind: SceneKind,
): SceneClip | null {
  return orderedCardsOf(timeline, kind)[0] ?? null;
}

/** A copy of `choice` (a card's or a saved look) that shares nothing with it. */
function lookOf(choice: Readonly<SceneChoice>): SceneChoice {
  return {
    styleId: choice.styleId,
    options: copyData(choice.options),
    theme: copyData(choice.theme),
    ...(choice.skinId === undefined ? {} : { skinId: choice.skinId }),
    ...(choice.hiddenMods === undefined ? {} : { hiddenMods: [...choice.hiddenMods] }),
    ...(choice.behind === undefined ? {} : { behind: { ...choice.behind } }),
  };
}

/**
 * The looks of the cards of each kind, in the order of the cards; `fallback`'s for a kind without a
 * card. A card that does nothing to the picture under it says so, unless it has a background of its
 * own. Which play is on the left is the project's and no look: each says the first.
 */
export function cardLooksOf(
  timeline: Readonly<EditTimeline>,
  fallback: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
): SceneLooks {
  const looks = {} as SceneLooks;
  const own = backgroundsOfCards(timeline);
  const savedOf = (card: SceneClip): SceneChoice => {
    const look = lookOf(own.has(card.id) ? card : { behind: { dim: 0, blur: 0 }, ...card });
    return { ...look, options: withLeftPlay(look.options, 1) };
  };
  for (const kind of SCENE_KINDS) {
    const cards = orderedCardsOf(timeline, kind);
    looks[kind] = cards.length > 0 ? cards.map(savedOf) : fallback[kind].map(lookOf);
  }
  return looks;
}

/**
 * The look a card of each kind put in later takes: that of the first card of the kind on the time
 * line, else the first of `fallback`'s looks for it. What it does to the picture under it is that of
 * the first card that does something.
 */
export function newCardLooksOf(
  timeline: Pick<EditTimeline, 'video'>,
  fallback: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
): Record<SceneKind, SceneChoice> {
  const looks = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) {
    const lying = orderedCardsOf(timeline, kind).find((card) => card.behind !== undefined);
    const { behind, ...look } = lookOf(firstCardOf(timeline, kind) ?? firstLookOf(fallback, kind));
    looks[kind] = { ...look, ...behindField(lying?.behind ?? behind) };
  }
  return looks;
}

/** The first look `looks` has for `kind`: what a card with no card of its kind before it takes. */
function firstLookOf(
  looks: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
  kind: SceneKind,
): Readonly<SceneChoice> {
  return looks[kind][0]!;
}

/**
 * The first look of each kind of card: what a new time line (which has one card of each kind) and
 * a card put in on a time line with none of its kind take.
 */
export function firstLooksOf(
  looks: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
): Record<SceneKind, SceneChoice> {
  const firsts = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) firsts[kind] = firstLookOf(looks, kind);
  return firsts;
}
