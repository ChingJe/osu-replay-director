/** Loads what a playback needs that does not depend on the browser's audio or graphics. */

import { BeatmapParseError, builtinSkinId, parseBeatmap, processBeatmap } from '@ord/core';
import type { Beatmap, BeatmapSetManifest, ProcessedBeatmap } from '@ord/core';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import { call } from '../library/ipc.ts';
import { loadSkin } from '../skin/index.ts';
import type { SkinResolver } from '../skin/types.ts';

/** The built-in skin that fills in what any other skin lacks. */
const FALLBACK_SKIN_ID = builtinSkinId('clean');

/** A failure with a message meant for the user. */
export class PlayLoadError extends Error {}

/** What to play: a difficulty of an imported beatmap set, with a skin. */
export interface PlayTarget {
  readonly setId: string;
  /** `.osu` file name inside the set folder. */
  readonly filename: string;
  readonly skinId: string;
}

export interface PlayData {
  manifest: BeatmapSetManifest;
  parsed: Beatmap;
  beatmap: ProcessedBeatmap;
  skin: SkinResolver;
  /** Null when the set has no audio file of that name: the playback is silent then. */
  audioUrl: string | null;
  backgroundUrl: string | null;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new PlayLoadError('The beatmap file could not be read.');
  return response.text();
}

/** Fetches and processes the difficulty and resolves the skin. Throws `PlayLoadError` or an IPC error. */
export async function loadPlayData(target: PlayTarget): Promise<PlayData> {
  const manifest = await call('library.beatmapSetManifest', { id: target.setId });
  const osuUrl = beatmapSetFileUrlByName(manifest, target.filename);
  if (osuUrl === null) throw new PlayLoadError('The beatmap file of this difficulty is missing.');

  const [osuText, skin] = await Promise.all([
    fetchText(osuUrl),
    loadSkin(target.skinId, FALLBACK_SKIN_ID),
  ]);
  let parsed: Beatmap;
  try {
    parsed = parseBeatmap(osuText);
  } catch (error) {
    if (error instanceof BeatmapParseError) {
      throw new PlayLoadError('The beatmap file is malformed and cannot be read.');
    }
    throw error;
  }
  const beatmap = processBeatmap(parsed);
  if (beatmap.hitObjects.length === 0) throw new PlayLoadError('This difficulty has no objects.');

  const audioUrl = beatmapSetFileUrlByName(manifest, parsed.general.audioFilename);
  const background = parsed.events.background;
  const backgroundUrl =
    background === null ? null : beatmapSetFileUrlByName(manifest, background.filename);

  return { manifest, parsed, beatmap, skin, audioUrl, backgroundUrl };
}
