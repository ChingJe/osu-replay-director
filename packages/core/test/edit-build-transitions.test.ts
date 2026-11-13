import { describe, expect, it } from 'vitest';
import { applyTimelineRules, timelineRulesOf } from '../src/edit/apply-rules.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline, VideoTrack } from '../src/edit/edit-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { layoutPresetTracksOf, savableTree } from '../src/edit/preset-tracks-save.ts';
import { facts, FACTS, fullSelection, layoutWithMedia } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const value = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(value);
  return value;
}

function build(rule: TimelineRules = rules(), play = FACTS): EditTimeline {
  return buildEditTimeline({ rules: rule, layout: layoutWithMedia(), tracks: null, facts: play });
}

function track(timeline: EditTimeline, id: string): VideoTrack {
  return timeline.video.find((entry) => entry.id === id)!;
}

describe('the transitions of a new time line', () => {
  it('puts the rules’ transitions on the cards: dip in, dissolve out, dissolve in, dip out', () => {
    const cards = track(build(), 'cards').transitions;
    expect(cards.map((t) => [t.kind, t.durationMs, t.at])).toEqual([
      ['dipToBlack', 500, { edge: 'start', clip: 'player-card' }],
      ['crossDissolve', 1000, { edge: 'end', clip: 'beatmap-card' }],
      ['crossDissolve', 1000, { edge: 'start', clip: 'results' }],
      ['dipToBlack', 1000, { edge: 'end', clip: 'results' }],
    ]);
  });

  it('changes the background with the cards: the join at the play follows the card’s fade out', () => {
    const background = track(build(), 'background').transitions;
    expect(background.map((t) => [t.kind, t.durationMs, t.at])).toEqual([
      [
        'crossDissolve',
        1000,
        {
          edge: 'join',
          left: 'background-beatmap-card',
          right: 'background-gameplay',
          align: 'end',
        },
      ],
      [
        'crossDissolve',
        1000,
        { edge: 'join', left: 'background-gameplay', right: 'background-results', align: 'start' },
      ],
    ]);
  });

  it('puts none between the intro cards, and none where the rules give none', () => {
    const none = rules((r) => {
      r.transitions.intro = { in: null, out: null };
      r.transitions.results.out = null;
      r.failure.out = null;
    });
    const built = build(none);
    expect(track(built, 'cards').transitions.map((t) => t.at)).toEqual([
      { edge: 'start', clip: 'results' },
    ]);
    // The background joins only change with a card transition that is there.
    expect(track(built, 'background').transitions.map((t) => t.at.edge)).toEqual(['join']);
  });

  it('puts both ends of one intro card on that card', () => {
    const one = rules((r) => (r.intro.beatmapCard.enabled = false));
    expect(
      track(build(one), 'cards')
        .transitions.slice(0, 2)
        .map((t) => t.at),
    ).toEqual([
      { edge: 'start', clip: 'player-card' },
      { edge: 'end', clip: 'player-card' },
    ]);
  });

  it('ends the failure effect with its dissolve', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const playfield = track(build(rules(), failed), 'playfield');
    expect(playfield.transitions.map((t) => [t.kind, t.durationMs, t.at])).toEqual([
      ['crossDissolve', 500, { edge: 'end', clip: 'fail' }],
    ]);
  });

  it('reads the transitions back, and brings them back when the rules are applied', () => {
    const built = build();
    expect(
      timelineRulesOf(
        built,
        rules((r) => (r.transitions.intro.in = null)),
      ),
    ).toEqual(rules());
    const wanted = rules((r) => {
      r.transitions.intro.in = { kind: 'crossDissolve', durationMs: 700 };
      r.transitions.results.out = null;
    });
    const result = applyTimelineRules(built, layoutWithMedia(), wanted, CTX);
    if (!result.ok) throw new Error(result.reason);
    expect(timelineRulesOf(result.timeline, rules()).transitions).toEqual(wanted.transitions);
    // The input is not changed.
    expect(track(built, 'cards').transitions).toHaveLength(4);
    // Applying the defaults again gives the time line back.
    const again = applyTimelineRules(result.timeline, layoutWithMedia(), rules(), CTX);
    if (!again.ok) throw new Error(again.reason);
    expect(JSON.stringify(again.timeline)).toBe(JSON.stringify(built));
  });
});

