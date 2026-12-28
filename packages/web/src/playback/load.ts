/** Loads what a playback needs that does not depend on the browser's audio or graphics. */

import {
  BeatmapParseError,
  BeatmapTooLargeError,
  DEFAULT_SKIN_ID,
  MAX_SLIDER_POINTS,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import type {
  AppliedMod,
  Beatmap,
  BeatmapSetManifest,
  ProcessedBeatmap,
  RuleSet,
  SkinManifest,
} from '@ord/core';
import { fetchText } from '../fetch.ts';
import { loadStoryboardSource } from '../render/storyboard/storyboard-source.ts';
import type { StoryboardSource } from '../render/storyboard/storyboard-source.ts';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import { call } from '../ipc.ts';
import { formatCount } from '../text-format.ts';
import { playedSkinFolder } from './beatmap-overrides.ts';
import type { PlaybackPrefs } from '../prefs/export-prefs.ts';
import type { LoadedSkin } from '../render/skin-loans.ts';
import { usesBeatmapSkin } from '../render/skin-textures.ts';
import { createSkinResolver, loadSkinManifests } from '../skin/index.ts';
import type { SkinResolver } from '../skin/types.ts';

/** A failure with a message meant for the user. */
export class PlayLoadError extends Error {}

/** The skin chosen could not be loaded (as opposed to the beatmap, the replay or the sounds). */
export class SkinLoadError extends Error {}

/** Loads the manifests of the skin `skinId` and of the default skin; a failure of the first is a `SkinLoadError`. */
async function loadSkins(skinId: string): ReturnType<typeof loadSkinManifests> {
  // Test builds can make a named skin fail, to run what happens when a skin cannot be loaded.
  if (__ORD_TEST_HOOKS__ && window.__ordTestFailSkins?.includes(skinId)) {
    throw new SkinLoadError(`The skin ${skinId} was made to fail by a test.`);
  }
  try {
    return await loadSkinManifests(skinId, DEFAULT_SKIN_ID);
  } catch (error) {
    throw new SkinLoadError(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
  }
}

/** What to play: a difficulty of an imported beatmap set, with a skin. */
export interface PlayTarget {
  readonly setId: string;
  /** `.osu` file name inside the set folder. */
  readonly filename: string;
  readonly skinId: string;
}

/** The Playback settings that change what is loaded. */
export type PlayLoadLook = Pick<PlaybackPrefs, 'ignoreBeatmapSkin'>;

export interface PlayData {
  manifest: BeatmapSetManifest;
  osuText: string;
  /** As the client whose rules judge the play reads the file. */
  parsed: Beatmap;
  beatmap: ProcessedBeatmap;
  skin: SkinResolver;
  /** The id of `skin`: the skin the play was loaded with. */
  skinId: string;
  /** Whether the skin elements of the set's folder were left out of `skin`. */
  ignoresBeatmapSkin: boolean;
  /** Whether the set's folder has skin elements the renderer would draw, whether or not they are ignored. */
  hasBeatmapSkin: boolean;
  /** Null when the set has no audio file of that name: the playback is silent then. */
  audioUrl: string | null;
  backgroundUrl: string | null;
  /** The beatmap's storyboard; null when it has nothing to draw. */
  storyboard: StoryboardSource | null;
}

/** The skin a play is drawn with and whether the beatmap's folder brings skin elements. */
interface PlaySkin {
  readonly skin: SkinResolver;
  /** Whether the set's folder has skin elements the renderer would draw, whether or not they are ignored. */
  readonly hasBeatmapSkin: boolean;
}

/**
 * The skin of `selected` (and the default skin behind it) for a play of the set `manifest`, with
 * the skin elements of the set's folder in front of it unless `look` ignores them.
 */
function resolvePlaySkin(
  selected: SkinManifest,
  fallback: SkinManifest | null,
  manifest: BeatmapSetManifest,
  look: PlayLoadLook,
): PlaySkin {
  const played = playedSkinFolder(manifest, look);
  const skin = createSkinResolver(selected, fallback, played);
  const hasBeatmapSkin = usesBeatmapSkin(
    played === null ? createSkinResolver(selected, fallback, manifest) : skin,
  );
  return { skin, hasBeatmapSkin };
}

/**
 * The samples and settings of the skin `skinId` (and the default skin behind it), for a game sound
 * clip that plays it: no images are loaded and the beatmap's folder is left out (it has no say in
 * which sample a skin has). Throws what loading a skin throws.
 */
export async function loadSoundSkin(skinId: string): Promise<SkinResolver> {
  const [selected, fallback] = await loadSkins(skinId);
  return createSkinResolver(selected, fallback, null);
}

/**
 * Loads the skin `skinId` for a play of the set `manifest` (a skin environment of a video whose
 * playfield clips draw with different skins). Throws what loading a skin throws.
 */
export async function loadPlaySkin(
  skinId: string,
  manifest: BeatmapSetManifest,
  look: PlayLoadLook,
): Promise<LoadedSkin> {
  const [selected, fallback] = await loadSkins(skinId);
  const { skin } = resolvePlaySkin(selected, fallback, manifest, look);
  return { skin, skinId, ignoresBeatmapSkin: look.ignoreBeatmapSkin };
}

/**
 * `parsed` processed for the play's mods. Throws `PlayLoadError` when it is too large.
 *
 * @internal Exported for its tests.
 */
export function playableBeatmap(parsed: Beatmap, mods: readonly AppliedMod[]): ProcessedBeatmap {
  try {
    return processBeatmap(parsed, { mods });
  } catch (error) {
    if (!(error instanceof BeatmapTooLargeError)) throw error;
    const most = formatCount(MAX_SLIDER_POINTS);
    throw new PlayLoadError(
      `This beatmap is too large to be played: its sliders have more than ${most} points.`,
    );
  }
}

/**
 * Throws `PlayLoadError` or an IPC error. `beside`: another play of the same difficulty, whose
 * files, storyboard and (when it is the same) skin are taken instead of loaded again.
 */
export async function loadPlayData(
  target: PlayTarget,
  rules: Pick<RuleSet, 'client' | 'mods'>,
  look: PlayLoadLook,
  beside?: PlayData,
): Promise<PlayData> {
  const manifest =
    beside?.manifest ?? (await call('library.beatmapSetManifest', { id: target.setId }));
  const osuUrl = beatmapSetFileUrlByName(manifest, target.filename);
  const again = target.setId.startsWith('imported:')
    ? 'Import the beatmap again.'
    : 'Download the beatmap again in osu!.';
  if (osuUrl === null) {
    throw new PlayLoadError(`The file of this difficulty is missing from the beatmap. ${again}`);
  }

  const sameSkin =
    beside?.skinId === target.skinId && beside.ignoresBeatmapSkin === look.ignoreBeatmapSkin
      ? beside
      : null;
  const [osuText, skins] = await Promise.all([
    beside?.osuText ??
      fetchText(osuUrl).catch((error: unknown) => {
        console.error(error);
        throw new PlayLoadError(
          'The beatmap file could not be read. Check that its drive is connected, then try again.',
        );
      }),
    sameSkin === null ? loadSkins(target.skinId) : null,
  ]);
  let parsed: Beatmap;
  try {
    parsed = parseBeatmap(osuText, rules.client);
  } catch (error) {
    if (error instanceof BeatmapParseError) {
      throw new PlayLoadError(`This beatmap file is damaged and cannot be read. ${again}`);
    }
    throw error;
  }
  const { skin, hasBeatmapSkin } = sameSkin ?? resolvePlaySkin(...skins!, manifest, look);
  const beatmap = playableBeatmap(parsed, rules.mods);
  if (beatmap.hitObjects.length === 0) throw new PlayLoadError('This difficulty has no objects.');

  const audioUrl = beatmapSetFileUrlByName(manifest, parsed.general.audioFilename);
  const background = parsed.events.background;
  const backgroundUrl =
    background === null ? null : beatmapSetFileUrlByName(manifest, background.filename);

  return {
    manifest,
    osuText,
    parsed,
    beatmap,
    skin,
    skinId: target.skinId,
    ignoresBeatmapSkin: look.ignoreBeatmapSkin,
    hasBeatmapSkin,
    audioUrl,
    backgroundUrl,
    storyboard:
      beside === undefined
        ? await loadStoryboardSource({ osuText, parsed, manifest, fetchText })
        : beside.storyboard,
  };
}
