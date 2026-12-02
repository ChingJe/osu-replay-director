/**
 * What it takes to draw one clip of the time line at one moment, gathered in one place
 * (`clipDrawInput`): the clip's look as it is resolved, the frame plan's layer for it, the theme,
 * the skin and gameplay look of a playfield, what decides the place the play takes on a
 * leaderboard (the order, the size and the mods filter the time line's leaderboard asks for), and
 * the levels of the game sound of its track. The picture and the sound a clip gives are a function of
 * this value and of the play's data, so two clips that are independent have draw inputs that do not
 * move when the other is edited.
 *
 * Today the renderers still read these inputs where they always did (the project, the settings,
 * the time line); this function is what the independence checks compare, and the one place to
 * add a new input to before a renderer reads it.
 */

import { resolveStoredOptions, resolveStyle } from '@ord/core';
import type {
  ComponentTheme,
  GameplayLook,
  StyledType,
  StyleRegistry,
  ThumbnailDesign,
} from '@ord/core';
import { clipLayers, framePlanAt, ownerOf } from '@ord/core/edit';
import type {
  AnyClip,
  AudioTrack,
  ClipLayer,
  EditTimeline,
  GameStems,
  PlayFacts,
  PropertyOwner,
} from '@ord/core/edit';
import { readLeaderboardQuery } from '../playback/widget-sources.ts';
import type { LeaderboardQuery } from '../playback/online-play.ts';
import { projectTheme } from '../playback/video-look.ts';
import type { AutoSettings, Prefs } from '../prefs/prefs.ts';
import type { StudioProject } from './project.ts';

/** What a clip's draw input is read from besides the time line. */
export interface DrawSources {
  /** The styles the clips are drawn in. */
  readonly styles: StyleRegistry;
  readonly facts: PlayFacts;
  /** The project's frame length, ms. */
  readonly frameMs: number;
  readonly project: Pick<StudioProject, 'theme' | 'skinId' | 'gameplay'>;
  /** The settings that still reach a drawing: the export accent of the classic theme, Auto's play. */
  readonly prefs: Pick<Prefs, 'export'> & { readonly auto: AutoSettings };
  /** Whether the play is Auto's, which plays with the settings' mods and cursor. */
  readonly auto: boolean;
}

/** The gameplay look without `skipIntro`, which decides where the replay starts (the play's source), not how it is drawn. */
type DrawnGameplay = Omit<GameplayLook, 'skipIntro'>;

/** Everything a clip is drawn or heard from. A plain value: two inputs are the same when their JSON is. */
export interface ClipDrawInput {
  readonly owner: PropertyOwner;
  /** The layer the frame plan draws for the clip at the moment; null when it draws none then (an audio clip, a clip that is off or not there). */
  readonly layer: ClipLayer | null;
  /** The style and options a card or an element is drawn with, resolved; null for the other clips. */
  readonly look: { styleId: string; options: Record<string, unknown> } | null;
  /** The component theme the styles of cards and elements follow; null for a clip with no style. */
  readonly theme: ComponentTheme | null;
  /** A playfield's skin, gameplay look and, for an Auto play, the settings Auto plays with. */
  readonly playfield: {
    skinId: string;
    gameplay: DrawnGameplay;
    auto: { mods: AutoSettings['mods']; cursor: AutoSettings['cursor'] } | null;
  } | null;
  /** What the time line's leaderboard asks for, for a clip that shows the play's place on it. */
  readonly board: LeaderboardQuery | null;
  /** A sound clip as it is stored, with the levels of its track's game sound and whether the skin's hit sounds replace the beatmap's. */
  readonly sound: {
    clip: unknown;
    stems: GameStems | null;
    ignoreBeatmapHitsounds: boolean;
  } | null;
}

/** Whether anything in `options` reads the place on the leaderboard (`{rank}`). */
function readsRank(options: Readonly<Record<string, unknown>>): boolean {
  return Object.values(options).some(
    (value) => typeof value === 'string' && value.includes('{rank}'),
  );
}

