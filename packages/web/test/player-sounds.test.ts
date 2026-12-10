/**
 * The hit sounds the playback screen plays follow the game sound clip of each moment: its skin's
 * samples, its choice to leave the beatmap's samples out. A skin no clip chose is never loaded,
 * and one that fails is told once and heard in the playback's own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditTimeline, GameplayAudioClip, PlayFacts } from '@ord/core/edit';
import { PlayerSounds } from '../src/play/player-sounds.ts';
import type { ChosenHitSounds } from '../src/playback/session.ts';
import type { HitSoundPlayer } from '../src/audio/hitsound-player.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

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

/** A moment that is heard: its player (or null where it is not made yet); a moment with no game sound is a failure here. */
function chosen(heard: ReturnType<PlayerSounds['at']>): ChosenHitSounds | null {
  if (heard === 'none') throw new Error('The moment has no game sound');
  return heard;
}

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
  facts: PlayFacts = FACTS,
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
    facts,
    frameMs: () => 1000 / 60,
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
    expect(chosen(same.sounds.at(1000, 'play'))?.player).toBe(same.own);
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
    const heardFirst = chosen(sounds.at(first!.inPoint + 1, 'play'));
    const heardSecond = chosen(sounds.at(second!.inPoint + 1, 'play'));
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
    const at = (over[0] as PlaySound).inPoint + 1;
    expect(chosen(sounds.at(at, 'play'))?.player).not.toBe(own);
    expect(chosen(sounds.at(at, 'play'))?.spinnerFrequencyModulate).toBe(true);
    // Where only muted clips cover the moment, nothing is heard.
    track.muted = true;
    const muted = make(line);
    await muted.sounds.follow();
    expect(muted.sounds.at(at, 'play')).toBe('none');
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

/** The first play sound of `line` and its track. */
function firstSound(line: EditTimeline) {
  const track = line.audio.find((each) => each.clips.some((c) => c.kind === 'gameplayAudio'))!;
  const clip = track.clips.find(
    (c): c is PlaySound => c.kind === 'gameplayAudio' && c.part === 'play',
  )!;
  return { track, clip };
}

