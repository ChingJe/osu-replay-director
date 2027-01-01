/** What the clips of a project draw of the osu! website, by their styles and the values typed over. */

import {
  WEBSITE_SCORES,
  OWN_ONLY_MARKS,
  beatmapFieldsOf,
  boardQueryKey,
  boardQueryOf,
  hasPlayerValue,
  overriddenFields,
  playerFieldsOf,
  readsBoard,
  readsPassRate,
  resolveStyle,
  shownPictureReads,
  sourcedQuery,
  usesWebsite,
  writesToken,
} from '@ord/core';
import type {
  BoardOwner,
  BoardQuery,
  CardPlaceJudge,
  PlayerField,
  PlayerOverrides,
  StyledType,
  StyleRegistry,
  UnsetScoresFrom,
} from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { packSourceOf } from '../render/pack/installed-packs.ts';

export type StyledClip = ElementClip | SceneClip;

export interface WebsiteNeeds {
  readonly player: boolean;
  readonly topPlays: boolean;
  readonly beatmap: boolean;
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

/** Fields where a clip's own values leave some of the website's drawn, unless the list is marked. */
const ADDED_TO: Readonly<Partial<Record<PlayerField, keyof PlayerOverrides>>> = OWN_ONLY_MARKS;
const OF_THE_PLAY: ReadonlySet<PlayerField> = new Set(['name', 'place']);

type Part = PlayerField | 'topPlays';

/** What each option of a built-in style leaves out of the picture when it is off. */
const SWITCHED: Readonly<Partial<Record<StyledType, Readonly<Record<string, readonly Part[]>>>>> = {
  playerCard: {
    cover: ['cover'],
    badges: ['badges'],
    playCount: ['monthly'],
    facts: ['accuracy', 'playCount', 'playTime', 'level'],
  },
  results: { topPlays: ['topPlays'] },
  // The country code is drawn beside the country rank, so it goes with the ranks.
  playerInfo: { ranks: ['globalRank', 'countryRank', 'country'], country: ['country'] },
};

export const ownerOf = (clip: StyledClip): BoardOwner => ({
  type: clip.kind === 'scene' ? clip.scene : clip.type,
  styleId: clip.styleId,
  options: clip.options,
});

export function drawnClips(timeline: Readonly<Pick<EditTimeline, 'video'>>): StyledClip[] {
  const video = timeline.video.filter((track) => !track.disabled);
  return styledClipsOf({ video }).filter((clip) => !clip.disabled);
}

function switchedOff(styles: StyleRegistry, clip: StyledClip): ReadonlySet<Part> {
  const { type, styleId, options } = ownerOf(clip);
  const { style, warning } = resolveStyle(styles, type, styleId);
  if (style === null || warning !== null) return new Set();
  const stored = options as Readonly<Record<string, unknown>>;
  const switches = SWITCHED[type] ?? {};
  return new Set(
    style.options.flatMap(({ key }) => (stored[key] === false ? (switches[key] ?? []) : [])),
  );
}

/** The profile pictures the style of `clip` draws with its options, chosen ones or not. */
function pictureReadsOf(clip: StyledClip): { player: boolean; rows: boolean } {
  const pack = packSourceOf(clip.styleId);
  if (pack === undefined) return { player: false, rows: false };
  const reads = shownPictureReads(pack.manifest, clip.options);
  const board = clip.kind === 'element' && clip.type === 'leaderboard';
  return { player: reads.player, rows: reads.rows && board };
}

/** The website's profile pictures `clip` draws. */
export function picturesOf(clip: StyledClip): { player: boolean; rows: boolean } {
  const { player, rows } = pictureReadsOf(clip);
  return { player: player && clip.player?.avatar === undefined, rows };
}

/** The fields of the website's profile the picture of `clip` shows, typed over or not. */
function shownProfileFields(styles: StyleRegistry, clip: StyledClip): PlayerField[] {
  const off = switchedOff(styles, clip);
  const pictures = pictureReadsOf(clip);
  return playerFieldsOf(styles, ownerOf(clip)).filter(
    (field) =>
      !OF_THE_PLAY.has(field) &&
      !off.has(field) &&
      (field !== 'avatar' || pictures.player || pictures.rows),
  );
}

/** The fields of the Player section the website is still to fill in for `clip`. */
function untypedFields(styles: StyleRegistry, clip: StyledClip): PlayerField[] {
  return shownProfileFields(styles, clip).filter((field) => !hasPlayerValue(clip.player, field));
}

/** The values of the website's profile `clip` draws, for what an export's video lacks of them. */
export function profileFields(styles: StyleRegistry, clip: StyledClip): PlayerField[] {
  const pictures = picturesOf(clip);
  return shownProfileFields(styles, clip).filter((field) => {
    if (field === 'avatar') return pictures.player || pictures.rows;
    const mark = ADDED_TO[field];
    return mark === undefined ? !hasPlayerValue(clip.player, field) : clip.player?.[mark] !== true;
  });
}

function drawsPassRate(clip: StyledClip): boolean {
  const pack = packSourceOf(clip.styleId);
  return clip.kind === 'scene' && pack !== undefined && readsPassRate(pack.manifest);
}

/** Whether `clip` draws the website's beatmap; `page` is empty where the replay's files give none. */
export function drawsBeatmap(styles: StyleRegistry, clip: StyledClip, page: string): boolean {
  if (page === '' && writesToken(styles, ownerOf(clip), 'beatmap_url')) return true;
  if (drawsPassRate(clip)) return true;
  return clip.kind === 'scene' && lacksBeatmapField(styles, clip);
}

/** Whether the website is still to fill in a beatmap field of `card`. */
function lacksBeatmapField(styles: StyleRegistry, card: SceneClip): boolean {
  return beatmapFieldsOf(styles, ownerOf(card)).some(
    (field) => card.beatmap?.[field] === undefined,
  );
}

/** The names a card's style reads of each of the player's best scores; none for another clip. */
export function topPlayNames(styles: StyleRegistry, clip: StyledClip): readonly string[] {
  if (clip.kind !== 'scene' || clip.scene !== 'results') return [];
  if (switchedOff(styles, clip).has('topPlays')) return [];
  return (
    resolveStyle(styles, 'results', clip.styleId, clip).style?.reads?.items['online.topPlays'] ?? []
  );
}

export function drawsTopPlays(styles: StyleRegistry, clip: StyledClip): boolean {
  return topPlayNames(styles, clip).length > 0 || untypedFields(styles, clip).includes('ppGain');
}

/** Whether `clip` ranks the play on a board: one whose place is typed does so only to list rows. */
export function drawsBoard(styles: StyleRegistry, clip: StyledClip): boolean {
  const owner = ownerOf(clip);
  if (!readsBoard(styles, owner)) return false;
  if (owner.type === 'leaderboard' || clip.player?.place === undefined) return true;
  const { style } = resolveStyle(styles, owner.type, clip.styleId, clip);
  return style?.reads?.items['leaderboard.rows'] !== undefined;
}

function websiteBoards(
  queries: readonly Readonly<BoardQuery>[],
  unset: UnsetScoresFrom,
): Readonly<BoardQuery>[] {
  const found = queries.map((query) => sourcedQuery(query, unset)).filter(usesWebsite);
  return [...new Map(found.map((query) => [boardQueryKey(query), query])).values()];
}

/** What the Player section of `clips` lacks: only what it has a field for. */
export function playerNeeds(styles: StyleRegistry, clips: readonly StyledClip[]): WebsiteNeeds {
  const fields = clips.map((clip) => untypedFields(styles, clip));
  return {
    ...NO_NEEDS,
    player: fields.some((own) => own.length > 0),
    topPlays: fields.some((own) => own.includes('ppGain')),
    untyped: clips.some(
      (clip) =>
        shownProfileFields(styles, clip).length > 0 && overriddenFields(clip.player).length === 0,
    ),
  };
}

export function beatmapNeeds(styles: StyleRegistry, cards: readonly SceneClip[]): WebsiteNeeds {
  return { ...NO_NEEDS, beatmap: cards.some((card) => lacksBeatmapField(styles, card)) };
}

export function boardNeeds(
  queries: readonly Readonly<BoardQuery>[],
  unset: UnsetScoresFrom = WEBSITE_SCORES,
): WebsiteNeeds {
  return { ...NO_NEEDS, boards: websiteBoards(queries, unset) };
}

export interface VideoPlay {
  /** The beatmap's page as the texts write it; null while it is not known. */
  readonly page: string | null;
  /** Whether a card draws the play's place; absent while that cannot be told. */
  readonly drawsPlace?: CardPlaceJudge | undefined;
  /** What a leaderboard nobody chose a source for lists; absent: the website's scores. */
  readonly unsetScoresFrom?: UnsetScoresFrom;
}

export function videoNeeds(
  styles: StyleRegistry,
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  { page, drawsPlace, unsetScoresFrom = WEBSITE_SCORES }: VideoPlay,
): WebsiteNeeds {
  const clips = drawnClips(timeline);
  const ranked = clips.filter(
    (clip) => drawsBoard(styles, clip) && (clip.kind !== 'scene' || drawsPlace?.(clip) !== false),
  );
  // The pictures of a board's rows and a card's best scores have no field: only the video lacks them.
  return {
    player: playerNeeds(styles, clips).player || clips.some((clip) => picturesOf(clip).rows),
    topPlays: clips.some((clip) => drawsTopPlays(styles, clip)),
    beatmap: clips.some((clip) => drawsBeatmap(styles, clip, page ?? 'not known')),
    boards: websiteBoards(
      ranked.map((clip) => boardQueryOf(styles, ownerOf(clip))),
      unsetScoresFrom,
    ),
  };
}