/** The audio track holding clip `id`, or null. */
function audioTrackOf(timeline: Readonly<EditTimeline>, id: string): AudioTrack | null {
  return timeline.audio.find((track) => track.clips.some((clip) => clip.id === id)) ?? null;
}

/** The theme every clip and the thumbnail are drawn with now. */
function themeOf(sources: DrawSources): ComponentTheme {
  return projectTheme(sources.project, sources.prefs);
}

/** The gameplay look as the drawing reads it. */
function drawnGameplay(gameplay: Readonly<GameplayLook>): DrawnGameplay {
  const { skipIntro: _skipIntro, ...drawn } = gameplay;
  return drawn;
}

/** The layer of clip `id` in the frame at `frameTime` (the side of a dissolve counts), or null. */
function layerOf(
  timeline: Readonly<EditTimeline>,
  sources: DrawSources,
  id: string,
  frameTime: number,
): ClipLayer | null {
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
  return clipLayers(plan.layers).find((layer) => layer.clipId === id) ?? null;
}

/** The style and resolved options a styled clip is drawn with; null when the type has no style. */
function lookOf(
  styles: StyleRegistry,
  type: StyledType,
  clip: Readonly<{ styleId: string; options: Readonly<Record<string, unknown>> }>,
): { look: NonNullable<ClipDrawInput['look']>; needsOnline: boolean } | null {
  const { style, warning } = resolveStyle(styles, type, clip.styleId);
  if (style === null) return null;
  const options = resolveStoredOptions(style, warning === null ? clip.options : {}).values;
  return {
    look: { styleId: style.id, options },
    needsOnline: type === 'leaderboard' || style.needs.includes('online') || readsRank(options),
  };
}

/** The input to draw `clip`, a clip of `timeline`, at video time `frameTime`. */
export function clipDrawInput(
  clip: Readonly<AnyClip>,
  timeline: Readonly<EditTimeline>,
  sources: DrawSources,
  frameTime: number,
): ClipDrawInput {
  let styled: ReturnType<typeof lookOf> = null;
  if (clip.kind === 'element') styled = lookOf(sources.styles, clip.type, clip);
  else if (clip.kind === 'scene') styled = lookOf(sources.styles, clip.scene, clip);
  // A card shows the play's place on the leaderboard.
  const readsBoard = clip.kind === 'scene' || styled?.needsOnline === true;
  const isSound = clip.kind === 'gameplayAudio' || clip.kind === 'song' || clip.kind === 'media';
  const track = isSound ? audioTrackOf(timeline, clip.id) : null;
  return {
    owner: ownerOf(clip),
    layer: isSound ? null : layerOf(timeline, sources, clip.id, frameTime),
    look: styled?.look ?? null,
    theme: clip.kind === 'element' || clip.kind === 'scene' ? themeOf(sources) : null,
    playfield:
      clip.kind === 'playfield'
        ? {
            skinId: sources.project.skinId,
            gameplay: drawnGameplay(sources.project.gameplay),
            auto: sources.auto
              ? { mods: sources.prefs.auto.mods, cursor: sources.prefs.auto.cursor }
              : null,
          }
        : null,
    board: readsBoard ? readLeaderboardQuery(timeline, sources.styles).query : null,
    sound: isSound
      ? {
          clip,
          stems: clip.kind === 'gameplayAudio' && track !== null ? track.stems : null,
          ignoreBeatmapHitsounds:
            clip.kind === 'gameplayAudio' && sources.project.gameplay.ignoreBeatmapHitsounds,
        }
      : null,
  };
}

/**
 * The input to draw the thumbnail: its design, the theme (its accent is the theme's) and what the
 * time line's leaderboard asks for, which its `{rank}` and its first-place badge read.
 */
export function thumbnailDrawInput(
  design: Readonly<ThumbnailDesign>,
  timeline: Readonly<EditTimeline>,
  sources: DrawSources,
): { design: ThumbnailDesign; theme: ComponentTheme; board: LeaderboardQuery } {
  return {
    design: design as ThumbnailDesign,
    theme: themeOf(sources),
    board: readLeaderboardQuery(timeline, sources.styles).query,
  };
}
