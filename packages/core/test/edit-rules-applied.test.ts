/**
 * What the rules of a layout preset give a time line that exists (`withFailureStyleAndMix`): the
 * failure effect's style and the mix, and nothing that moves, resizes, adds, removes, enables or
 * disables a clip, or touches a transition or a fade.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { withFailureStyleAndMix } from '../src/edit/apply-rules.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { AudioClip, EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { builtinSceneChoices } from '../src/scenes/scene-styles.ts';
import { facts } from './edit-fixtures.ts';
import { problemOf } from './edit-ops-fixtures.ts';

const FAILED = facts({ end: 31_000, failTime: 31_000 });

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const value = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(value);
  return value;
}

/** A time line of a failed play with music under every card. */
function build(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: rules((r) => (r.intro.music = 'preview')),
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FAILED,
  });
}

/** Rules that differ from the defaults in everything a time line could take from them. */
const OTHER = rules((r) => {
  r.intro.playerCard = { enabled: false, duration: 2000 };
  r.intro.beatmapCard = { enabled: true, duration: 8000 };
  r.outro.results = { enabled: true, duration: 12_000 };
  r.intro.music = 'none';
  r.outro.music = 'none';
  r.failure = { style: 'freeze', effectMs: 2500, out: null };
  r.transitions.intro = { in: null, out: { kind: 'dipToBlack', durationMs: 900 } };
  r.transitions.results = { in: null, out: { kind: 'crossDissolve', durationMs: 300 } };
  r.mix.gameplay = { volumeDb: -3, stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 } };
  r.mix.cardMusic.volumeDb = -9;
  r.mix.master = { volumeDb: -1, normalize: false, targetLufs: -16 };
});

/** Where every clip is and whether it is on: what a layout preset's rules must not change. */
function places(timeline: EditTimeline): unknown[] {
  return [...timeline.video, ...timeline.audio].map((track) => [
    track.id,
    (track.clips as (VideoClip | AudioClip)[]).map((clip) => ({
      id: clip.id,
      start: clip.start,
      disabled: clip.disabled,
      duration: 'duration' in clip ? clip.duration : null,
      inPoint: 'inPoint' in clip ? clip.inPoint : null,
      outPoint: 'outPoint' in clip ? clip.outPoint : null,
      fadeInMs: clip.fadeInMs,
      fadeOutMs: clip.fadeOutMs,
    })),
  ]);
}

describe('the rules of a layout preset on a time line that exists', () => {
  it('leave every clip where it is, as long as it is, on or off as it is', () => {
    const before = build();
    const after = withFailureStyleAndMix(before, OTHER);
    expect(places(after)).toEqual(places(before));
    expect(after.links).toEqual(before.links);
    expect(problemOf(after)).toBeNull();
  });

  it('leave every transition and the fades of the cards’ songs', () => {
    const before = build();
    const after = withFailureStyleAndMix(before, OTHER);
    expect(after.video.map((track) => track.transitions)).toEqual(
      before.video.map((track) => track.transitions),
    );
    const songs = (timeline: EditTimeline) =>
      timeline.audio
        .flatMap((track) => track.clips)
        .filter((clip) => clip.kind === 'song')
        .map((clip) => [clip.id, clip.fadeInMs, clip.fadeOutMs]);
    expect(songs(before).length).toBeGreaterThan(0);
    expect(songs(after)).toEqual(songs(before));
  });

  it('give the failure effect the style, both faders, every game sound clip’s stems and the master', () => {
    const after = withFailureStyleAndMix(build(), OTHER);
    const fail = after.video.flatMap((track) => track.clips).filter((clip) => clip.kind === 'fail');
    expect(fail.map((clip) => clip.style)).toEqual(['freeze']);
    const fader = (id: string) => after.audio.find((track) => track.id === id)!.volumeDb;
    expect(fader('gameplay-audio')).toBe(-3);
    expect(fader('card-music')).toBe(-9);
    const sounds = after.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    expect(sounds.map((clip) => clip.part)).toEqual(['play', 'fail']);
    for (const clip of sounds) expect(clip.stems).toEqual(OTHER.mix.gameplay.stems);
    expect(after.master).toEqual(OTHER.mix.master);
  });

  it('change nothing but those, and not the time line given', () => {
    const before = build();
    const copy = structuredClone(before);
    const after = withFailureStyleAndMix(before, OTHER);
    expect(before).toEqual(copy);
    // Put back what the rules gave: the rest is untouched.
    const back = withFailureStyleAndMix(after, rules());
    expect(back).toEqual(before);
  });
});
