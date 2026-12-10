// The game sound asked for by beatmap time (`gameSoundIndex`) is read off the audio schedule the
// export is made from: where the schedule has no game sound, the answer is none.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameSoundIndex } from '../src/edit/audio-game-sound.ts';
import type { GameSoundIndex } from '../src/edit/audio-game-sound.ts';
import type { AudioSchedule } from '../src/edit/audio-schedule.ts';
import type { EditTimeline, GameplayAudioClip } from '../src/edit/edit-timeline.ts';
import { failAudio, link, playTimeline, schedule } from './edit-audio-fixtures.ts';
import { audioTrack, facts, fail, playAudio, timeline, videoTrack } from './edit-fixtures.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const WHOLE = { start: 0, end: 100_000 };

/** A play sound that plays beatmap `[inPoint, outPoint)` from video time `start`, with a skin and a switch. */
function sound(
  id: string,
  start: number,
  inPoint: number,
  outPoint: number,
  skinId: string,
  ignore = false,
): GameplayAudioClip {
  return { ...playAudio(id, start, inPoint, outPoint), skinId, ignoreBeatmapHitsounds: ignore };
}

function lineOf(
  audio: EditTimeline['audio'],
  extra: Partial<EditTimeline> = {},
): { line: EditTimeline; index: GameSoundIndex; plan: AudioSchedule } {
  const line = timeline({ playExtent: WHOLE, audio, ...extra });
  const plan = schedule(line);
  return { line, plan, index: gameSoundIndex(plan, line) };
}

