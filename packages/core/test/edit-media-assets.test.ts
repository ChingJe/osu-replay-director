import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { timelineAssets } from '../src/edit/media-assets.ts';
import type { LayoutPresetTracks } from '../src/edit/layout-preset-tracks.ts';
import { audioTrack, media, song, timeline } from './edit-fixtures.ts';

const a = (hash: string, type: AssetRef['type'], name: string): AssetRef => ({
  sha256: hash.repeat(64),
  type,
  name,
});
const TONE = a('a', 'wav', 'tone.wav');
const MUSIC = a('b', 'mp3', 'music.mp3');

describe('timelineAssets', () => {
  it('lists each file the sound clips play once, whatever disables the clip or its track', () => {
    const built = timeline({
      audio: [
        audioTrack('a1', [
          song('song', 0, 0, 1000),
          media('m1', 0, 500, { source: { kind: 'asset', asset: TONE } }),
          media('m2', 500, 500, { source: { kind: 'asset', asset: MUSIC }, disabled: true }),
        ]),
        audioTrack('a2', [media('m3', 0, 500, { source: { kind: 'asset', asset: TONE } })], {
          muted: true,
        }),
        audioTrack('a3', [media('m4', 0, 500, { source: { kind: 'element', elementId: 'x' } })]),
      ],
    });
    expect(timelineAssets(built)).toEqual([TONE, MUSIC]);
    expect(timelineAssets(timeline())).toEqual([]);
  });
});

describe('timelineAssets of a layout preset’s tracks', () => {
  it('lists the files of the saved sound clips, not the structure places', () => {
    const {
      start: _start,
      duration: _duration,
      ...saved
    } = media('m1', 0, 500, {
      source: { kind: 'asset', asset: MUSIC },
    });
    const clip = {
      ...saved,
      timing: { start: { to: 'videoStart', offset: 0 }, end: { duration: 500 } },
    };
    const tracks = {
      video: [],
      audio: [
        { role: 'gameplayAudio', id: 'gameplay-audio' },
        { ...audioTrack('a9', []), clips: [clip] },
      ],
      groups: [],
      links: [],
    } as unknown as LayoutPresetTracks;
    expect(timelineAssets(tracks)).toEqual([MUSIC]);
  });
});
