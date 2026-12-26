// The playback screen and the export hear the same game sound: for every moment of the play, the
// skin and the switch the playback screen chooses are those of the sound cues the export's mix
// plan makes for it, over time lines with a split of two skins, a gap, a muted track, a disabled
// clip, a failure, two tracks and a faster clock.
import { describe, expect, it } from 'vitest';
import { PerPlay, audioSchedule, gameSoundIndex, onePlay } from '@ord/core/edit';
import type { EditTimeline, GameSoundIndex, GameplayAudioClip, PlayFacts } from '@ord/core/edit';
import type { HitSoundInfo } from '@ord/core';
import { planMix } from '../src/export/audio/mix-plan.ts';
import type { SampleSet } from '../src/export/audio/mix-plan.ts';
import type { MixSoundAction } from '../src/export/audio/samples.ts';
import type { TimedSound } from '../src/playback/sounds.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

type PlaySound = Extract<GameplayAudioClip, { part: 'play' }>;

const STEP = 50;

/** A hit sound every `STEP` ms of beatmap time over the play; the sample index tells which. */
function soundsOf(facts: PlayFacts): TimedSound[] {
  const out: TimedSound[] = [];
  for (let time = facts.play.start - 500; time < facts.play.end + 500; time += STEP) {
    const info = { hitSound: 0, normalSet: 1, additionSet: 1, index: out.length, volume: 100 };
    out.push({ time, action: { type: 'hit', info: info as HitSoundInfo } });
  }
  return out;
}

/** A sample set whose files name the skin, the switch and (for a hit) the sound that asked. */
function setOf(skin: string, ignore: boolean): SampleSet {
  const tag = `${skin}|${ignore ? 'ignore' : 'keep'}`;
  const samplesOf = (action: MixSoundAction) =>
    action.type === 'hit' ? [{ url: `${tag}|${action.info.index}`, gain: 1 }] : [];
  return {
    loops: [],
    samplesOf,
    failSound: `${tag}|fail`,
    storyboardSample: () => null,
    skinOnly: { samplesOf, failSound: `${tag}|fail` },
  };
}

/** Both choices of the beatmap's samples are told apart by the file names they give. */
function setsOf(skin: string): SampleSet {
  const keep = setOf(skin, false);
  const ignore = setOf(skin, true);
  return { ...keep, skinOnly: { samplesOf: ignore.samplesOf, failSound: ignore.failSound } };
}

const SKINS = ['builtin:clean', 'builtin:flat', 'builtin:neon', 'builtin:arcade'];

/** What each moment of `sounds` is heard with in the export: the skin and switch its cues name, or none. */
function exported(line: EditTimeline, facts: PlayFacts, sounds: readonly TimedSound[]) {
  const schedule = audioSchedule(line, onePlay(facts), {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    frameMs: 1000 / 60,
  });
  const plan = planMix({
    schedule,
    plays: new PerPlay({
      sounds,
      ...setsOf('own'),
      speed: { rate: facts.play.clockRate, pitch: 1 },
      skins: new Map(SKINS.map((skin) => [skin, setsOf(skin)])),
    }),
    files: new Map(),
  });
  const heard = sounds.map((): Set<string> => new Set());
  const failed = new Set<string>();
  for (const cue of plan.sounds) {
    const [skin, switchName, last] = cue.sample.split('|');
    const key = `${skin}|${switchName}`;
    if (last === 'fail') failed.add(key);
    else heard[Number(last)]!.add(key);
  }
  return { schedule, heard, failed };
}

/** The playback screen's answer written the way the export's cues are. */
function keyOf(
  sound: { skinId: string | null; ignoreBeatmapHitsounds: boolean } | null,
): string | null {
  return sound === null
    ? null
    : `${sound.skinId ?? 'own'}|${sound.ignoreBeatmapHitsounds ? 'ignore' : 'keep'}`;
}

/** Two game sounds one after another, each with its skin and switch. */
function split(
  line: EditTimeline,
  first: [string, boolean],
  second: [string, boolean],
): PlaySound[] {
  const track = line.audio.find((each) => each.clips.some((c) => c.kind === 'gameplayAudio'))!;
  const whole = track.clips.find(
    (c): c is PlaySound => c.kind === 'gameplayAudio' && c.part === 'play',
  )!;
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
  return [one, two];
}

const FAILED: PlayFacts = { ...FACTS, play: { ...FACTS.play, failTime: 5000 } };
const FAST: PlayFacts = { ...FACTS, play: { ...FACTS.play, clockRate: 1.5 } };

/** What a case looks at besides the agreement over every moment. */
interface Seen {
  readonly value: EditTimeline;
  readonly sounds: readonly TimedSound[];
  readonly heard: readonly ReadonlySet<string>[];
  readonly index: GameSoundIndex;
}

/** The play clips of `value`, in the order of their tracks. */
function playClips(value: EditTimeline): PlaySound[] {
  return value.audio
    .flatMap((track) => track.clips)
    .filter((c): c is PlaySound => c.kind === 'gameplayAudio' && c.part === 'play');
}

/**
 * Asserts that some moment outside every clip's `[inPoint, outPoint)` is heard by the export (the
 * schedule's range is wider than the clip's: a cut's borrowed sound, a failure's tail) and by the
 * playback screen with the same choice.
 */
function expectHeardOutsideClips({ value, sounds, heard, index }: Seen): void {
  const clips = playClips(value);
  const outside = sounds.flatMap((sound, k) =>
    heard[k]!.size > 0 && !clips.some((c) => sound.time >= c.inPoint && sound.time < c.outPoint)
      ? [k]
      : [],
  );
  expect(outside.length).toBeGreaterThan(0);
  for (const k of outside) {
    expect(heard[k]!.has(keyOf(index.at(sounds[k]!.time, 'play'))!)).toBe(true);
  }
}

