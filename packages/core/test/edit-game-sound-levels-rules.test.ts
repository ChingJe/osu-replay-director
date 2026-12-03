/**
 * How the mix rules and the levels of game sound clips meet: a new time line copies the rules'
 * levels into each game sound clip, applying the rules copies them again into the clips of the
 * gameplay audio track (and only those), the rules read back the first game sound clip's, and a
 * layout preset saves no levels on a sound track.
 */
import { describe, expect, it } from 'vitest';
import { applyTimelineRules, timelineRulesOf } from '../src/edit/apply-rules.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline, GameplayAudioClip } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { DEFAULT_PRESET_TRACKS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinSceneChoices } from '../src/scenes/scene-styles.ts';
import { facts, FACTS } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';

const FAILED = facts({ end: 31_000, failTime: 31_000 });
const LEVELS = { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 };
const ZERO = { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 };

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const value = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(value);
  return value;
}

const build = (rule: TimelineRules = rules(), play = FAILED): EditTimeline =>
  buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: rule,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: play,
  });

/** The game sound clips of a track. */
function gameSounds(timeline: EditTimeline, trackId: string): GameplayAudioClip[] {
  const track = timeline.audio.find((entry) => entry.id === trackId)!;
  return track.clips.filter((clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio');
}

describe('applying the mix rules to game sound clips', () => {
  it('writes the rules’ levels into every game sound clip of the gameplay audio track', () => {
    const result = applyTimelineRules(
      build(),
      rules((r) => (r.mix.gameplay.stems = { ...LEVELS })),
      CTX,
    );
    if (!result.ok) throw new Error(result.reason);
    const clips = gameSounds(result.timeline, 'gameplay-audio');
    expect(clips.map((clip) => clip.part)).toEqual(['play', 'fail']);
    for (const clip of clips) expect(clip.stems).toEqual(LEVELS);
    // A copy for each clip, not one object they share, and none shared with the rules.
    expect(clips[0]!.stems).not.toBe(clips[1]!.stems);
  });

  it('leaves a game sound clip that is on another track as it is', () => {
    const base = build();
    const moved = applyEdit(base, { op: 'addTrack', kind: 'audio', index: 2, group: null }, CTX);
    if (!moved.ok) throw new Error(moved.reason);
    const spare = moved.select![0]!;
    const shifted = applyEdit(
      moved.timeline,
      { op: 'move', clips: ['fail-audio'], delta: 0, toTrack: spare, alone: true },
      CTX,
    );
    if (!shifted.ok) throw new Error(shifted.reason);
    const own = applyEdit(
      shifted.timeline,
      { op: 'setStems', clips: ['fail-audio'], key: 'musicDb', mode: 'set', value: -20 },
      CTX,
    );
    if (!own.ok) throw new Error(own.reason);
    const result = applyTimelineRules(
      own.timeline,
      rules((r) => (r.mix.gameplay.stems = { ...LEVELS })),
      CTX,
    );
    if (!result.ok) throw new Error(result.reason);
    expect(gameSounds(result.timeline, 'gameplay-audio')[0]!.stems).toEqual(LEVELS);
    expect(gameSounds(result.timeline, spare)[0]!.stems).toEqual({ ...ZERO, musicDb: -20 });
  });
});

describe('the rules a time line comes to', () => {
  it('read the levels of the first game sound clip', () => {
    const timeline = build(rules((r) => (r.mix.gameplay.stems = { ...LEVELS })));
    expect(timelineRulesOf(timeline, rules()).mix.gameplay.stems).toEqual(LEVELS);
    // Another clip's levels do not count: the play's sound comes first.
    const edited = applyEdit(
      timeline,
      { op: 'setStems', clips: ['fail-audio'], key: 'musicDb', mode: 'set', value: 3 },
      CTX,
    );
    if (!edited.ok) throw new Error(edited.reason);
    expect(timelineRulesOf(edited.timeline, rules()).mix.gameplay.stems).toEqual(LEVELS);
    const first = applyEdit(
      edited.timeline,
      { op: 'setStems', clips: ['gameplay-audio-1'], key: 'hitsoundsDb', mode: 'set', value: 7 },
      CTX,
    );
    if (!first.ok) throw new Error(first.reason);
    expect(timelineRulesOf(first.timeline, rules()).mix.gameplay.stems).toEqual({
      ...LEVELS,
      hitsoundsDb: 7,
    });
  });

  it('keep the rules’ own levels for a time line without game sound', () => {
    const timeline = build(rules(), FACTS);
    for (const track of timeline.audio) {
      track.clips = track.clips.filter((clip) => clip.kind !== 'gameplayAudio');
    }
    const base = rules((r) => (r.mix.gameplay.stems = { ...LEVELS }));
    expect(timelineRulesOf(timeline, base).mix.gameplay.stems).toEqual(LEVELS);
  });
});

describe('saving the sound tracks in a layout preset', () => {
  it('saves a sound track without levels', () => {
    const base = build();
    const added = applyEdit(base, { op: 'addTrack', kind: 'audio', index: 2, group: null }, CTX);
    if (!added.ok) throw new Error(added.reason);
    const spare = added.select![0]!;
    const saved = layoutPresetTracksOf(added.timeline, 20);
    const track = saved.audio.find((entry) => 'kind' in entry && entry.id === spare);
    expect(track).toBeDefined();
    expect(track).not.toHaveProperty('stems');
  });
});
