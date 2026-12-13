// Which file a storyboard's sample plays, as osu!lazer finds it (MIT):
//  - `StoryboardSampleInfo.LookupNames` is the path as written, then the path without its
//    extension (`Path.ChangeExtension(path, null)`);
//  - `LegacySkin.GetSample` tries each of those and then its last segment
//    (`getFallbackSampleNames`: `name.Split('/').Last()`), the beatmap's skin as well as the user's;
//  - each name goes to osu!framework's `ResourceStore`, which tries the name as it is and then with
//    each extension of the store: wav and mp3 (`AudioManager.GetSampleStore`), then ogg (`Skin`);
//  - the beatmap's folder comes first (`BeatmapSkinProvidingContainer`, whose
//    `AllowSampleLookup` lets a `StoryboardSampleInfo` through whatever "beatmap hitsounds" says),
//    then the skin, then the built-in skin (`SkinManager.AllSources`).
import { describe, expect, it } from 'vitest';
import { defaultSkinIni, fileIndexKey } from '@ord/core';
import type { BeatmapSetManifest, FileIndex, SkinManifest } from '@ord/core';
import { storyboardSampleNames, storyboardSampleUrl } from '../src/audio/storyboard-samples.ts';
import { beatmapSetFileUrl, skinFileUrl } from '../src/library/files.ts';
import { createSkinResolver } from '../src/skin/index.ts';

function filesOf(paths: string[]): FileIndex {
  const files: FileIndex = {};
  for (const path of paths) files[fileIndexKey(path)] = path;
  return files;
}
const folder = (paths: string[]): BeatmapSetManifest => ({
  id: 'imported:set',
  files: filesOf(paths),
});
const skin = (id: string, paths: string[]): SkinManifest => ({
  id,
  files: filesOf(paths),
  ini: defaultSkinIni(),
});
const BUILT_IN = skin('builtin:clean', ['soft-hitclap.wav', 'drum-hitnormal.ogg']);

function urlOf(path: string, beatmap: string[], own: string[]): string | null {
  const resolver = createSkinResolver(skin('imported:own', own), BUILT_IN);
  return storyboardSampleUrl(path, folder(beatmap), resolver);
}

describe('the names a storyboard sample is looked up by', () => {
  it('is the path, its last segment, then both without the extension', () => {
    expect(storyboardSampleNames('SB\\sounds\\boom.wav')).toEqual([
      'SB/sounds/boom.wav',
      'boom.wav',
      'SB/sounds/boom',
      'boom',
    ]);
    expect(storyboardSampleNames('boom')).toEqual(['boom']);
    expect(storyboardSampleNames('sb.v2/boom')).toEqual(['sb.v2/boom', 'boom']);
  });
});

describe('the file a storyboard sample plays', () => {
  it("is the beatmap folder's, in any case and with either separator", () => {
    expect(urlOf('SB\\Boom.WAV', ['sb/boom.wav'], [])).toBe(
      beatmapSetFileUrl('imported:set', 'sb/boom.wav'),
    );
  });

  it('takes the exact name before another extension, then wav, mp3 and ogg in that order', () => {
    expect(urlOf('boom.mp3', ['boom.wav', 'boom.mp3'], [])).toBe(
      beatmapSetFileUrl('imported:set', 'boom.mp3'),
    );
    expect(urlOf('boom.flac', ['boom.ogg', 'boom.mp3'], [])).toBe(
      beatmapSetFileUrl('imported:set', 'boom.mp3'),
    );
    expect(urlOf('boom', ['boom.ogg'], [])).toBe(beatmapSetFileUrl('imported:set', 'boom.ogg'));
  });

  it('tries the last segment of the path in the folder too', () => {
    expect(urlOf('sb/boom.wav', ['boom.wav'], [])).toBe(
      beatmapSetFileUrl('imported:set', 'boom.wav'),
    );
  });

  it('falls back to the skin, then the built-in skin, each with every name', () => {
    expect(urlOf('sb/soft-hitclap.wav', [], ['soft-hitclap.ogg'])).toBe(
      skinFileUrl('imported:own', 'soft-hitclap.ogg'),
    );
    // The skin has it by no name: the built-in skin's.
    expect(urlOf('sb/soft-hitclap.wav', [], ['other.wav'])).toBe(
      skinFileUrl('builtin:clean', 'soft-hitclap.wav'),
    );
    // The folder before the skin.
    expect(urlOf('soft-hitclap.wav', ['soft-hitclap.wav'], ['soft-hitclap.wav'])).toBe(
      beatmapSetFileUrl('imported:set', 'soft-hitclap.wav'),
    );
    expect(urlOf('nothing.wav', [], [])).toBeNull();
  });

  it("is the skin's without a beatmap folder", () => {
    const resolver = createSkinResolver(skin('imported:own', []), BUILT_IN);
    expect(storyboardSampleUrl('drum-hitnormal', null, resolver)).toBe(
      skinFileUrl('builtin:clean', 'drum-hitnormal.ogg'),
    );
  });
});