describe('the game sound heard at a moment of the beatmap', () => {
  it('is the skin and the switch of the clip that plays it, and none outside the clip', () => {
    const { index } = lineOf([
      audioTrack('game', [sound('a', 1000, 1000, 5000, 'builtin:flat', true)]),
    ]);
    expect(index.at(3000, 'play')).toEqual({
      skinId: 'builtin:flat',
      ignoreBeatmapHitsounds: true,
    });
    expect(index.at(1000, 'play')?.skinId).toBe('builtin:flat');
    // The clip's end is not its own, and nothing is heard before it.
    expect(index.at(5000, 'play')).toBeNull();
    expect(index.at(500, 'play')).toBeNull();
    expect(index.at(90_000, 'play')).toBeNull();
  });

  it('is none in a gap between two clips, and each side’s own choice at either side', () => {
    const { index } = lineOf([
      audioTrack('game', [
        sound('a', 1000, 1000, 3000, 'builtin:flat'),
        sound('b', 5000, 5000, 8000, 'builtin:neon', true),
      ]),
    ]);
    expect(index.at(2000, 'play')?.skinId).toBe('builtin:flat');
    expect(index.at(4000, 'play')).toBeNull();
    expect(index.at(6000, 'play')).toEqual({
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    });
  });

  it('follows a cut of the game sound with the clip that is not cut out', () => {
    // The play from 1000 to 3000 is cut out of the middle: the second piece plays 6000 on.
    const { index } = lineOf([
      audioTrack('game', [
        sound('a', 0, 0, 3000, 'builtin:flat'),
        sound('b', 3000, 6000, 9000, 'builtin:flat'),
      ]),
    ]);
    expect(index.at(2000, 'play')).not.toBeNull();
    expect(index.at(4500, 'play')).toBeNull();
    expect(index.at(7000, 'play')).not.toBeNull();
  });

  it('is none for a clip that is disabled and for one on a muted track', () => {
    const off = { ...sound('a', 1000, 1000, 5000, 'builtin:flat'), disabled: true };
    expect(lineOf([audioTrack('game', [off])]).index.at(3000, 'play')).toBeNull();
    const clip = sound('a', 1000, 1000, 5000, 'builtin:flat');
    expect(lineOf([audioTrack('game', [clip], { muted: true })]).index.at(3000, 'play')).toBeNull();
    // Another track that is not muted still says its own.
    const both = lineOf([
      audioTrack('quiet', [sound('m', 1000, 1000, 5000, 'builtin:neon')], { muted: true }),
      audioTrack('game', [clip]),
    ]);
    expect(both.index.at(3000, 'play')?.skinId).toBe('builtin:flat');
  });

  it('names no skin for a clip that stores none (an earlier version’s), and keeps the beatmap’s samples', () => {
    const { index } = lineOf([audioTrack('game', [playAudio('a', 1000, 1000, 5000)])]);
    expect(index.at(3000, 'play')).toEqual({ skinId: null, ignoreBeatmapHitsounds: false });
  });

  it('is none for a time line with no game sound at all', () => {
    const { index } = lineOf([audioTrack('empty', [])]);
    expect(index.at(3000, 'play')).toBeNull();
    expect(index.at(3000, 'fail')).toBeNull();
  });

  it('is the choice of the topmost track where several are heard', () => {
    const { index } = lineOf([
      audioTrack('low', [sound('a', 1000, 1000, 5000, 'builtin:flat')]),
      audioTrack('high', [sound('b', 2000, 2000, 4000, 'builtin:neon', true)]),
    ]);
    expect(index.at(1500, 'play')?.skinId).toBe('builtin:flat');
    expect(index.at(3000, 'play')).toEqual({
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    });
    expect(index.at(4500, 'play')?.skinId).toBe('builtin:flat');
  });

  it('is the later clip’s choice where one track plays the same beatmap time twice', () => {
    // The second clip plays 2000–4000 again (a stretch repeated), with another skin.
    const { index } = lineOf([
      audioTrack('game', [
        sound('a', 1000, 1000, 4000, 'builtin:flat'),
        sound('b', 4000, 2000, 4000, 'builtin:neon'),
      ]),
    ]);
    expect(index.at(1500, 'play')?.skinId).toBe('builtin:flat');
    expect(index.at(3000, 'play')?.skinId).toBe('builtin:neon');
  });

  it('counts beatmap time at the rate of the play', () => {
    // At 1.5 the clip's 3000 beatmap ms are 2000 video ms; a hit at beatmap 4000 is inside it.
    const { index } = lineOf([audioTrack('game', [sound('a', 0, 1000, 4000, 'builtin:flat')])], {
      clockRate: 1.5,
    });
    expect(index.at(3900, 'play')?.skinId).toBe('builtin:flat');
    expect(index.at(4100, 'play')).toBeNull();
  });
});

describe('every game sound heard', () => {
  it('lists the choices of the clips that are heard, not those of a muted or disabled one', () => {
    const off = { ...sound('c', 7000, 7000, 8000, 'builtin:arcade'), disabled: true };
    const { index } = lineOf([
      audioTrack('game', [sound('a', 1000, 1000, 3000, 'builtin:flat'), off]),
      audioTrack('quiet', [sound('b', 1000, 1000, 3000, 'builtin:neon')], { muted: true }),
    ]);
    expect(index.all.map((each) => each.skinId)).toEqual(['builtin:flat']);
  });
});

describe('the failsound', () => {
  it('is the failure sound clip’s skin and switch, and none without a failure sound clip', () => {
    const failing = { ...failAudio('f', 4000, 1500), skinId: 'builtin:arcade' };
    const { index } = lineOf([
      audioTrack('game', [sound('a', 0, 0, 4000, 'builtin:flat'), failing]),
    ]);
    expect(index.at(3500, 'fail')).toEqual({
      skinId: 'builtin:arcade',
      ignoreBeatmapHitsounds: false,
    });
    const without = lineOf([audioTrack('game', [sound('a', 0, 0, 4000, 'builtin:flat')])]);
    expect(without.index.at(3500, 'fail')).toBeNull();
  });

  it('is none for a failure sound clip that is disabled or on a muted track', () => {
    const failing = { ...failAudio('f', 4000, 1500), skinId: 'builtin:arcade' };
    const off = { ...failing, disabled: true };
    expect(lineOf([audioTrack('game', [off])]).index.at(3500, 'fail')).toBeNull();
    expect(
      lineOf([audioTrack('game', [failing], { muted: true })]).index.at(3500, 'fail'),
    ).toBeNull();
  });

  it('is the topmost track’s failure sound where several are heard', () => {
    const low = { ...failAudio('f1', 4000, 1500), skinId: 'builtin:flat' };
    const high = {
      ...failAudio('f2', 4000, 1500),
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    };
    const { index } = lineOf([audioTrack('low', [low]), audioTrack('high', [high])]);
    expect(index.at(3500, 'fail')).toEqual({
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    });
  });
});

