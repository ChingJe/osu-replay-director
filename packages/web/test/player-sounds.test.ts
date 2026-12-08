/**
 * The hit sounds the playback screen plays follow the game sound clip of each moment: its skin's
 * samples, its choice to leave the beatmap's samples out. A skin no clip chose is never loaded,
 * and one that fails is told once and heard in the playback's own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';
import { PlayerSounds } from '../src/play/player-sounds.ts';
import type { HitSoundPlayer } from '../src/audio/hitsound-player.ts';
import { newTimeline } from './project-fixtures.ts';

const loaded = vi.hoisted(() => [] as string[]);
const fails = vi.hoisted(() => new Set<string>());
vi.mock('../src/playback/load.ts', () => ({
  loadSoundSkin: async (skinId: string) => {
    loaded.push(skinId);
    if (fails.has(skinId)) throw new Error('no such skin');
    return {
      name: skinId,
      ini: { general: { spinnerFrequencyModulate: skinId === 'builtin:flat' } },
    };
  },
}));
vi.mock('../src/audio/hitsound-player.ts', () => ({
  HitSoundPlayer: class {
    preload = async (): Promise<string[]> => [];
  },
}));
vi.mock('../src/audio/hitsounds.ts', () => ({ createSampleSources: () => ({}) }));
vi.mock('../src/playback/beatmap-overrides.ts', () => ({ playedSampleFolder: () => ({}) }));

type PlaySound = Extract<GameplayAudioClip, { part: 'play' }>;

/** The game sound of a new project split in two halves, each with the skin and choice given. */
function twoSounds(first: [string, boolean], second: [string, boolean]): EditTimeline {
  const line = newTimeline();
  const isPlay = (c: EditTimeline['audio'][number]['clips'][number]): c is PlaySound =>
    c.kind === 'gameplayAudio' && c.part === 'play';
  const track = line.audio.find((each) => each.clips.some(isPlay));
  const whole = track?.clips.find(isPlay);
  if (track === undefined || whole === undefined) throw new Error('A new project has game sound');
  const middle = Math.round((whole.inPoint + whole.outPoint) / 2);
  const one = { ...whole, outPoint: middle, skinId: first[0], ignoreBeatmapHitsounds: first[1] };
  const two = {
    ...whole,
    id: `${whole.id}-2`,
    start: whole.start + (middle - whole.inPoint),
    inPoint: middle,
    skinId: second[0],
    ignoreBeatmapHitsounds: second[1],
  };
  track.clips.splice(track.clips.indexOf(whole), 1, one, two);
  return line;
}

function make(
  line: EditTimeline | null,
  problems: string[] = [],
  library: ReadonlySet<string> | null = null,
) {
  const own = { name: 'own' } as unknown as HitSoundPlayer;
  const sounds = new PlayerSounds({
    bank: {} as never,
    data: {
      manifest: {} as never,
      beatmap: {} as never,
      skin: { ini: { general: { spinnerFrequencyModulate: false } } } as never,
    },
    skinId: 'builtin:clean',
    own,
    timeline: () => line,
    skins: async () => library,
    onProblem: (message) => problems.push(message),
  });
  return { sounds, own };
}

