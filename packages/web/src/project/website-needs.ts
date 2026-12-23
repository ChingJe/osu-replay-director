/** What the clips of a project draw of the osu! website, by their styles and the values typed over. */

import {
  beatmapFieldsOf,
  boardQueryKey,
  boardQueryOf,
  overriddenFields,
  playerFieldsOf,
  readsBoard,
  resolveStyle,
  shownPictureReads,
  usesWebsite,
  writesToken,
} from '@ord/core';
import type { BoardOwner, BoardQuery, CardPlaceJudge, PlayerField, StyleRegistry } from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { packSourceOf } from '../render/pack/installed-packs.ts';

export type StyledClip = ElementClip | SceneClip;

/** The parts of a play that a place draws of the website. */
export interface WebsiteNeeds {
  /** The player's profile. */
  readonly player: boolean;
  /** The player's best scores. */
  readonly topPlays: boolean;
  readonly beatmap: boolean;
  /** The boards that list scores of the website. */
  readonly boards: readonly Readonly<BoardQuery>[];
  /** Some clip of the place shows the profile and has no player value of its own at all. */
  readonly untyped?: boolean;
}

export const NO_NEEDS: WebsiteNeeds = Object.freeze({
  player: false,
  topPlays: false,
  beatmap: false,
  boards: Object.freeze([]),
});

/** The fields whose own values are put on the website's instead of in place of them. */
const ADDED_TO: ReadonlySet<PlayerField> = new Set(['badges', 'monthly']);
const OF_THE_PLAY: ReadonlySet<PlayerField> = new Set(['name', 'place']);

export const ownerOf = (clip: StyledClip): BoardOwner => ({
  type: clip.kind === 'scene' ? clip.scene : clip.type,
  styleId: clip.styleId,
  options: clip.options,
});

export function drawnClips(timeline: Readonly<Pick<EditTimeline, 'video'>>): StyledClip[] {
  const video = timeline.video.filter((track) => !track.disabled);
  return styledClipsOf({ video }).filter((clip) => !clip.disabled);
}

export function picturesOf(clip: StyledClip): { player: boolean; rows: boolean } {
  const pack = packSourceOf(clip.styleId);
  if (pack === undefined) return { player: false, rows: false };
  const reads = shownPictureReads(pack.manifest, clip.options);
  return {
    player: reads.player && clip.player?.avatar === undefined,
    rows: reads.rows && clip.kind === 'element' && clip.type === 'leaderboard',
  };
}

/** The fields of the website's profile the style of `clip` shows, typed over or not. */
function shownProfileFields(styles: StyleRegistry, clip: StyledClip): PlayerField[] {
  return playerFieldsOf(styles, ownerOf(clip)).filter((field) => !OF_THE_PLAY.has(field));
}

/** The values of the website's profile `clip` draws: those it has none of its own for. */
export function profileFields(styles: StyleRegistry, clip: StyledClip): PlayerField[] {
  const pictures = picturesOf(clip);
  return shownProfileFields(styles, clip).filter((field) => {
    if (field === 'avatar') return pictures.player || pictures.rows;
    return ADDED_TO.has(field) || clip.player?.[field] === undefined;
  });
}

/** Whether `clip` draws the website's beatmap; `page` is empty where the replay's files give none. */
export function drawsBeatmap(styles: StyleRegistry, clip: StyledClip, page: string): boolean {
  if (page === '' && writesToken(styles, ownerOf(clip), 'beatmap_url')) return true;
  return (
    clip.kind === 'scene' &&
    beatmapFieldsOf(styles, ownerOf(clip)).some((field) => clip.beatmap?.[field] === undefined)
  );
}

/** The names a card's style reads of each of the player's best scores; none for another clip. */
export function topPlayNames(styles: StyleRegistry, clip: StyledClip): readonly string[] {
  if (clip.kind !== 'scene' || clip.scene !== 'results') return [];
  return resolveStyle(styles, 'results', clip.styleId).style?.reads?.items['online.topPlays'] ?? [];
}

export function drawsTopPlays(styles: StyleRegistry, clip: StyledClip): boolean {
  return topPlayNames(styles, clip).length > 0 || profileFields(styles, clip).includes('ppGain');
}

/** Whether `clip` ranks the play on a board: a card whose place is typed, and lists no rows, does not. */
export function drawsBoard(styles: StyleRegistry, clip: StyledClip): boolean {
  if (!readsBoard(styles, ownerOf(clip))) return false;
  if (clip.kind !== 'scene' || clip.player?.place === undefined) return true;
  const style = resolveStyle(styles, clip.scene, clip.styleId).style;
  return style?.reads?.items['leaderboard.rows'] !== undefined;
}

/** Of `queries`, those that ask the website, each once. */
export function websiteBoards(queries: readonly Readonly<BoardQuery>[]): Readonly<BoardQuery>[] {
  const found = queries.filter(usesWebsite);
  return [...new Map(found.map((query) => [boardQueryKey(query), query])).values()];
}

export function playerNeeds(styles: StyleRegistry, clips: readonly StyledClip[]): WebsiteNeeds {
  return {
    ...NO_NEEDS,
    player: clips.some((clip) => profileFields(styles, clip).length > 0),
    topPlays: clips.some((clip) => drawsTopPlays(styles, clip)),
    untyped: clips.some(
      (clip) =>
        shownProfileFields(styles, clip).length > 0 && overriddenFields(clip.player).length === 0,
    ),
  };
}

export function beatmapNeeds(styles: StyleRegistry, cards: readonly SceneClip[]): WebsiteNeeds {
  const beatmap = cards.some((card) =>
    beatmapFieldsOf(styles, ownerOf(card)).some((field) => card.beatmap?.[field] === undefined),
  );
  return { ...NO_NEEDS, beatmap };
}

export function boardNeeds(queries: readonly Readonly<BoardQuery>[]): WebsiteNeeds {
  return { ...NO_NEEDS, boards: websiteBoards(queries) };
}

export interface VideoPlay {
  /** The beatmap's page as the texts write it; null while it is not known. */
  readonly page: string | null;
  /** Whether a card draws the play's place; absent while that cannot be told. */
  readonly drawsPlace?: CardPlaceJudge | undefined;
}

/** What the video of `timeline` draws of the website. */
export function videoNeeds(
  styles: StyleRegistry,
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  { page, drawsPlace }: VideoPlay,
): WebsiteNeeds {
  const clips = drawnClips(timeline);
  const ranked = clips.filter(
    (clip) => drawsBoard(styles, clip) && (clip.kind !== 'scene' || drawsPlace?.(clip) !== false),
  );
  const { player, topPlays } = playerNeeds(styles, clips);
  return {
    player,
    topPlays,
    beatmap: clips.some((clip) => drawsBeatmap(styles, clip, page ?? 'not known')),
    boards: websiteBoards(ranked.map((clip) => boardQueryOf(styles, ownerOf(clip)))),
  };
}