describe('asking every frame', () => {
  it('makes no list and returns the same answer for the same moment', () => {
    const failing = { ...failAudio('f', 4000, 1500), skinId: 'builtin:arcade' };
    const { index } = lineOf([
      audioTrack('game', [sound('a', 0, 0, 4000, 'builtin:flat'), failing]),
    ]);
    const first = index.at(1000, 'play');
    const lists = [
      vi.spyOn(Array.prototype, 'filter'),
      vi.spyOn(Array.prototype, 'map'),
      vi.spyOn(Array.prototype, 'flatMap'),
      vi.spyOn(Array.prototype, 'slice'),
    ];
    for (let ms = 0; ms < 6000; ms += 16) {
      index.at(ms, 'play');
      index.at(ms, 'fail');
    }
    for (const spy of lists) expect(spy).not.toHaveBeenCalled();
    expect(index.at(1000, 'play')).toBe(first);
  });
});

describe('the level the video has at a moment of the beatmap', () => {
  const at = (index: GameSoundIndex, time: number, part: 'play' | 'fail' = 'play') => {
    const out = { hit: -1, effect: -1 };
    return index.levelAt(time, part, out) ? out : null;
  };
  const stems = (hitsoundsDb: number, effectsDb: number) => ({
    musicDb: 0,
    hitsoundsDb,
    effectsDb,
  });

  it('is silent for a clip at the lowest gain and has no level where nothing is heard', () => {
    const quiet = { ...sound('a', 1000, 1000, 5000, 's'), gainDb: -60 };
    const { index } = lineOf([audioTrack('game', [quiet])]);
    expect(at(index, 3000)).toEqual({ hit: 0, effect: 0 });
    expect(at(index, 90_000)).toBeNull();
  });

  it('applies the stems apart: hit sounds and effects', () => {
    const clip = { ...sound('a', 1000, 1000, 5000, 's'), stems: stems(-60, -6) };
    const found = at(lineOf([audioTrack('game', [clip])]).index, 3000)!;
    expect(found.hit).toBe(0);
    expect(found.effect).toBeCloseTo(10 ** (-6 / 20), 6);
  });

  it('follows the clip’s fade in, track fader and master by video time', () => {
    const clip = { ...sound('a', 1000, 1000, 5000, 's'), fadeInMs: 1000 };
    const { index } = lineOf([audioTrack('game', [clip], { volumeDb: -6 })], {
      master: { volumeDb: -6, normalize: false, targetLufs: -14 },
    });
    const half = 10 ** (-12 / 20);
    expect(at(index, 1000)!.hit).toBeCloseTo(0, 6);
    expect(at(index, 1500)!.hit).toBeCloseTo(half * 0.5, 4);
    expect(at(index, 3000)!.hit).toBeCloseTo(half, 4);
  });

  it('keeps each clip’s level to itself', () => {
    const a = { ...sound('a', 1000, 1000, 3000, 's'), gainDb: -60 };
    const b = sound('b', 3000, 3000, 5000, 's');
    const { index } = lineOf([audioTrack('game', [a, b])]);
    expect(at(index, 2000)!.hit).toBe(0);
    expect(at(index, 4000)!.hit).toBe(1);
  });
});

