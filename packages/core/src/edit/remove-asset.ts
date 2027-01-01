/**
 * Taking a library file out of a project: every place the time line uses the file (`assetUses`),
 * and the time line and the look of new cards without them (`removeAssetUses`). An element clip
 * whose style names the file is deleted, together with the sound clips linked to it that play the
 * file and the links they are in; a sound clip that plays the file itself is deleted with its
 * links. A track the removal empties goes too. A card clip whose style has an option that names
 * the file stays: the option is left empty, as a card without a picture is. So does the look new
 * cards take (`scenes`), though it is not in the video and so not among the uses.
 */

import { copyData } from '../field-checks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { choiceWithoutAsset, jobAssetHashes } from '../style-packs/style-assets.ts';
import { badgePictures } from '../styles/player-lists.ts';
import { PICTURE_FIELDS } from '../styles/player-overrides.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import { removeRowPictures } from '../scores/score-rows.ts';
import { TOP_PLAY_PICTURE_FIELDS, noTopPlays, topPlaysPictures } from '../scenes/top-plays.ts';
import type { TopPlays } from '../scenes/top-plays.ts';
import { ROW_PICTURE_FIELDS, boardRowsPictures, noRows } from '../widgets/board-rows.ts';
import type { BoardRows } from '../widgets/board-rows.ts';
import type { SceneChoiceOptions } from '../style-packs/style-assets.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline } from './edit-timeline.ts';
import type { ElementClipType } from './edit-timeline.ts';
import { trackLabel } from './ops/draft.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';

/** A clip of the time line that shows or plays the file. */
export interface AssetClipUse {
  readonly id: string;
  readonly kind: 'video' | 'audio';
  /** The track's label (`V3`, `A2`). */
  readonly track: string;
  /** The track's own name; empty when it has none. */
  readonly trackName: string;
  /** Video ms. */
  readonly start: number;
  readonly end: number;
  /** The name the time line shows for it. */
  readonly name: string;
}

/** A card clip with an option that names the file. */
export interface AssetCardUse {
  readonly id: string;
  readonly kind: SceneKind;
}

/** The look of new cards of a project: each kind's style and option values. */
export type AssetScenes = Readonly<Partial<Record<SceneKind, readonly SceneChoiceOptions[]>>>;

/** An element or card clip that shows the file as a picture of its player (it stays; the picture goes). */
export interface AssetPictureUse {
  readonly id: string;
  /** The card's scene, or null for an element. */
  readonly scene: SceneKind | null;
  /** The element's type, or null for a card. */
  readonly type: ElementClipType | null;
  /** The picture fields it has the file in. */
  readonly fields: readonly ('avatar' | 'cover')[];
  /**
   * How many rows of the clip show the file: the rows of a leaderboard as their picture, the best
   * scores of a results card as their cover.
   */
  readonly rows: number;
  /** How many badges the clip added are the file. */
  readonly badges: number;
}

/** Where a time line uses a file. */
export interface AssetUses {
  /** The card clips whose options name the file, in the order of their tracks. */
  readonly cards: readonly AssetCardUse[];
  /** The clips that would go with them, in the order of their tracks. */
  readonly clips: readonly AssetClipUse[];
  /** The clips that show the file as a picture of their player: the picture is taken off, the clip stays. */
  readonly pictures: readonly AssetPictureUse[];
}

/** The player values of a clip: its play's, and on a card of two plays the second's. */
interface Players {
  player?: PlayerOverrides;
  secondPlayer?: PlayerOverrides;
}

const playersOf = ({ player, secondPlayer }: Readonly<Players>): PlayerOverrides[] =>
  [player, secondPlayer].filter((own) => own !== undefined);

/** The element and card clips that show the file `sha256` as a picture of a player. */
function playerPictureUses(timeline: Readonly<EditTimeline>, sha256: string): AssetPictureUse[] {
  const found: AssetPictureUse[] = [];
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' && clip.kind !== 'scene') continue;
      const players = playersOf(clip);
      const fields = (PICTURE_FIELDS as readonly ('avatar' | 'cover')[]).filter((field) =>
        players.some((player) => player[field]?.asset?.sha256 === sha256),
      );
      const rows = (
        clip.kind === 'element' ? boardRowsPictures(clip.rows) : topPlaysPictures(clip.topPlays)
      ).filter((asset) => asset.sha256 === sha256).length;
      const badges = players
        .flatMap((player) => badgePictures(player.badges))
        .filter((asset) => asset.sha256 === sha256).length;
      if (fields.length > 0 || rows > 0 || badges > 0) {
        found.push({
          id: clip.id,
          scene: clip.kind === 'scene' ? clip.scene : null,
          type: clip.kind === 'element' ? clip.type : null,
          fields,
          rows,
          badges,
        });
      }
    }
  }
  return found;
}

