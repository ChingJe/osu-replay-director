import { describe, expect, it } from 'vitest';
import { timelineRulesOf, withRulesMix } from '../src/edit/apply-rules.ts';
import type { EditTimeline, GameStems } from '../src/edit/edit-timeline.ts';
import {
  DEFAULT_PLAYFIELD_LOOK,
  gameSoundClipsOf,
  newPlayfieldSeed,
  playfieldClipsOf,
  withPlayfieldSeed,
} from '../src/edit/playfield-look.ts';
import type { PlayfieldSeed } from '../src/edit/playfield-look.ts';
import { playOf } from '../src/edit/plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { facts } from './edit-fixtures.ts';
import { projectOf } from './project-fixtures.ts';
import { newVideo } from './two-plays-fixtures.ts';

const FAILED = facts({ end: 30_000, failTime: 30_000 });
const FIRST: GameStems = { musicDb: -3, hitsoundsDb: -4, effectsDb: -5 };
const SECOND: GameStems = { musicDb: -30, hitsoundsDb: -6, effectsDb: 1 };
const MIX: TimelineRules['mix'] = {
  ...DEFAULT_TIMELINE_RULES.mix,
  gameplay: { volumeDb: -1, stems: FIRST },
  others: [{ play: 2, volumeDb: -9, stems: SECOND }],
};
const RULES: TimelineRules = { ...structuredClone(DEFAULT_TIMELINE_RULES), mix: MIX };

const faders = (timeline: EditTimeline) =>
  Object.fromEntries(timeline.audio.map(({ id, volumeDb }) => [id, volumeDb]));
const stemsOf = (timeline: EditTimeline, play: number) =>
  gameSoundClipsOf(timeline)
    .filter((clip) => playOf(clip) === play)
    .map(({ stems }) => stems);

describe('the sound of two plays in a layout preset', () => {
  it('is given to each play, its failure too, and read back', () => {
    const plain = newVideo(FAILED, FAILED);
    const mixed = withRulesMix(plain, RULES);
    expect(faders(mixed)).toMatchObject({ 'gameplay-audio': -1, 'gameplay-audio-of-2': -9 });
    expect(stemsOf(mixed, 1)).toEqual([FIRST, FIRST]);
    expect(stemsOf(mixed, 2)).toEqual([SECOND, SECOND]);
    expect(timelineRulesOf(mixed, DEFAULT_TIMELINE_RULES, false).mix).toEqual(MIX);
    expect(newVideo(FAILED, FAILED, { rules: RULES })).toEqual(mixed);
  });

  it('has the fader of a play on the track of its failure as well', () => {
    const passed = facts({});
    const plain = newVideo(FAILED, passed);
    expect(Object.keys(faders(plain))).toContain('gameplay-audio-fail');
    expect(faders(withRulesMix(plain, RULES))).toMatchObject({
      'gameplay-audio': -1,
      'gameplay-audio-fail': -1,
      'gameplay-audio-of-2': -9,
    });
  });

  it('is what a new video has where rules say nothing of a second play', () => {
    const { mix } = timelineRulesOf(newVideo(FAILED, FAILED), DEFAULT_TIMELINE_RULES, false);
    expect(mix.others).toEqual([
      { play: 2, volumeDb: 0, stems: { musicDb: -60, hitsoundsDb: -60, effectsDb: 0 } },
    ]);
    const plain = newVideo(FAILED, FAILED);
    expect(stemsOf(withRulesMix(plain, DEFAULT_TIMELINE_RULES), 2)).toEqual(stemsOf(plain, 2));
  });

  it('is of one play in the rules of a video of one', () => {
    expect(timelineRulesOf(projectOf(), RULES, false).mix).not.toHaveProperty('others');
  });
});

describe('the skins of two plays', () => {
  const seedOf = (skinId: string, ignoreBeatmapHitsounds: boolean): PlayfieldSeed => ({
    look: { ...DEFAULT_PLAYFIELD_LOOK, skinId },
    ignoreBeatmapHitsounds,
  });
  const ONE = seedOf('one', false);
  const TWO = seedOf('two', true);

  it('are given to each play and read back', () => {
    const plain = newVideo(FAILED, FAILED);
    const made = withPlayfieldSeed(withPlayfieldSeed(plain, ONE, 1), TWO, 2);
    expect(newPlayfieldSeed(made, ONE, 1)).toEqual(ONE);
    expect(newPlayfieldSeed(made, ONE, 2)).toEqual(TWO);
    expect(playfieldClipsOf(made).map(({ look }) => look.skinId)).toEqual(['one', 'two']);
    expect(
      gameSoundClipsOf(made).map((clip) => [
        playOf(clip),
        clip.skinId,
        clip.ignoreBeatmapHitsounds,
      ]),
    ).toEqual([
      [1, 'one', false],
      [1, 'one', false],
      [2, 'two', true],
      [2, 'two', true],
    ]);
    expect(newVideo(FAILED, FAILED, { seed: ONE, secondSeed: TWO })).toEqual(made);
  });
});
