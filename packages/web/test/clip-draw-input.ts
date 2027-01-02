/**
 * A model of what it takes to draw one clip at one moment (`clipDrawInputs`): the clip's look as it
 * is resolved, the frame plan's layer for it, the theme, the skin and gameplay look of a
 * playfield, what decides the place the play takes on a leaderboard, and the clip's own sound with
 * its levels. It is written for `clip-independence.test.ts`, which edits one of two clips and
 * compares these values for the other.
 *
 * What that test proves is therefore the values stored on the clips plus this model. No renderer
 * calls this module; the renderers read the project, the settings and the time line directly.
 * `e2e/clip-independence.e2e.ts` proves that the pictures the renderers draw do not move.
 */

import { boardQueryOf, readsBoard, resolveStoredOptions, resolveStyle } from '@ord/core';
import type {
  BeatmapOverrides,
  BoardOwner,
  BoardQuery,
  ComponentTheme,
  FrameShape,
  PlayerOverrides,
  StyledType,
  StyleRegistry,
  ThumbnailDesign,
  TopPlays,
} from '@ord/core';
import { clipHasSkin, clipLayers, framePlanAt, ownerOf, styledOwnerOf } from '@ord/core/edit';
import type {
  AnyClip,
  ClipLayer,
  EditContext,
  EditTimeline,
  PlayfieldLook,
  PropertyOwner,
} from '@ord/core/edit';

/** What a clip's draw input is read from besides the time line. */
export interface DrawSources {
  /** The styles the clips are drawn in. */
  readonly styles: StyleRegistry;
  readonly facts: EditContext['facts'];
  /** The project's frame length, ms. */
  readonly frameMs: number;
}

/** Everything a clip is drawn or heard from. A plain value: two inputs are the same when their JSON is. */
export interface ClipDrawInput {
  readonly owner: PropertyOwner;
  /** The layer the frame plan draws for the clip at the moment; null when it draws none then (an audio clip, a clip that is off or not there). */
  readonly layer: ClipLayer | null;
  /** The style and options a card or an element is drawn with, resolved; null for the other clips. */
  readonly look: { styleId: string; options: Record<string, unknown> } | null;
  /** The component theme the clip is drawn with (an element, a card or a failure effect); null for any other clip. */
  readonly theme: ComponentTheme | null;
  /** A playfield's or a failure effect's own skin and gameplay look. */
  readonly playfield: { look: PlayfieldLook | null } | null;
  /** The skin a skin element is drawn with and the skin a game sound clip plays (the clip's own); null for any other clip. */
  readonly skin: { skinId: string | null; ignoreBeatmapSkin: boolean | null } | null;
  /** The player values the clip shows in place of the data's (a card or an element); null when it has none. */
  readonly player: PlayerOverrides | null;
  /** The website's beatmap values a card shows in place of the data's; null when it has none. */
  readonly beatmap: BeatmapOverrides | null;
  /** The best scores a results card lists in place of the website's; null when it has none. */
  readonly topPlays: TopPlays | null;
  /** The skin whose mod icons the clip draws (an element or a card); null for text badges. */
  readonly modIconsSkinId: string | null;
  /** The mods of the play a card leaves out of what its style reads; null when it hides none (a card only). */
  readonly hiddenMods: readonly string[] | null;
  /** What the clip's own Data asks for, for a clip that shows the play's place on a leaderboard. */
  readonly board: BoardQuery | null;
  /** A sound clip as it is stored (a game sound clip with its own levels), and whether the skin's hit sounds replace the beatmap's. */
  readonly sound: {
    clip: unknown;
    ignoreBeatmapHitsounds: boolean;
  } | null;
}

/**
 * The layers of the frame at `frameTime` (the sides of a dissolve count): what the frame plan
 * draws then, for every clip at once.
 */
export function layersAt(
  timeline: Readonly<EditTimeline>,
  sources: DrawSources,
  frameTime: number,
): readonly ClipLayer[] {
  const plan = framePlanAt(
    {
      timeline: timeline as EditTimeline,
      facts: sources.facts,
      frameMs: sources.frameMs,
      offline: new Map(),
      styles: sources.styles,
      resolvedRects: new Map(),
    },
    frameTime,
    frameTime,
  );
  return clipLayers(plan.layers);
}

