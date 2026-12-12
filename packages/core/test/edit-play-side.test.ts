import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { timelineRulesOf } from '../src/edit/apply-rules.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { EditTimeline, VideoTrack } from '../src/edit/edit-timeline.ts';
import { withPlaySideOnTracks } from '../src/edit/play-side.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { cardSongFades } from '../src/edit/rule-transitions.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { levelAt, schedule } from './edit-audio-fixtures.ts';
import { element, facts, FACTS } from './edit-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const value = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(value);
  return value;
}

function build(rule: TimelineRules = rules(), play = FACTS): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: rule,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: play,
  });
}

const FAILED = facts({ end: 31_000, failTime: 31_000 });

/** The tracks that show the play: every video track but the background and the cards. */
function playTracks(timeline: EditTimeline): VideoTrack[] {
  return timeline.video.filter((track) => !['background', 'cards'].includes(track.id));
}

/** What the transitions of the play-side tracks are, as `<clip>:<edge> <kind> <ms>`. */
function followers(timeline: EditTimeline): string[] {
  return playTracks(timeline)
    .flatMap((track) => track.transitions)
    .filter((t) => t.at.edge !== 'join')
    .flatMap((t) =>
      t.at.edge === 'join' ? [] : [`${t.at.clip}:${t.at.edge} ${t.kind} ${t.durationMs}`],
    );
}

/** The default lengths of the card fades the play follows (the intro card's out, the results card's in). */
const START_MS = DEFAULT_TIMELINE_RULES.transitions.intro.out!.durationMs;
const END_MS = DEFAULT_TIMELINE_RULES.transitions.results.in!.durationMs;

const audioOf = (timeline: EditTimeline) =>
  timeline.audio.flatMap((track) => track.clips).find((clip) => clip.id === 'gameplay-audio-1')!;