describe('the songs’ fades follow the transitions when the rules are applied', () => {
  const song = (timeline: EditTimeline, id: string) =>
    timeline.audio.flatMap((t) => t.clips).find((clip) => clip.id === id)!;

  it('gives the results song the new transition lengths, as a build with them would', () => {
    const music = (r: TimelineRules) => {
      r.intro.music = 'preview';
      r.outro.music = 'continue';
    };
    const built = build(rules(music));
    expect(song(built, 'results-music')).toMatchObject({ fadeInMs: 1000, fadeOutMs: 1000 });
    const wanted = rules((r) => {
      music(r);
      r.transitions.results.in = { kind: 'crossDissolve', durationMs: 2000 };
      r.transitions.results.out = null;
      r.transitions.intro.in = { kind: 'dipToBlack', durationMs: 300 };
      r.transitions.intro.out = { kind: 'crossDissolve', durationMs: 600 };
    });
    const result = applyTimelineRules(built, layoutWithMedia(), wanted, CTX);
    if (!result.ok) throw new Error(result.reason);
    expect(song(result.timeline, 'results-music')).toMatchObject({ fadeInMs: 2000, fadeOutMs: 0 });
    // The first intro card's song fades in, the last one's out.
    expect(song(result.timeline, 'player-card-music')).toMatchObject({
      fadeInMs: 300,
      fadeOutMs: 0,
    });
    expect(song(result.timeline, 'beatmap-card-music')).toMatchObject({
      fadeInMs: 0,
      fadeOutMs: 600,
    });
    // The same as a new time line built with those rules.
    const fresh = build(wanted);
    for (const id of ['results-music', 'player-card-music', 'beatmap-card-music']) {
      const { fadeInMs, fadeOutMs } = song(fresh, id);
      expect(song(result.timeline, id)).toMatchObject({ fadeInMs, fadeOutMs });
    }
  });
});

describe('transitions in a layout preset’s tracks', () => {
  it('saves the transitions between saved clips and lays them on the clips of another play', () => {
    const base = build();
    // Two touching text clips on a track of their own, with a dissolve on the cut and a dip on the first start.
    const layout = layoutWithMedia();
    const clip = (id: string, start: number) => ({
      id,
      kind: 'element' as const,
      start,
      disabled: false,
      name: null,
      fadeInMs: 0,
      fadeOutMs: 0,
      elementId: 'custom-text',
      duration: 4000,
      replay: null,
      media: { inPoint: 0 },
      transform: base.video[0]!.clips[0]!.transform,
    });
    const timeline = structuredClone(base);
    timeline.video.push({
      id: 'titles',
      kind: 'video',
      name: 'Titles',
      group: null,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      clips: [clip('t1', 0), clip('t2', 4000)],
      transitions: [
        { id: 'x1', kind: 'dipToBlack', durationMs: 500, at: { edge: 'start', clip: 't1' } },
        {
          id: 'x2',
          kind: 'crossDissolve',
          durationMs: 1000,
          at: { edge: 'join', left: 't1', right: 't2', align: 'center' },
        },
      ],
    });
    const saved = layoutPresetTracksOf({
      timeline,
      layout,
      selection: fullSelection(savableTree(timeline, layout)),
      keepKeyframes: true,
      context: CTX,
    });
    if (!saved.ok) throw new Error(saved.reason);
    const savedTrack = saved.tracks.video.find(
      (entry) => 'clips' in entry && entry.id === 'titles',
    );
    if (savedTrack === undefined || !('transitions' in savedTrack)) throw new Error('no track');
    expect(savedTrack.transitions.map((t) => t.id)).toEqual(['x1', 'x2']);
    // On another play the transitions are on the clips that were laid there.
    const other = buildEditTimeline({
      rules: rules(),
      layout,
      tracks: saved.tracks,
      facts: facts({ end: 41_000 }),
    });
    const titles = track(other, 'titles');
    expect(titles.clips.map((c) => c.id)).toEqual(['t1', 't2']);
    expect(titles.transitions.map((t) => [t.kind, t.at.edge])).toEqual([
      ['dipToBlack', 'start'],
      ['crossDissolve', 'join'],
    ]);
  });

  it('drops a saved transition whose clip is not saved, or that no longer joins', () => {
    const base = build();
    const layout = layoutWithMedia();
    const timeline = structuredClone(base);
    const titles = structuredClone(track(base, 'cards'));
    titles.id = 'titles';
    titles.name = 'Titles';
    timeline.video.push(titles);
    // Cards cannot be saved as clips of a track: only the element clips go; so a transition
    // between non-saved clips is left out.
    const saved = layoutPresetTracksOf({
      timeline,
      layout,
      selection: fullSelection(savableTree(timeline, layout)),
      keepKeyframes: true,
      context: CTX,
    });
    if (!saved.ok) throw new Error(saved.reason);
    for (const entry of saved.tracks.video) {
      if ('clips' in entry) expect(entry.transitions).toEqual([]);
    }
  });
});