describe('the song’s gain in the video’s mix', () => {
  it('follows the music stem and the clip’s level, and is 0 outside the game sound', () => {
    const clip = {
      ...sound('a', 1000, 1000, 5000, 's'),
      stems: { musicDb: -6, hitsoundsDb: 0, effectsDb: 0 },
      fadeInMs: 1000,
    };
    const { index } = lineOf([audioTrack('game', [clip])]);
    expect(index.musicAt(3000)).toBeCloseTo(10 ** (-6 / 20), 6);
    expect(index.musicAt(1500)).toBeCloseTo(0.5 * 10 ** (-6 / 20), 4);
    expect(index.musicAt(90_000)).toBe(0);
  });

  it('is silent on a muted track, which still has its beatmap time', () => {
    const clip = sound('a', 1000, 1000, 5000, 's');
    const { index } = lineOf([audioTrack('game', [clip], { muted: true })]);
    expect(index.musicAt(3000)).toBe(0);
  });
});

describe('the song after a failure', () => {
  function failing(style: 'classic' | 'freeze') {
    const value = playTimeline([[0, 5000]], 1, { video: [videoTrack('v', [fail('f', 5000)])] });
    value.video[0]!.clips = [
      ...playTimeline([[0, 5000]]).video[0]!.clips,
      { ...fail('f', 5000), style },
    ];
    value.audio[0]!.clips.push(failAudio('fs', 5000, 1500));
    value.links.push(link('f', 'fs'));
    const plan = schedule(value, {}, facts({ start: 0, end: 100_000, failTime: 5000 }));
    return gameSoundIndex(plan, value);
  }

  it('fades out over 500 ms from the failure in a freeze, and the clock keeps its speed', () => {
    const index = failing('freeze');
    expect(index.musicAt(4900)).toBeCloseTo(1, 4);
    expect(index.musicAt(5250)).toBeCloseTo(0.5, 2);
    expect(index.musicAt(5600)).toBe(0);
    expect(index.songSpeedAt(5250)).toBe(1);
  });

  it('slows to a stop over the failure in a classic one, the gain following the video time', () => {
    const index = failing('classic');
    expect(index.songSpeedAt(4900)).toBe(1);
    // After 200 ms of the song's own time the speed is √(1 − 2 · 200 / 1500) of the song's.
    expect(index.songSpeedAt(5200)).toBeCloseTo(Math.sqrt(1 - 400 / 1500), 6);
    // Half of the beatmap time the wind-down covers (1500 / 2) is the end: stopped.
    expect(index.songSpeedAt(5750)).toBe(0);
    expect(index.musicAt(5750)).toBe(0);
    expect(index.musicAt(5200)).toBeGreaterThan(0.5);
  });

  it('is silent after a muted track’s failure', () => {
    const value = playTimeline([[0, 5000]]);
    value.audio[0]!.muted = true;
    const index = gameSoundIndex(schedule(value), value);
    expect(index.musicAt(5100)).toBe(0);
    expect(index.songSpeedAt(5100)).toBe(1);
  });
});

describe('the failsound’s level', () => {
  it('is the failure clip’s gain and Effects stem, and none without a failure clip', () => {
    const failing = {
      ...failAudio('f', 4000, 1500),
      gainDb: -6,
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: -6 },
    };
    const { index } = lineOf([audioTrack('game', [sound('a', 0, 0, 4000, 's'), failing])]);
    const out = { hit: -1, effect: -1 };
    expect(index.levelAt(3500, 'fail', out)).toBe(true);
    expect(out.effect).toBeCloseTo(10 ** (-12 / 20), 6);
    const without = lineOf([audioTrack('game', [sound('a', 0, 0, 4000, 's')])]).index;
    expect(without.levelAt(3500, 'fail', out)).toBe(false);
  });
});