describe('the play follows the cards’ transitions', () => {
  it('fades the playfield and every element that starts or ends with the play, as the cards do', () => {
    const built = build();
    const play = timelineStructure(built).gameplay!;
    const shown = playTracks(built).flatMap((track) => track.clips);
    const starts = shown.filter((clip) => Math.abs(clip.start - play.start) < 1e-6);
    const ends = shown.filter((clip) => Math.abs(clipEnd(clip, 1) - play.playEnd) < 1e-6);
    // The playfield and the elements of the default look start and end with the play.
    expect(starts.length).toBeGreaterThan(10);
    const listed = followers(built);
    for (const clip of starts)
      expect(listed).toContain(`${clip.id}:start crossDissolve ${START_MS}`);
    for (const clip of ends) expect(listed).toContain(`${clip.id}:end crossDissolve ${END_MS}`);
    expect(listed).toHaveLength(starts.length + ends.length);
    // Each is one transition on the clip's own track, with an id of its own.
    const ids = built.video.flatMap((track) => track.transitions.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is a dissolve of the card’s length, whatever kind the card has', () => {
    const dip = build(
      rules((r) => {
        r.transitions.intro.out = { kind: 'dipToBlack', durationMs: 700 };
        r.transitions.results.in = { kind: 'dipToBlack', durationMs: 400 };
      }),
    );
    const listed = followers(dip);
    expect(listed).toContain('playfield-1:start crossDissolve 700');
    expect(listed).toContain('playfield-1:end crossDissolve 400');
    expect(listed.some((entry) => entry.includes('dipToBlack'))).toBe(false);
  });

  it('puts none at the start where the intro card has no fade out, none at the end where the results have no fade in', () => {
    const withoutStart = followers(build(rules((r) => (r.transitions.intro.out = null))));
    expect(withoutStart.filter((entry) => entry.includes(':start'))).toEqual([]);
    expect(withoutStart.filter((entry) => entry.includes(':end')).length).toBeGreaterThan(10);
    const withoutEnd = followers(build(rules((r) => (r.transitions.results.in = null))));
    expect(withoutEnd.filter((entry) => entry.includes(':end'))).toEqual([]);
    expect(withoutEnd.filter((entry) => entry.includes(':start')).length).toBeGreaterThan(10);
  });

  it('puts none where the card is off', () => {
    const noIntro = build(
      rules((r) => {
        r.intro.playerCard.enabled = false;
        r.intro.beatmapCard.enabled = false;
      }),
    );
    expect(followers(noIntro).filter((entry) => entry.includes(':start'))).toEqual([]);
    const noResults = build(rules((r) => (r.outro.results.enabled = false)));
    expect(followers(noResults).filter((entry) => entry.includes(':end'))).toEqual([]);
  });

  it('puts no fade at the end of a play that failed: the failure effect follows it', () => {
    const failed = build(rules(), FAILED);
    const listed = followers(failed);
    expect(listed.filter((entry) => entry.includes(':end'))).toEqual([
      // The failure effect's own dissolve, which the rules put there before.
      'fail:end crossDissolve 500',
    ]);
    expect(listed).toContain(`playfield-1:start crossDissolve ${START_MS}`);
  });

  it('leaves what is not the play’s picture alone: a picture, an element elsewhere in time', () => {
    const built = build();
    const play = timelineStructure(built).gameplay!;
    const base = built.video.find((track) => track.id === 'playfield')!.clips[0]!;
    const track: VideoTrack = {
      id: 'logo',
      kind: 'video',
      name: 'Logo',
      group: null,
      locked: false,
      disabled: false,
      clips: [
        element('logo-1', 'image', play.start, 4000, { transform: base.transform }),
        element('late-1', 'text', play.start + 5000, play.playEnd - play.start - 5000, {
          replay: { inPoint: 0 },
          transform: base.transform,
        }),
      ],
      transitions: [],
    };
    const timeline = structuredClone(built);
    timeline.video.push(track);
    const result = withPlaySideOnTracks(timeline, new Set(['logo']));
    const added = result.video.find((entry) => entry.id === 'logo')!;
    // The picture reads nothing of the play; the other starts later: neither gets the start fade.
    expect(added.transitions.map((t) => t.at)).toEqual([{ edge: 'end', clip: 'late-1' }]);
  });

  it('is not read back into the rules, and not saved in a layout preset’s tracks', () => {
    const built = structuredClone(build());
    for (const track of playTracks(built)) {
      for (const transition of track.transitions) transition.durationMs = 321;
    }
    expect(timelineRulesOf(built, rules(), false)).toEqual(rules());
    const saved = layoutPresetTracksOf(built, CTX.frameMs);
    for (const entry of saved.video) {
      if ('clips' in entry && entry.id !== 'titles')
        expect(entry.transitions, entry.id).toEqual([]);
    }
  });
});

describe('the play’s fades on the tracks a layout preset adds to a time line', () => {
  /** `timeline` without the fades of the track `id`, as a track just added has none. */
  function bare(timeline: EditTimeline, id: string): EditTimeline {
    const copy = structuredClone(timeline);
    copy.video.find((track) => track.id === id)!.transitions = [];
    return copy;
  }
  const fadesOf = (timeline: EditTimeline, id: string) =>
    timeline.video
      .find((track) => track.id === id)!
      .transitions.map((t) => [t.kind, t.durationMs, t.at.edge]);

  it('are written on those tracks only, by the transitions the cards have now', () => {
    const built = build();
    // The user made the intro card's fade out longer and took the results card's fade in away.
    const cards = built.video.find((track) => track.id === 'cards')!;
    const out = cards.transitions.find((t) => t.at.edge === 'end' && t.at.clip === 'beatmap-card')!;
    const into = cards.transitions.find((t) => t.at.edge === 'start' && t.at.clip === 'results')!;
    let edited = ok(built, { op: 'setTransition', transition: out.id, patch: { durationMs: 900 } });
    edited = ok(edited.timeline, { op: 'removeTransition', transition: into.id });
    const before = bare(edited.timeline, 'pp');
    const result = withPlaySideOnTracks(before, new Set(['pp']));
    expect(fadesOf(result, 'pp')).toEqual([['crossDissolve', 900, 'start']]);
    // Every other track is as it was: the fades it had are the user's.
    for (const track of before.video) {
      if (track.id === 'pp') continue;
      expect(result.video.find((entry) => entry.id === track.id)).toEqual(track);
    }
    expect(result.audio).toEqual(before.audio);
  });

  it('leave the fades the user changed on the tracks that were there, and the sound’s fade', () => {
    const built = structuredClone(build());
    const playfield = built.video.find((track) => track.id === 'playfield')!;
    playfield.transitions.find((t) => t.at.edge === 'start')!.durationMs = 1234;
    audioOf(built).fadeInMs = 77;
    const result = withPlaySideOnTracks(bare(built, 'pp'), new Set(['pp']));
    expect(fadesOf(result, 'playfield')).toEqual(fadesOf(built, 'playfield'));
    expect(audioOf(result)).toMatchObject({ fadeInMs: 77 });
    expect(fadesOf(result, 'pp')).toEqual([
      ['crossDissolve', START_MS, 'start'],
      ['crossDissolve', END_MS, 'end'],
    ]);
  });

  it('are none where the card is disabled, and none at the end of a play that failed', () => {
    const off = ok(build(), {
      op: 'setEnabled',
      clips: ['beatmap-card', 'player-card'],
      enabled: false,
      alone: false,
    });
    const result = withPlaySideOnTracks(bare(off.timeline, 'pp'), new Set(['pp']));
    expect(fadesOf(result, 'pp')).toEqual([['crossDissolve', END_MS, 'end']]);
    const failed = withPlaySideOnTracks(bare(build(rules(), FAILED), 'pp'), new Set(['pp']));
    expect(fadesOf(failed, 'pp')).toEqual([['crossDissolve', START_MS, 'start']]);
  });

  it('give back the time line a new project has, and do not change the one given', () => {
    const built = build();
    const before = bare(built, 'pp');
    const copy = structuredClone(before);
    const result = withPlaySideOnTracks(before, new Set(['pp']));
    expect(before).toEqual(copy);
    expect(result).toEqual(built);
    // Nothing to write: the time line itself.
    expect(withPlaySideOnTracks(before, new Set())).toBe(before);
  });
});

describe('the play’s sound rises with the card before it', () => {
  it('fades in over the intro card’s fade out', () => {
    expect(audioOf(build())).toMatchObject({ fadeInMs: START_MS, fadeOutMs: 0 });
    const shorter = rules(
      (r) => (r.transitions.intro.out = { kind: 'dipToBlack', durationMs: 450 }),
    );
    expect(audioOf(build(shorter))).toMatchObject({ fadeInMs: 450 });
  });

  it('does not rise where the card has no fade out or is off', () => {
    expect(audioOf(build(rules((r) => (r.transitions.intro.out = null))))).toMatchObject({
      fadeInMs: 0,
    });
    const off = rules((r) => {
      r.intro.playerCard.enabled = false;
      r.intro.beatmapCard.enabled = false;
    });
    expect(audioOf(build(off))).toMatchObject({ fadeInMs: 0 });
  });

  it('is the play’s sound, as heard: it rises over that long from the start of the play', () => {
    const sound = schedule(build(), {}, FACTS).gameplay.find(
      (s) => s.clipId === 'gameplay-audio-1',
    )!;
    expect(levelAt(sound.level, sound.at)).toBe(0);
    expect(levelAt(sound.level, sound.at + START_MS / 2)).toBeCloseTo(0.5, 2);
    expect(levelAt(sound.level, sound.at + START_MS)).toBe(1);
  });
});

describe('the results song carries on from the play', () => {
  it('has no fade in when it continues the play’s music, and falls over the card’s fade out', () => {
    const transitions = DEFAULT_TIMELINE_RULES.transitions;
    expect(
      cardSongFades('results', { first: false, last: false }, transitions, 'continue'),
    ).toEqual({
      fadeInMs: 0,
      fadeOutMs: 1000,
    });
    // Without the rule's `continue` it rises with the card as before.
    expect(cardSongFades('results', { first: false, last: false }, transitions, 'none')).toEqual({
      fadeInMs: END_MS,
      fadeOutMs: 1000,
    });
  });

  it('leaves no dip where the play’s sound ends and the song goes on: no ramp at the end of the play', () => {
    const built = build();
    const sounds = schedule(built, {}, FACTS);
    const play = sounds.gameplay.find((s) => s.clipId === 'gameplay-audio-1')!;
    const song = sounds.songs.find((s) => s.clipId === 'results-music')!;
    const end = play.at + play.duration;
    expect(song.at).toBeCloseTo(end, 6);
    // The song starts at full level and the play's sound is at full level to its last moment.
    expect(levelAt(song.level, song.at)).toBe(1);
    expect(levelAt(play.level, end - 1)).toBe(1);
    expect(levelAt(play.level, end - 15)).toBe(1);
  });

  it('keeps the short ramp at the end of the play when the song fades in (a time line from before)', () => {
    const old = structuredClone(build());
    const song = old.audio.flatMap((track) => track.clips).find((c) => c.id === 'results-music')!;
    song.fadeInMs = 1000;
    const sounds = schedule(old, {}, FACTS);
    const play = sounds.gameplay.find((s) => s.clipId === 'gameplay-audio-1')!;
    expect(levelAt(play.level, play.at + play.duration - 1)).toBeLessThan(0.2);
  });

  it('keeps the ramp at the end of a play whose song does not go on from it', () => {
    const away = structuredClone(build());
    const song = away.audio.flatMap((track) => track.clips).find((c) => c.id === 'results-music');
    if (song?.kind !== 'song') throw new Error('no song');
    song.inPoint += 5000;
    const play = schedule(away, {}, FACTS).gameplay.find((s) => s.clipId === 'gameplay-audio-1')!;
    expect(levelAt(play.level, play.at + play.duration - 1)).toBeLessThan(0.2);
  });
});