/** Where `timeline` uses the file `sha256`. */
export function assetUses(
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
): AssetUses {
  const clips: AssetClipUse[] = [];
  const cards: AssetCardUse[] = [];
  const add = (
    track: EditTimeline['video'][number] | EditTimeline['audio'][number],
    clip:
      | EditTimeline['video'][number]['clips'][number]
      | EditTimeline['audio'][number]['clips'][number],
    name: string,
  ): void => {
    clips.push({
      id: clip.id,
      kind: track.kind,
      track: trackLabel(timeline, track),
      trackName: track.name,
      start: clip.start,
      end: clipEnd(clip, timeline.clockRate),
      name: clip.name !== null && clip.name !== '' ? clip.name : name,
    });
  };
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' && clip.kind !== 'scene') continue;
      // What the clip's style names: the pictures of its player values are not its file.
      if (
        !jobAssetHashes(
          { clips: [{ styleId: clip.styleId, options: clip.options }] },
          registry,
        ).has(sha256)
      )
        continue;
      if (clip.kind === 'scene') cards.push({ id: clip.id, kind: clip.scene });
      else add(track, clip, ELEMENT_TYPE_INFO[clip.type].name);
    }
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.asset.sha256 === sha256) {
        add(track, clip, clip.source.asset.name);
      }
    }
  }
  return { cards, clips, pictures: playerPictureUses(timeline, sha256) };
}

/**
 * `clip` without the player pictures, the pictures of rows and the covers of best scores that are
 * the file `sha256` (the data's picture shows again).
 */
function withoutPlayerPicture(
  clip: Players & { rows?: BoardRows; topPlays?: TopPlays },
  sha256: string,
): void {
  for (const key of ['player', 'secondPlayer'] as const) {
    const player = clip[key];
    if (player === undefined) continue;
    for (const field of PICTURE_FIELDS as readonly ('avatar' | 'cover')[]) {
      if (player[field]?.asset?.sha256 === sha256) delete player[field];
    }
    // A badge of the user's own whose picture is gone has nothing left to show.
    const badges = player.badges;
    if (badges !== undefined) {
      const kept = badges.added.filter((badge) => badge.picture.sha256 !== sha256);
      // Badges only counted go with the last one listed, but not at the removal of another file.
      if (kept.length < badges.added.length) {
        badges.added = kept;
        if (badges.removed.length === 0 && kept.length === 0) delete player.badges;
      }
    }
    if (Object.keys(player).length === 0) delete clip[key];
  }
  if (clip.rows !== undefined) {
    removeRowPictures(clip.rows, ROW_PICTURE_FIELDS, sha256);
    if (noRows(clip.rows)) delete clip.rows;
  }
  if (clip.topPlays !== undefined) {
    removeRowPictures(clip.topPlays, TOP_PLAY_PICTURE_FIELDS, sha256);
    if (noTopPlays(clip.topPlays)) delete clip.topPlays;
  }
}

/** What taking a file out of a project came to. */
export type AssetRemoval =
  | {
      readonly ok: true;
      /** False when nothing used the file: the time line and scenes are the ones given. */
      readonly changed: boolean;
      readonly timeline: EditTimeline;
      /** The scenes with the file left out of the options (the ones given when none names it). */
      readonly scenes: AssetScenes;
      readonly uses: AssetUses;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * `timeline` and `scenes` without any use of the file `sha256` (see the module's notes), and what
 * was removed. Refused, changing nothing, when a clip to delete is on a locked track. The inputs
 * are not changed.
 */
export function removeAssetUses(
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
  scenes: AssetScenes = {},
): AssetRemoval {
  const uses = assetUses(timeline, sha256, registry);
  const pictured = new Set(uses.pictures.map((use) => use.id));
  let scenesNaming = false;
  const cleared = Object.fromEntries(
    Object.entries(scenes).map(([kind, looks]) => {
      const without = looks.map((choice) => choiceWithoutAsset(choice, sha256, registry));
      const named = without.some((choice, n) => choice !== looks[n]);
      if (named) scenesNaming = true;
      // The list given when none of its looks names the file.
      return [kind, named ? without : looks];
    }),
  );
  if (uses.clips.length === 0 && uses.cards.length === 0 && !scenesNaming && pictured.size === 0) {
    return { ok: true, changed: false, timeline: timeline as EditTimeline, scenes, uses };
  }
  const tracks = [...timeline.video, ...timeline.audio];
  // A card whose option is emptied is changed in place, which a locked track does not allow either.
  const changing = [...uses.clips, ...uses.cards, ...[...pictured].map((id) => ({ id }))];
  for (const use of changing) {
    const track = tracks.find((t) => t.clips.some((clip) => clip.id === use.id))!;
    if (track.locked) return { ok: false, reason: `${trackLabel(timeline, track)} is locked` };
  }
  const doomed = new Set(uses.clips.map((use) => use.id));
  const cards = new Set(uses.cards.map((use) => use.id));
  // The time line itself when nothing in it changes.
  const next =
    doomed.size === 0 && cards.size === 0 && pictured.size === 0
      ? (timeline as EditTimeline)
      : (copyData(timeline) as EditTimeline);
  if (next !== timeline) {
    for (const track of next.video) {
      for (const clip of track.clips) {
        if (clip.kind === 'scene' && cards.has(clip.id)) {
          clip.options = choiceWithoutAsset(clip, sha256, registry).options;
        }
        if ((clip.kind === 'scene' || clip.kind === 'element') && pictured.has(clip.id)) {
          withoutPlayerPicture(clip, sha256);
        }
      }
    }
  }
  if (doomed.size > 0) removeClipsAndEmptyTracks(next, doomed);
  return { ok: true, changed: true, timeline: next, scenes: cleared, uses };
}
