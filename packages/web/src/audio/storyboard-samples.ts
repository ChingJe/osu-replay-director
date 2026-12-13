/**
 * Which file a storyboard's sample plays, as osu!lazer finds it. Pure lookups against the beatmap
 * set's manifest and the skin; nothing is fetched here.
 *
 * In osu!lazer a storyboard sample (`StoryboardSampleInfo`) is looked up by its path as written and
 * by its path without the extension; `LegacySkin.GetSample` also tries the last segment of each
 * (`getFallbackSampleNames`: `name.Split('/').Last()`). Each name is tried as it is and then with
 * each extension of the sample store, in the order wav, mp3, ogg (`Skin`: the store adds wav and
 * mp3, then ogg). The places are tried in turn, each with every name: the beatmap's folder (whose
 * samples a storyboard always plays, `BeatmapSkinProvidingContainer.AllowSampleLookup`, whatever
 * "beatmap hitsounds" says), the skin, then the built-in skin.
 */

import { lookupFile } from '@ord/core';
import type { BeatmapSetManifest, FileIndex } from '@ord/core';
import { beatmapSetFileUrl } from '../library/files.ts';
import type { SkinResolver } from '../skin/types.ts';

/** The extensions tried after a name, in order. */
const STORYBOARD_SAMPLE_EXTENSIONS: readonly string[] = ['.wav', '.mp3', '.ogg'];

/** `path` without its file's extension (the last dot of its last segment, not a leading one). */
function withoutExtension(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash + 1 ? path.slice(0, dot) : path;
}

/** The names a storyboard's sample `path` is looked up by, in order, each once. */
export function storyboardSampleNames(path: string): string[] {
  const clean = path.replaceAll('\\', '/');
  const names: string[] = [];
  for (const name of [clean, withoutExtension(clean)]) {
    names.push(name, name.slice(name.lastIndexOf('/') + 1));
  }
  return [...new Set(names.filter((name) => name !== ''))];
}

/** The actual path in `files` of the storyboard's sample `path`, or null when it has none. */
export function findStoryboardSample(files: FileIndex, path: string): string | null {
  for (const name of storyboardSampleNames(path)) {
    for (const extension of ['', ...STORYBOARD_SAMPLE_EXTENSIONS]) {
      const found = lookupFile(files, `${name}${extension}`);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * The URL of the file the storyboard's sample `path` plays: the beatmap folder's (`beatmap`), else
 * the skin's or the built-in skin's (`skin.storyboardSample`); null when none has it.
 */
export function storyboardSampleUrl(
  path: string,
  beatmap: BeatmapSetManifest | null,
  skin: SkinResolver,
): string | null {
  if (beatmap !== null) {
    const found = findStoryboardSample(beatmap.files, path);
    if (found !== null) return beatmapSetFileUrl(beatmap.id, found);
  }
  return skin.storyboardSample(path);
}