describe('the hit sounds of the playback screen', () => {
  beforeEach(() => {
    loaded.length = 0;
    fails.clear();
  });

  it('is the playback’s own where there is no project, and for the skin it was loaded with', async () => {
    const none = make(null);
    expect(none.sounds.at(1000, 'play')).toBeNull();
    const same = make(twoSounds(['builtin:clean', false], ['builtin:clean', false]));
    await same.sounds.follow();
    expect(same.sounds.at(1000, 'play')?.player).toBe(same.own);
    expect(loaded).toEqual([]);
  });

  it('plays each moment with the player of its clip’s skin, loading only the manifests', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', true]);
    const { sounds, own } = make(line);
    const [first, second] = line.audio
      .flatMap((track) => track.clips)
      .filter((clip): clip is PlaySound => clip.kind === 'gameplayAudio' && clip.part === 'play');
    await sounds.follow();
    expect(loaded).toEqual(['builtin:flat']);
    const heardFirst = sounds.at(first!.inPoint + 1, 'play');
    const heardSecond = sounds.at(second!.inPoint + 1, 'play');
    expect(heardFirst?.player).toBe(own);
    expect(heardSecond?.player).not.toBe(own);
    expect(heardSecond?.spinnerFrequencyModulate).toBe(true);
  });

  it('does not load a skin again for the same choice', async () => {
    const line = twoSounds(['builtin:flat', false], ['builtin:flat', false]);
    const { sounds } = make(line);
    await sounds.follow();
    await sounds.follow();
    expect(loaded).toEqual(['builtin:flat']);
  });

  it('tells once of a skin that cannot be loaded and keeps the playback’s own for it', async () => {
    fails.add('builtin:flat');
    const problems: string[] = [];
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', false]);
    const { sounds } = make(line, problems);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await sounds.follow();
    await sounds.follow();
    expect(problems).toHaveLength(1);
    const [, second] = line.audio
      .flatMap((track) => track.clips)
      .filter((clip): clip is PlaySound => clip.kind === 'gameplayAudio' && clip.part === 'play');
    expect(sounds.at(second!.inPoint + 1, 'play')).toBeNull();
  });

  it('makes nothing after it is disposed', async () => {
    const line = twoSounds(['builtin:flat', false], ['builtin:flat', false]);
    const { sounds } = make(line);
    sounds.dispose();
    await sounds.follow();
    expect(loaded).toEqual([]);
  });
  it('does not load the skin of a clip on a muted track, which is not mixed', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', false]);
    const track = line.audio.find((each) => each.clips.some((c) => c.kind === 'gameplayAudio'))!;
    track.muted = true;
    const { sounds } = make(line);
    await sounds.follow();
    expect(loaded).toEqual([]);
  });

  it('hears a moment with the clip that is mixed, not with a muted clip over it', async () => {
    const line = twoSounds(['builtin:flat', true], ['builtin:flat', true]);
    const track = line.audio.find((each) => each.clips.some((c) => c.kind === 'gameplayAudio'))!;
    const over = track.clips.map((clip) => ({
      ...clip,
      id: `${clip.id}-over`,
      skinId: 'builtin:clean',
      ignoreBeatmapHitsounds: false,
    }));
    line.audio.push({ ...track, id: 'over', muted: true, clips: over } as typeof track);
    const { sounds, own } = make(line);
    await sounds.follow();
    const at = over[0]!.start + 1;
    expect(sounds.at(at, 'play')?.player).not.toBe(own);
    expect(sounds.at(at, 'play')?.spinnerFrequencyModulate).toBe(true);
    // Where only muted clips cover the moment, the playback's own is heard.
    track.muted = true;
    const muted = make(line);
    await muted.sounds.follow();
    expect(muted.sounds.at(at, 'play')?.player).toBe(muted.own);
  });

  it('tells once of a broken skin whatever the switch of the clips that use it', async () => {
    fails.add('builtin:flat');
    const problems: string[] = [];
    const line = twoSounds(['builtin:flat', false], ['builtin:flat', true]);
    const { sounds } = make(line, problems);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await sounds.follow();
    await sounds.follow();
    expect(loaded).toEqual(['builtin:flat']);
    expect(problems).toEqual([
      'The skin “builtin:flat” could not be loaded; its game sound plays in another skin.',
    ]);
  });

  it('neither loads nor warns of a skin the library does not have (the studio repairs it)', async () => {
    const problems: string[] = [];
    const line = twoSounds(['builtin:clean', false], ['imported:deleted', false]);
    const { sounds } = make(line, problems, new Set(['builtin:clean', 'builtin:flat']));
    await sounds.follow();
    expect(loaded).toEqual([]);
    expect(problems).toEqual([]);
  });
});

describe('asking for the hit sounds of a moment every frame', () => {
  it('makes no list and no key while the clip stays the same', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', true]);
    const { sounds } = make(line);
    const [first, second] = line.audio
      .flatMap((track) => track.clips)
      .filter((clip): clip is PlaySound => clip.kind === 'gameplayAudio' && clip.part === 'play');
    await sounds.follow();
    // The first ask of each clip works its list of mixed clips out (once for each time line).
    const times = [first!.inPoint + 1, second!.inPoint + 1];
    const heard = times.map((time) => sounds.at(time, 'play'));
    const lists = [
      vi.spyOn(Array.prototype, 'filter'),
      vi.spyOn(Array.prototype, 'map'),
      vi.spyOn(Array.prototype, 'slice'),
    ];
    const json = vi.spyOn(JSON, 'stringify');
    for (let frame = 0; frame < 100; frame++) {
      expect(sounds.at(times[0]!, 'play')).toBe(heard[0]);
      expect(sounds.at(times[1]!, 'play')).toBe(heard[1]);
      sounds.at(times[1]!, 'fail');
    }
    for (const spy of lists) expect(spy).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    json.mockRestore();
    for (const spy of lists) spy.mockRestore();
  });
});