/** The style and resolved options a styled clip is drawn with; null when the type has no style. */
function lookOf(
  styles: StyleRegistry,
  type: StyledType,
  clip: Readonly<{ styleId: string; options: Readonly<Record<string, unknown>> }>,
  shape: FrameShape,
): NonNullable<ClipDrawInput['look']> | null {
  const { style, warning } = resolveStyle(styles, type, clip.styleId, {
    options: clip.options,
    shape,
  });
  if (style === null) return null;
  const options = resolveStoredOptions(style, warning === null ? clip.options : {}).values;
  return { styleId: style.id, options };
}

/**
 * The inputs to draw `clip` in each of `frames`, the layers of a frame each ({@link layersAt}).
 * Only the layer differs from one frame to the next.
 */
export function clipDrawInputs(
  clip: Readonly<AnyClip>,
  shape: FrameShape,
  frames: readonly (readonly ClipLayer[])[],
  sources: DrawSources,
): ClipDrawInput[] {
  let look: ReturnType<typeof lookOf> = null;
  let owner: BoardOwner | null = null;
  if (clip.kind === 'element') {
    look = lookOf(sources.styles, clip.type, clip, shape);
    owner = { ...styledOwnerOf(clip, shape), rows: clip.rows };
  } else if (clip.kind === 'scene') {
    look = lookOf(sources.styles, clip.scene, clip, shape);
    owner = styledOwnerOf(clip, shape);
  }
  const isSound =
    clip.kind === 'gameplayAudio' ||
    clip.kind === 'song' ||
    clip.kind === 'media' ||
    clip.kind === 'storyboardAudio';
  const rest: Omit<ClipDrawInput, 'owner' | 'layer'> = {
    look,
    theme: clip.kind === 'element' || clip.kind === 'scene' ? clip.theme : null,
    playfield:
      clip.kind === 'playfield' || clip.kind === 'fail' ? { look: clip.look ?? null } : null,
    skin:
      clip.kind === 'gameplayAudio' || clip.kind === 'storyboardAudio'
        ? { skinId: clip.skinId ?? null, ignoreBeatmapSkin: null }
        : clip.kind === 'element' && clipHasSkin(clip, shape, sources.styles)
          ? { skinId: clip.skinId ?? null, ignoreBeatmapSkin: clip.ignoreBeatmapSkin ?? null }
          : null,
    player: clip.kind === 'element' || clip.kind === 'scene' ? (clip.player ?? null) : null,
    beatmap: clip.kind === 'scene' ? (clip.beatmap ?? null) : null,
    topPlays: clip.kind === 'scene' ? (clip.topPlays ?? null) : null,
    modIconsSkinId: clip.kind === 'element' || clip.kind === 'scene' ? (clip.skinId ?? null) : null,
    hiddenMods: clip.kind === 'scene' ? (clip.hiddenMods ?? null) : null,
    board:
      owner !== null && readsBoard(sources.styles, owner)
        ? boardQueryOf(sources.styles, owner)
        : null,
    sound: isSound
      ? {
          clip,
          ignoreBeatmapHitsounds: clip.kind === 'gameplayAudio' && clip.ignoreBeatmapHitsounds,
        }
      : null,
  };
  return frames.map((layers) => ({
    owner: ownerOf(clip),
    layer: isSound ? null : (layers.find((layer) => layer.clipId === clip.id) ?? null),
    ...rest,
  }));
}

/**
 * The input to draw the thumbnail: its design (which holds its own theme) and what its own Data
 * asks for, which its `{rank}` and its first-place badge read.
 */
export function thumbnailDrawInput(
  design: Readonly<ThumbnailDesign>,
  sources: DrawSources,
): { design: ThumbnailDesign; board: BoardQuery } {
  return {
    design: design as ThumbnailDesign,
    board: boardQueryOf(sources.styles, {
      shape: 'horizontal',
      type: 'thumbnail',
      styleId: design.styleId,
      options: design.options,
    }),
  };
}
