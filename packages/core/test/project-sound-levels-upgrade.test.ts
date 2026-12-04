/**
 * What upgrading a project that 0.2.x saved does to the levels of the game sound. Version 1 kept
 * the Music, Hitsounds and Effects levels on each sound track; version 2 keeps them on each game
 * sound clip. The sample (`fixtures/v0.2.2`, made by editing a new project of that version with
 * made-up data) has levels that are not 0 dB, the play's sound cut in two with the second part on
 * a track of its own, and a failure sound. The mix must sound as it did: what the audio schedule
 * says of each game sound is what the level of the track it was on said.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { dbGain } from '../src/edit/audio-levels.ts';
import { BUILTIN_STYLES, readLayoutPresetJson, upgradeStoredProject } from '../src/index.ts';
import { facts } from './edit-fixtures.ts';
import { schedule } from './edit-audio-fixtures.ts';
import type { AudioSchedule } from '../src/edit/audio-schedule.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';

// The sample is read from outside the types: the test looks at fields by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample file.
type Json = Record<string, any>;

const read = (name: string): Json =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/v0.2.2/${name}`, import.meta.url)), 'utf-8'),
  ) as Json;

const upgrade = (project: unknown): Json =>
  upgradeStoredProject(project, 1, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto: null,
  }) as Json;

const SAMPLE = 'project-game-sound-levels.json';
const tracksOf = (project: Json): Json[] => project.timeline.audio as Json[];
const clipOf = (project: Json, id: string): Json =>
  tracksOf(project)
    .flatMap((track) => track.clips as Json[])
    .find((clip) => clip.id === id)!;

describe('upgrading the levels of the game sound', () => {
  const stored = read(SAMPLE);
  const upgraded = upgrade(stored);

  it('starts from a sample with levels, a moved clip and a failure sound', () => {
    expect(tracksOf(stored).map((track) => track.id)).toEqual([
      'gameplay-audio',
      'game-2',
      'card-music',
    ]);
    expect(tracksOf(stored)[0]!.stems).toEqual({ musicDb: -6, hitsoundsDb: 3, effectsDb: -12 });
    expect(tracksOf(stored)[1]!.clips).toHaveLength(1);
    expect(clipOf(stored, 'fail-audio').part).toBe('fail');
  });

  it('gives each game sound clip the levels of the track it was on', () => {
    expect(clipOf(upgraded, 'gameplay-audio-1').stems).toEqual({
      musicDb: -6,
      hitsoundsDb: 3,
      effectsDb: -12,
    });
    // The failure sound is on the first track too.
    expect(clipOf(upgraded, 'fail-audio').stems).toEqual({
      musicDb: -6,
      hitsoundsDb: 3,
      effectsDb: -12,
    });
    // The clip that was moved to another track has that track's.
    expect(clipOf(upgraded, 'gameplay-audio-2').stems).toEqual({
      musicDb: 4.5,
      hitsoundsDb: -20,
      effectsDb: 9,
    });
  });

  it('leaves the tracks without levels and changes nothing else of them', () => {
    for (const [index, track] of tracksOf(upgraded).entries()) {
      expect(track).not.toHaveProperty('stems');
      const before = { ...tracksOf(stored)[index]! };
      delete before.stems;
      const after = {
        ...track,
        clips: (track.clips as Json[]).map((clip) => {
          // The hit sound choice is another step's (see the test of the skin step).
          const { stems: _stems, ignoreBeatmapHitsounds: _ignore, ...rest } = clip;
          return rest;
        }),
      };
      expect(after).toEqual(before);
    }
    // Only a game sound clip gets levels.
    expect(clipOf(upgraded, 'results-music')).not.toHaveProperty('stems');
  });

  it('gives each clip a copy: the levels of one clip are not those of another', () => {
    const first = clipOf(upgraded, 'gameplay-audio-1').stems as Json;
    const fail = clipOf(upgraded, 'fail-audio').stems as Json;
    expect(first).not.toBe(fail);
    first.musicDb = 0;
    expect(fail.musicDb).toBe(-6);
  });

  it('does not change the project that was read, and lets a project of version 2 through', () => {
    expect(tracksOf(stored)[0]).toHaveProperty('stems');
    expect(
      upgradeStoredProject(upgraded, 2, {
        styles: BUILTIN_STYLES,
        accent: CLASSIC_THEME.accent,
        auto: null,
      }),
    ).toBe(upgraded);
  });

  it('makes a valid time line', () => {
    const fresh = upgrade(read(SAMPLE));
    expect(editTimelineProblem(fresh.timeline, { looks: 'stored', assets: [] })).toBeNull();
  });

  it('keeps the mix: each game sound is as loud as the track it was on made it', () => {
    const play = facts({ start: -1000, end: 9000, failTime: 8000 });
    const mix = (project: Json): AudioSchedule =>
      schedule(project.timeline as EditTimeline, {}, play);
    const after = mix(upgrade(read(SAMPLE)));
    const stems = (id: string) =>
      Object.fromEntries(
        Object.entries(
          tracksOf(read(SAMPLE)).find((track) => track.id === id)!.stems as Record<string, number>,
        ).map(([key, db]) => [key, dbGain(db)]),
      );
    expect(after.gameplay.map((sound) => sound.clipId).sort()).toEqual([
      'fail-audio',
      'gameplay-audio-1',
      'gameplay-audio-2',
    ]);
    const byClip = new Map(after.gameplay.map((sound) => [sound.clipId, sound]));
    const levelsOf = (clipId: string) => {
      const { stems: level } = byClip.get(clipId)!;
      return {
        musicDb: level.music.constant,
        hitsoundsDb: level.hitsounds.constant,
        effectsDb: level.effects.constant,
      };
    };
    const gain = (id: string) => stems(id);
    expect(levelsOf('gameplay-audio-1')).toEqual(gain('gameplay-audio'));
    expect(levelsOf('fail-audio')).toEqual(gain('gameplay-audio'));
    expect(levelsOf('gameplay-audio-2')).toEqual(gain('game-2'));
    // The skin's failure sound is an effect: it follows the failure sound's effects level.
    const failsound = after.oneShots.find((shot) => shot.sample === 'failsound')!;
    const track = tracksOf(read(SAMPLE))[0]!;
    expect(failsound.level.constant).toBeCloseTo(dbGain(track.volumeDb) * dbGain(-12), 12);
  });

  it('leaves a track whose levels are not shaped as levels as it is, for the checks that follow', () => {
    const odd = read(SAMPLE);
    tracksOf(odd)[0]!.stems = 'loud';
    const result = upgrade(odd);
    // The hit sound choice is another step's: it is the only thing added to the clips.
    const track = structuredClone(tracksOf(result)[0]!);
    for (const clip of track.clips as Json[]) delete clip.ignoreBeatmapHitsounds;
    expect(track).toEqual(tracksOf(odd)[0]);
    expect(editTimelineProblem(result.timeline, { looks: 'stored', assets: [] })).toMatch(
      /timeline\.audio\[0\]/,
    );
    const sparse = read(SAMPLE);
    delete tracksOf(sparse)[0]!.stems;
    const kept = structuredClone(tracksOf(upgrade(sparse))[0]!);
    for (const clip of kept.clips as Json[]) delete clip.ignoreBeatmapHitsounds;
    expect(kept).toEqual(tracksOf(sparse)[0]);
  });
});

describe('a layout preset saved by 0.2.x with the levels on a sound track', () => {
  it('is read without them: its clips are not game sound, so none can take them', () => {
    const preset = read('layout-preset.json');
    preset.parts.tracks.audio.push({
      id: 'voice',
      kind: 'audio',
      name: 'Voice',
      group: null,
      locked: false,
      muted: false,
      volumeDb: -3,
      stems: { musicDb: -6, hitsoundsDb: 3, effectsDb: 1 },
      clips: [],
    });
    const result = readLayoutPresetJson(JSON.stringify(preset));
    if (!('layoutPreset' in result)) throw new Error(`not read: ${JSON.stringify(result)}`);
    const voice = result.layoutPreset.parts.tracks!.audio.find(
      (track) => 'kind' in track && track.id === 'voice',
    )!;
    expect(voice).toMatchObject({ volumeDb: -3, muted: false });
    expect(voice).not.toHaveProperty('stems');
  });
});
