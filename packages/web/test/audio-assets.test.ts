/**
 * Sound files among the library's files, on the page's side: an export job lists the files its
 * time line's sound clips play, and the removal of unused files keeps them (the page's storage is
 * read as text, so a time line saved in a project holds its sound files whatever its shape).
 */
import { describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { AssetInfo, AssetRef } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const { pageAssetKeep } = await import('../src/assets/asset-keep.ts');
const { layoutAssets } = await import('../src/assets/asset-catalogue.ts');
const { isAudioType } = await import('../src/assets/audio-files.ts');

const TONE: AssetRef = { sha256: 'a'.repeat(64), type: 'wav', name: 'tone.wav' };
const MUSIC: AssetRef = { sha256: 'b'.repeat(64), type: 'mp3', name: 'music.mp3' };

function timeline(...assets: AssetRef[]): Pick<EditTimeline, 'audio'> {
  return {
    audio: [
      {
        clips: assets.map((asset, index) => ({
          id: `m${index}`,
          kind: 'media',
          source: { kind: 'asset', asset },
        })),
      },
    ],
  } as unknown as Pick<EditTimeline, 'audio'>;
}

describe('sound files on the page', () => {
  it('tells the kinds that are sound files', () => {
    for (const type of ['mp3', 'ogg', 'wav', 'flac'] as const) expect(isAudioType(type)).toBe(true);
    for (const type of ['png', 'mp4', 'webm', null] as const) expect(isAudioType(type)).toBe(false);
  });

  it('are listed by an export job with the files of the layout', () => {
    const known = new Map<string, AssetInfo>([
      [TONE.sha256, { ...TONE, name: 'Tone', bytes: 10, durationMs: 1000 }],
    ]);
    const listed = layoutAssets(defaultLayout(), known, timeline(TONE, MUSIC, TONE));
    // The library's name wins; a file the library lost keeps the type and name its clip gave.
    expect(listed).toEqual([{ ...TONE, name: 'Tone' }, MUSIC]);
    expect(layoutAssets(defaultLayout(), known)).toEqual([]);
  });

  it('are kept from removal when a stored time line plays them', () => {
    const stored = JSON.stringify({ projects: [['play', { timeline: timeline(TONE, MUSIC) }]] });
    const data = new Map([['ord.projects', stored]]);
    const keep = pageAssetKeep({
      getItem: (key) => data.get(key) ?? null,
      key: (index) => [...data.keys()][index] ?? null,
      length: data.size,
    });
    expect([...keep].sort()).toEqual([TONE.sha256, MUSIC.sha256]);
  });
});