describe('where the project has no game sound', () => {
  beforeEach(() => {
    loaded.length = 0;
    fails.clear();
  });

  it('plays nothing inside a gap cut out of the game sound, and the clip’s own at either side', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', true]);
    const { track } = firstSound(line);
    const [one, two] = track.clips as PlaySound[];
    // Cut a gap of 2 s out of the middle: the second clip starts 2 s later in the video.
    const hole = one!.outPoint;
    two!.start += 2000;
    two!.inPoint += 2000;
    const { sounds, own } = make(line);
    await sounds.follow();
    expect(chosen(sounds.at(hole - 10, 'play'))?.player).toBe(own);
    expect(sounds.at(hole + 500, 'play')).toBe('none');
    expect(sounds.at(hole + 2500, 'play')).not.toBe('none');
    expect(chosen(sounds.at(hole + 2500, 'play'))?.spinnerFrequencyModulate).toBe(true);
  });

  it('plays nothing where the game sound clip is disabled', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', false]);
    const [one, two] = firstSound(line).track.clips as PlaySound[];
    two!.disabled = true;
    const { sounds, own } = make(line);
    await sounds.follow();
    expect(chosen(sounds.at(one!.inPoint + 10, 'play'))?.player).toBe(own);
    expect(sounds.at(two!.inPoint + 10, 'play')).toBe('none');
  });

  it('plays nothing on a muted track, and again once it is not muted', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:clean', false]);
    const { track, clip } = firstSound(line);
    track.muted = true;
    const muted = make(line);
    await muted.sounds.follow();
    expect(muted.sounds.at(clip.inPoint + 10, 'play')).toBe('none');
    expect(muted.sounds.at(clip.inPoint + 10, 'fail')).toBe('none');
    track.muted = false;
    const heard = make(line);
    await heard.sounds.follow();
    expect(chosen(heard.sounds.at(clip.inPoint + 10, 'play'))?.player).toBe(heard.own);
  });

  it('plays nothing before the first clip and after the last, and loads no skin for a part it does not hear', async () => {
    const line = twoSounds(['builtin:flat', false], ['builtin:flat', false]);
    const { track } = firstSound(line);
    const [one, two] = track.clips as PlaySound[];
    // Only the first half is kept.
    track.clips.splice(1, 1);
    const { sounds } = make(line);
    await sounds.follow();
    expect(sounds.at(one!.inPoint - 500, 'play')).toBe('none');
    expect(sounds.at(two!.inPoint + 500, 'play')).toBe('none');
    expect(sounds.at(one!.inPoint + 500, 'play')).not.toBe('none');
  });

  it('plays no failsound without a failure sound clip, whatever the play clips are', async () => {
    const line = twoSounds(['builtin:clean', false], ['builtin:flat', false]);
    const { sounds } = make(line);
    await sounds.follow();
    expect(sounds.at(firstSound(line).clip.inPoint + 10, 'fail')).toBe('none');
  });

  it('plays the failsound of the failure sound clip, with its own skin', async () => {
    const failed: PlayFacts = { ...FACTS, play: { ...FACTS.play, failTime: 4000 } };
    const line = newTimeline(undefined, failed);
    const failing = line.audio
      .flatMap((track) => track.clips)
      .find(
        (clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio' && clip.part === 'fail',
      )!;
    expect(failing).toBeDefined();
    failing.skinId = 'builtin:flat';
    const { sounds, own } = make(line, [], null, failed);
    await sounds.follow();
    const heard = sounds.at(4000, 'fail');
    expect(heard).not.toBe('none');
    expect(heard).not.toBeNull();
    expect((heard as { player: unknown }).player).not.toBe(own);
    // With the failure sound disabled there is none.
    failing.disabled = true;
    const without = make(line, [], null, failed);
    await without.sounds.follow();
    expect(without.sounds.at(4000, 'fail')).toBe('none');
  });

  it('loads nothing for a project that plays nothing', async () => {
    const line = twoSounds(['builtin:flat', true], ['builtin:neon', true]);
    firstSound(line).track.muted = true;
    const { sounds } = make(line);
    await sounds.follow();
    expect(loaded).toEqual([]);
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

describe('the video’s level in the hit sounds of the playback screen', () => {
  /** A new project's play clip with `change` applied. */
  function lined(change: (clip: PlaySound) => void): { line: EditTimeline; clip: PlaySound } {
    const line = twoSounds(['builtin:clean', false], ['builtin:clean', false]);
    const clip = line.audio
      .flatMap((track) => track.clips)
      .find((each): each is PlaySound => each.kind === 'gameplayAudio' && each.part === 'play')!;
    change(clip);
    return { line, clip };
  }

  /** A moment well inside the clip (a new project fades its game sound in at the start). */
  const middleOf = (clip: PlaySound): number => Math.round((clip.inPoint + clip.outPoint) / 2);

  it('gives the moment the clip’s gain and stems, apart for hit sounds and effects', async () => {
    const { line, clip } = lined((each) => {
      each.gainDb = -6;
      each.stems = { musicDb: 0, hitsoundsDb: -6, effectsDb: 0 };
    });
    const { sounds } = make(line);
    await sounds.follow();
    const heard = chosen(sounds.at(middleOf(clip), 'play'));
    expect(heard?.level?.hit).toBeCloseTo(10 ** (-12 / 20), 6);
    expect(heard?.level?.effect).toBeCloseTo(10 ** (-6 / 20), 6);
  });

  it('is silent for a clip at the lowest gain, and its song with it', async () => {
    const { line, clip } = lined((each) => {
      each.gainDb = -60;
    });
    const { sounds } = make(line);
    await sounds.follow();
    expect(chosen(sounds.at(middleOf(clip), 'play'))?.level?.hit).toBe(0);
    expect(sounds.musicAt(middleOf(clip))).toBe(0);
  });

  it('has the song at the music stem, and null with no project', async () => {
    const { line, clip } = lined((each) => {
      each.stems = { musicDb: -6, hitsoundsDb: 0, effectsDb: 0 };
    });
    const { sounds } = make(line);
    expect(sounds.musicAt(middleOf(clip))).toBeCloseTo(10 ** (-6 / 20), 6);
    expect(sounds.songSpeedAt(middleOf(clip))).toBe(1);
    const none = make(null);
    expect(none.sounds.musicAt(0)).toBeNull();
    expect(none.sounds.songSpeedAt(0)).toBeNull();
  });
});