const CASES: {
  name: string;
  facts: PlayFacts;
  line: () => EditTimeline;
  check?: (seen: Seen) => void;
}[] = [
  { name: 'a new project', facts: FACTS, line: () => newTimeline() },
  {
    name: 'a split of two skins',
    facts: FACTS,
    line: () => {
      const line = newTimeline();
      split(line, ['builtin:flat', false], ['builtin:neon', true]);
      return line;
    },
  },
  {
    name: 'a cut between two clips of different origin',
    facts: FACTS,
    line: () => {
      const line = newTimeline();
      const [, two] = split(line, ['builtin:flat', false], ['builtin:neon', true]);
      // The second clip plays on from 2 s later in the beatmap: the two touch, but are no one
      // source, so they cross over and each borrows sound past its own end.
      two!.inPoint += 2000;
      two!.outPoint += 2000;
      return line;
    },
    check: expectHeardOutsideClips,
  },
  {
    name: 'a gap in the game sound',
    facts: FACTS,
    line: () => {
      const line = newTimeline();
      const [, two] = split(line, ['builtin:flat', false], ['builtin:neon', true]);
      two!.start += 1500;
      return line;
    },
  },
  {
    name: 'a disabled clip',
    facts: FACTS,
    line: () => {
      const line = newTimeline();
      const [, two] = split(line, ['builtin:flat', false], ['builtin:neon', true]);
      two!.disabled = true;
      return line;
    },
  },
  {
    name: 'a muted track',
    facts: FACTS,
    line: () => {
      const line = newTimeline();
      split(line, ['builtin:flat', false], ['builtin:neon', true]);
      line.audio.find((each) => each.clips.some((c) => c.kind === 'gameplayAudio'))!.muted = true;
      return line;
    },
  },
  {
    name: 'a failed play',
    facts: FAILED,
    check: expectHeardOutsideClips,
    line: () => {
      const line = newTimeline(undefined, FAILED);
      for (const track of line.audio) {
        for (const clip of track.clips) {
          if (clip.kind === 'gameplayAudio') {
            clip.skinId = clip.part === 'fail' ? 'builtin:arcade' : 'builtin:flat';
          }
        }
      }
      return line;
    },
  },
  {
    name: 'a failed play with its failure sound muted',
    facts: FAILED,
    line: () => {
      const line = newTimeline(undefined, FAILED);
      for (const track of line.audio) {
        if (track.clips.some((c) => c.kind === 'gameplayAudio' && c.part === 'fail')) {
          for (const clip of track.clips)
            clip.disabled = clip.kind === 'gameplayAudio' && clip.part === 'fail';
        }
      }
      return line;
    },
  },
  {
    name: 'two tracks of game sound',
    facts: FACTS,
    line: () => {
      const line = newTimeline();
      const [one] = split(line, ['builtin:flat', false], ['builtin:flat', false]);
      const lower = line.audio.find((each) => each.clips.some((c) => c.kind === 'gameplayAudio'))!;
      line.audio.push({
        ...lower,
        id: 'over',
        clips: [
          {
            ...one!,
            id: 'over-clip',
            skinId: 'builtin:arcade',
            ignoreBeatmapHitsounds: true,
            outPoint: one!.inPoint + 2000,
          },
        ],
      });
      return line;
    },
    check: ({ value, sounds, index }) => {
      // Over the upper track's clip the choice is the upper track's, not the lower one's.
      const over = playClips(value).find((c) => c.id === 'over-clip')!;
      const inside = sounds.filter(
        (sound) => sound.time >= over.inPoint && sound.time < over.outPoint,
      );
      expect(inside.length).toBeGreaterThan(0);
      for (const sound of inside) {
        expect(keyOf(index.at(sound.time, 'play'))).toBe('builtin:arcade|ignore');
      }
    },
  },
  {
    name: 'a faster clock',
    facts: FAST,
    line: () => {
      const line = newTimeline(undefined, FAST);
      split(line, ['builtin:flat', true], ['builtin:neon', false]);
      return line;
    },
  },
];

describe('the playback screen hears what the export hears', () => {
  for (const { name, facts, line, check } of CASES) {
    it(`for ${name}`, () => {
      const value = line();
      const sounds = soundsOf(facts);
      const { schedule, heard, failed } = exported(value, facts, sounds);
      const index = gameSoundIndex(schedule, value, 1);
      let silent = 0;
      let audible = 0;
      sounds.forEach((sound, k) => {
        const mine = keyOf(index.at(sound.time, 'play'));
        const theirs = heard[k]!;
        if (mine === null) {
          expect([...theirs]).toEqual([]);
          silent++;
        } else {
          // Where several tracks are heard together, the playback screen takes one of them.
          expect(theirs.has(mine)).toBe(true);
          audible++;
        }
      });
      check?.({ value, sounds, heard, index });
      // The failsound is heard exactly where the export plays one.
      const fail = keyOf(index.at(FAILED.play.failTime!, 'fail'));
      if (fail === null) expect([...failed]).toEqual([]);
      else expect(failed.has(fail)).toBe(true);
      // Neither answer is vacuous across the set of cases: see the totals below.
      totals.silent += silent;
      totals.audible += audible;
      if (fail !== null) totals.failsounds++;
    });
  }

  const totals = { silent: 0, audible: 0, failsounds: 0 };

  it('has moments of both kinds and a failsound among the cases', () => {
    expect(totals.silent).toBeGreaterThan(0);
    expect(totals.audible).toBeGreaterThan(0);
    expect(totals.failsounds).toBeGreaterThan(0);
  });
});
