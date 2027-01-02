/**
 * The sample sets of the skins game sound clips chose: made once for each skin, from its samples
 * and settings alone, with the loops worked out once for each answer to whether the skin's spin
 * sound rises in pitch.
 */
import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '@ord/core';
import { gameSoundSkinIds } from '@ord/core/edit';
import { playSounds } from '../src/export/audio/audio-plan.ts';
import type { PlayParts } from '../src/playback/playback-setup.ts';
import type { SkinResolver } from '../src/skin/types.ts';
import {
  audioTrack,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from '../../core/test/edit-fixtures.ts';

const spans = vi.hoisted(() => ({ asked: [] as boolean[] }));
vi.mock('@ord/core', async (original) => ({
  ...(await original<typeof import('@ord/core')>()),
  framesWithUpdates: () => [],
  clockRate: () => 1,
  musicPitch: () => false,
}));
vi.mock('../src/playback/playback-setup.ts', () => ({ createPlayGame: () => ({ rules: {} }) }));
vi.mock('../src/playback/sounds.ts', () => ({ soundTimeline: () => [] }));
vi.mock('../src/export/audio/loops.ts', () => ({
  loopSpans: (
    _game: unknown,
    _frames: unknown,
    _beatmap: unknown,
    options: { spinnerFrequencyModulate: boolean },
  ) => {
    spans.asked.push(options.spinnerFrequencyModulate);
    return [{ marker: options.spinnerFrequencyModulate }];
  },
}));
vi.mock('../src/audio/hitsounds.ts', () => ({
  createSampleSources: () => ({}),
  skinSoundUrl: () => 'failsound',
}));
vi.mock('../src/playback/beatmap-overrides.ts', () => ({ playedSampleFolder: () => ({}) }));
vi.mock('../src/export/audio/samples.ts', () => ({ mixSampleLookup: () => () => [] }));

const skinOf = (modulate: boolean): SkinResolver =>
  ({ ini: { general: { spinnerFrequencyModulate: modulate } } }) as unknown as SkinResolver;

function sounds() {
  const play = {
    data: { beatmap: {}, manifest: {}, skin: skinOf(false), skinId: 'own' },
    rules: { mods: [] },
    frames: [],
  } as unknown as PlayParts;
  return playSounds(play, [] as GameEvent[]);
}

describe('the sample sets of the skins of the game sound', () => {
  it('has the play’s own skin only, until skins are asked for', () => {
    const found = sounds();
    expect(found.skins.size).toBe(0);
  });

  it('makes a set for each skin asked for, once, and loads nothing for the same skin again', async () => {
    const found = sounds();
    const load = vi.fn(async (skinId: string) => skinOf(skinId === 'builtin:flat'));
    await found.ensureSkins(['builtin:flat', 'builtin:neon', 'builtin:flat'], load);
    await found.ensureSkins(['builtin:flat'], load);
    expect([...found.skins.keys()].sort()).toEqual(['builtin:flat', 'builtin:neon']);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('works out the loops once for each answer of the spin sound’s pitch', async () => {
    spans.asked.length = 0;
    const found = sounds();
    await found.ensureSkins(['a', 'b', 'c'], async (id) => skinOf(id === 'a'));
    // The play's own skin asked for false; `a` asks for true; `b` and `c` reuse false.
    expect(spans.asked.sort()).toEqual([false, true]);
    expect(found.skins.get('a')?.loops).not.toBe(found.skins.get('b')?.loops);
    expect(found.skins.get('b')?.loops).toBe(found.loops);
  });

  it('leaves out a skin that cannot be loaded and tells of it', async () => {
    const found = sounds();
    const told: string[] = [];
    await found.ensureSkins(
      ['broken', 'fine'],
      async (id) => {
        if (id === 'broken') throw new Error('missing');
        return skinOf(false);
      },
      (skinId) => told.push(skinId),
    );
    expect(told).toEqual(['broken']);
    expect([...found.skins.keys()]).toEqual(['fine']);
  });
  it('does not load the play’s own skin: it has its set already', async () => {
    const found = sounds();
    const load = vi.fn(async (_id: string) => skinOf(false));
    await found.ensureSkins(['own', 'other'], load);
    expect(load.mock.calls.map(([id]) => id)).toEqual(['other']);
    expect(found.skins.has('own')).toBe(false);
  });

  it('tries a skin that failed once, however often it is asked for, and tells of it once', async () => {
    const found = sounds();
    const load = vi.fn(async (): Promise<SkinResolver> => {
      throw new Error('missing');
    });
    const told: string[] = [];
    for (let k = 0; k < 3; k++) {
      await found.ensureSkins(['broken'], load, (id) => told.push(id));
    }
    expect(load).toHaveBeenCalledTimes(1);
    expect(told).toEqual(['broken']);
  });

  it('loads only the skins of the game sound clips that are mixed (what the export asks for)', async () => {
    const found = sounds();
    const line = timeline({
      video: [videoTrack('playfield', [gameplay('g', 0, 0, 1000)])],
      audio: [
        audioTrack('game', [playAudio('a', 0, 0, 1000)]),
        audioTrack('muted', [playAudio('b', 0, 0, 1000)], { muted: true }),
      ],
    });
    const clips = line.audio.flatMap((track) => track.clips);
    Object.assign(clips[0]!, { skinId: 'builtin:flat' });
    Object.assign(clips[1]!, { skinId: 'imported:broken' });
    const load = vi.fn(async (id: string) => {
      if (id === 'imported:broken') throw new Error('missing');
      return skinOf(false);
    });
    const told: string[] = [];
    await found.ensureSkins(gameSoundSkinIds(line, 'horizontal'), load, (id) => told.push(id));
    expect(load.mock.calls.map(([id]) => id)).toEqual(['builtin:flat']);
    expect(told).toEqual([]);
  });
});
