/** Another opponent after the user cut the picture of a play: where the song, the results and the black are. */
import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { withOpponent } from '../src/edit/change-opponent.ts';
import { clipDuration, clipEnd, clipPlaces } from '../src/edit/clips.ts';
import type {
  AudioClip,
  BackgroundClip,
  EditTimeline,
  PlayfieldClip,
  SongClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { firstLooksOf } from '../src/edit/card-look.ts';
import { MIN_CLIP_MS } from '../src/edit/limits.ts';
import { storyboardAudioClip, storyboardClip } from '../src/edit/media-clips.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { playOf } from '../src/edit/plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-two-plays-presets.ts';
import { audioTrack, element, facts, song, videoTrack } from './edit-fixtures.ts';
import { CTX, ok, problemOf } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const CARDS = firstLooksOf(builtinLayoutPresetById('builtin:arc-of-two')!.parts.scenes);
const NAMES = ['Made Up', 'Invented'] as const;
const FIRST = facts({ start: 2500, end: 47_000 });
const WAS = facts({ start: 1000, end: 61_000 });
const LONGER = facts({ start: 2500, end: 75_000 });

const changed = (timeline: EditTimeline, was: PlayFacts, now: PlayFacts, first = FIRST) =>
  withOpponent(timeline, {
    replay: { kind: 'replay', hash: 'c'.repeat(32) },
    facts: { was: twoPlays(first, was), now: twoPlays(first, now) },
    names: { was: NAMES, now: NAMES },
    rules: DEFAULT_TIMELINE_RULES,
    files: { styles: CTX.styles, mediaLengths: new Map() },
  });
const edited = (...edits: TimelineEdit[]): EditTimeline =>
  edits.reduce(
    (video, edit) => ok(video, edit, { ...CTX, facts: twoPlays(FIRST, WAS) }).timeline,
    newVideo(FIRST, WAS, { cards: CARDS }),
  );
const CUT: TimelineEdit = {
  op: 'trim',
  clips: ['playfield-2'],
  edge: 'end',
  to: 35_760,
  alone: false,
};

interface Span {
  readonly start: number;
  readonly end: number;
}
const spansOf = (timeline: EditTimeline, kinds: readonly string[]): Span[] =>
  [...timeline.video, ...timeline.audio]
    .flatMap(({ clips }) => [...clips])
    .filter((clip) => kinds.includes(clip.kind) && !clip.disabled)
    .filter((clip) => clip.kind !== 'gameplayAudio' || playOf(clip) === 1)
    .filter((clip) => clip.kind !== 'gameplayAudio' || clip.part === 'play')
    .map((clip) => ({ start: clip.start, end: clipEnd(clip, timeline.clockRate) }));
const songsOf = (timeline: EditTimeline) => spansOf(timeline, ['gameplayAudio', 'song']);
const lastOf = (spans: readonly Span[]): number => Math.max(0, ...spans.map(({ end }) => end));
/** How long the song goes on after every picture. */
const blackOf = (timeline: EditTimeline): number =>
  lastOf(songsOf(timeline)) - lastOf(spansOf(timeline, ['background', 'scene']));
/** How long what is drawn on a play goes on over the results, or after every picture without them. */
const overOf = (timeline: EditTimeline): number => {
  const results = clipPlaces(timeline).get('results')?.clip;
  return (
    lastOf(spansOf(timeline, ['element'])) -
    (results?.start ?? lastOf(spansOf(timeline, ['background'])))
  );
};
/** How far the song of the results starts from where the song of the plays stops, beatmap ms. */
const jumpOf = (timeline: EditTimeline): number => {
  const clips = timeline.audio.flatMap(({ clips }) => [...clips]).filter((clip) => !clip.disabled);
  const [last] = clips
    .filter((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play')
    .filter((clip) => playOf(clip) === 1)
    .toSorted((a, b) => clipEnd(b, timeline.clockRate) - clipEnd(a, timeline.clockRate));
  const song = clips.find((clip) => clip.kind === 'song' && clip.id === 'results-music');
  if (song?.kind !== 'song' || last === undefined || !('outPoint' in last)) return 0;
  return Math.abs(song.inPoint - last.outPoint);
};
/** When all that is seen or heard is over, but for what is `except`. */
const allOverOf = (
  timeline: EditTimeline,
  except: (clip: VideoClip | AudioClip) => boolean = () => false,
): number =>
  lastOf(
    [...clipPlaces(timeline).values()]
      .filter(({ clip }) => !clip.disabled && !except(clip))
      .map(({ clip }) => ({ start: clip.start, end: clipEnd(clip, timeline.clockRate) })),
  );
/** How long neither a background nor a card is on before `over`. */
const openOf = (timeline: EditTimeline, over = allOverOf(timeline)): number => {
  const covers = spansOf(timeline, ['background', 'scene']).toSorted((a, b) => a.start - b.start);
  let [open, covered] = [0, 0];
  for (const { start, end } of covers.filter((cover) => cover.start < over)) {
    open += Math.max(0, start - covered);
    covered = Math.max(covered, end);
  }
  return open + Math.max(0, over - covered);
};
/** The same until the last picture of a play, or its failure, is over. */
const openPlaysOf = (timeline: EditTimeline): number =>
  openOf(timeline, lastOf(spansOf(timeline, ['playfield', 'fail'])));
/** How long the background is on after all else, the sound of a failure counted or not. */
const bareOf = (timeline: EditTimeline, under: 'all' | 'all but a fail sound' = 'all'): number =>
  lastOf(spansOf(timeline, ['background'])) -
  allOverOf(
    timeline,
    (clip) =>
      clip.kind === 'background' ||
      (under !== 'all' && clip.kind === 'gameplayAudio' && clip.part === 'fail'),
  );
/** How long what is of a play goes on over the results. */
const overResultsOf = (timeline: EditTimeline): number => {
  const over = clipPlaces(timeline).get('results')?.clip.start ?? Infinity;
  return lastOf(spansOf(timeline, ['element', 'playfield', 'fail'])) - over;
};
/**
 * How much longer the last picture of a play lasts than its sound or element on each track, by the
 * track's id; null where the two are out of step, or the last of it is switched off.
 */
const shortOf = (timeline: EditTimeline): Map<string, number | null> => {
  type Clip = VideoClip | AudioClip;
  const over = (clip: Clip): number => clipEnd(clip, timeline.clockRate);
  const originOf = (clip: Clip): number => {
    const from = 'inPoint' in clip ? clip.inPoint : clip.kind === 'element' && clip.replay?.inPoint;
    return clip.start - Number(from) / timeline.clockRate;
  };
  const follows = (clip: Clip): boolean =>
    (clip.kind === 'element' && clip.replay !== undefined) ||
    (clip.kind === 'gameplayAudio' && clip.part === 'play');
  const pictures = timeline.video
    .flatMap(({ clips }) => clips)
    .filter(({ kind, disabled }) => kind === 'playfield' && !disabled);
  const shorts = [...timeline.video, ...timeline.audio].map(({ id, clips }) => {
    const last = (clips as readonly Clip[]).filter(follows).at(-1);
    const own = pictures
      .filter((clip) => last !== undefined && playOf(clip) === playOf(last))
      .toSorted((a, b) => over(b) - over(a))[0];
    const inStep = last && own && Math.abs(originOf(last) - originOf(own)) <= 0.01;
    return [id, inStep === true && !last!.disabled ? over(own!) - over(last!) : null] as const;
  });
  return new Map(shorts);
};
const doubledOf = (timeline: EditTimeline): number => {
  const songs = songsOf(timeline).sort((a, b) => a.start - b.start);
  const over = songs.slice(1).map(({ start }, n) => lastOf(songs.slice(0, n + 1)) - start);
  return Math.max(0, ...over);
};

describe('another opponent after the last picture of the one before was cut', () => {
  it('ends the song with the last picture there is, with the results and their song after it', () => {
    const after = changed(edited(CUT), WAS, LONGER);
    expect(problemOf(after)).toBeNull();
    const clipOf = (id: string) => clipPlaces(after).get(id)!.clip;
    const last = clipOf('playfield-1') as PlayfieldClip;
    const over = clipEnd(last, 1);
    expect(clipOf('playfield-2')).toMatchObject({ outPoint: expect.any(Number) });
    for (const id of ['gameplay-audio-1', 'background-gameplay', 'map-info-clip']) {
      expect(clipEnd(clipOf(id), 1), id).toBe(over);
    }
    expect(clipOf('results').start).toBe(over);
    const song = clipOf('results-music') as SongClip;
    expect([song.start, song.inPoint]).toEqual([over, last.outPoint]);
    const ends = [...clipPlaces(after).values()].map(({ clip }) => clipEnd(clip, 1));
    expect(Math.max(...ends)).toBe(clipEnd(clipOf('results'), 1));
  });

  it('ends what is on the plays with the last picture when that of the first play was cut', () => {
    const both = facts({ start: 8000, end: 75_000 });
    const cut = ok(
      newVideo(both, both, { cards: CARDS }),
      { ...CUT, clips: ['playfield-1'], to: 55_480 },
      { ...CTX, facts: twoPlays(both, both) },
    ).timeline;
    const moved = ok(
      cut,
      { op: 'trim', clips: ['accuracy-2-clip'], edge: 'end', to: 20_000, alone: true },
      { ...CTX, facts: twoPlays(both, both) },
    ).timeline;
    const after = changed(moved, both, WAS, both);
    const endOf = (id: string) => clipEnd(clipPlaces(after).get(id)!.clip, 1);
    const over = endOf('playfield-2');
    expect(clipPlaces(after).get('results')!.clip.start).toBe(over);
    for (const id of [
      'accuracy-1-clip',
      'player-info-1-clip',
      'player-info-2-clip',
      'comparison-clip',
    ]) {
      expect(endOf(id), id).toBe(over);
    }
    expect(endOf('accuracy-2-clip')).toBe(27_000);
    expect(endOf('gameplay-audio-1')).toBe(endOf('playfield-1'));
  });

  it('ends with the pictures what ended where a failure started, both pictures being cut', () => {
    const play = facts({ start: 2500, end: 75_000 });
    const failing = facts({ start: 2500, end: 75_000, failTime: 75_000 });
    const context = { ...CTX, facts: twoPlays(play, failing) };
    const video = [
      { ...CUT, clips: ['playfield-1'], to: 16_300 },
      { ...CUT, to: 48_340 },
    ].reduce(
      (timeline, edit) => ok(timeline, edit, context).timeline,
      newVideo(play, failing, { cards: CARDS }),
    );
    const before = clipPlaces(video);
    const ended = ['accuracy-1-clip', 'accuracy-2-clip', 'player-info-1-clip', 'comparison-clip'];
    for (const id of ended) {
      expect(clipEnd(before.get(id)!.clip, 1)).toBe(before.get('fail-2')!.clip.start);
    }
    const places = clipPlaces(changed(video, failing, facts({ start: 1000, end: 30_000 }), play));
    const over = clipEnd(places.get('playfield-2')!.clip, 1);
    expect(places.get('results')!.clip.start).toBe(over);
    for (const id of ended) expect(clipEnd(places.get(id)!.clip, 1), id).toBe(over);
  });

  it('keeps results the user moved back after the pictures, a new failure included', () => {
    const later = edited({ op: 'move', clips: ['results'], delta: 800, alone: false });
    const fails = facts({ start: 1000, end: 61_000, failTime: 61_000 });
    const places = clipPlaces(changed(later, WAS, fails));
    expect(places.get('results')!.clip.start).toBe(clipEnd(places.get('fail-2')!.clip, 1) + 800);
  });

  it('goes on with the song of the plays under the results, and not after a failure', () => {
    const first = facts({ start: 2500, end: 47_000, failTime: 47_000 });
    const context = { ...CTX, facts: twoPlays(first, WAS) };
    const cut = ok(newVideo(first, WAS, { cards: CARDS }), CUT, context).timeline;
    expect(clipPlaces(cut).get('results-music')!.clip).toMatchObject({ inPoint: 61_000 });
    for (const now of [LONGER, facts({ start: 1000, end: 30_000 })]) {
      const places = clipPlaces(changed(cut, WAS, now, first));
      const over = clipEnd(places.get('fail')!.clip, 1);
      expect(places.get('results')!.clip.start).toBe(over);
      expect(places.has('results-music')).toBe(false);
    }

    const fails = facts({ start: 1000, end: 40_000, failTime: 40_000 });
    const ended = ok(
      newVideo(LONGER, fails, { cards: CARDS }),
      { ...CUT, clips: ['playfield-1'], to: 30_000 },
      { ...CTX, facts: twoPlays(LONGER, fails) },
    ).timeline;
    const after = changed(ended, fails, facts({ start: 1000, end: 50_000 }), LONGER);
    const last = clipPlaces(after).get('playfield-2')!.clip as PlayfieldClip;
    expect(clipPlaces(after).get('results')!.clip.start).toBe(clipEnd(last, 1));
    expect(clipPlaces(after).get('results-music')!.clip).toMatchObject({ inPoint: last.outPoint });
  });

  const PASSED = (start: number, end: number): PlayFacts => facts({ start, end });
  const FAILED = (start: number, end: number): PlayFacts => facts({ start, end, failTime: end });
  const move = (id: string, delta: number): TimelineEdit => {
    return { op: 'move', clips: [id], delta, alone: false };
  };
  const WITHOUT_RESULTS: TimelineEdit = { op: 'rippleDelete', clips: ['results'], alone: false };

  interface Case {
    readonly plays: readonly [first: PlayFacts, was: PlayFacts, now: PlayFacts];
    readonly edits: readonly TimelineEdit[];
    /** Without the two cards. */
    readonly plain?: boolean;
    /** When some of the clips are over after the change. */
    readonly over: Readonly<Record<string, number>>;
    readonly results?: number;
    /** When the whole video is over. */
    readonly allOver?: number;
  }
  const ELEMENTS = ['accuracy-1', 'accuracy-2', 'player-info-1', 'player-info-2']
    .concat('map-info', 'comparison')
    .map((id) => `${id}-clip`);
  const LONG_FAIL = FAILED(2500, 75_000);
  const CASES: Record<string, Case> = {
    'the second play moved later over the results': {
      plays: [LONG_FAIL, PASSED(1000, 75_000), PASSED(2500, 12_000)],
      edits: [move('playfield-2', 4000)],
      over: { 'gameplay-audio-1': 75_500, 'accuracy-1-clip': 75_500, fail: 77_000 },
      results: 77_000,
    },
    'the second play moved later, without results': {
      plays: [LONG_FAIL, PASSED(1000, 75_000), PASSED(2500, 12_000)],
      edits: [WITHOUT_RESULTS, move('playfield-2', 2000)],
      over: {
        'gameplay-audio-1': 75_500,
        'accuracy-1-clip': 75_500,
        fail: 77_000,
        'background-gameplay': 77_000,
      },
    },
    'the first play moved a little later, without cards': {
      plays: [PASSED(1000, 30_000), PASSED(1000, 12_000), PASSED(1000, 75_000)],
      edits: [move('playfield-1', 200)],
      plain: true,
      over: {
        'gameplay-audio-2': 74_000,
        'playfield-2': 74_000,
        'background-gameplay': 74_000,
      },
    },
    'the second play moved a little later, and a shorter one': {
      plays: [PASSED(1000, 30_000), PASSED(1000, 61_000), PASSED(1000, 12_000)],
      edits: [move('playfield-2', 200)],
      over: { 'playfield-1': 32_000, 'background-gameplay': 32_000 },
      results: 32_000,
    },
    'the rest of the second picture deleted, without cards': {
      plays: [PASSED(1000, 12_000), PASSED(1000, 47_000), PASSED(1000, 75_000)],
      edits: [
        { op: 'splitAll', at: 20_000 },
        { op: 'delete', clips: ['playfield-2-2'], alone: true },
      ],
      plain: true,
      over: { 'playfield-2': 20_000, 'background-gameplay': 20_000 },
      allOver: 20_000,
    },
    'all cut in two after the end of a shorter play, without cards': {
      plays: [PASSED(1000, 12_000), PASSED(1000, 61_000), PASSED(1000, 30_000)],
      edits: [{ op: 'splitAll', at: 53_740 }],
      plain: true,
      over: { 'playfield-2': 29_000, 'background-gameplay': 29_000 },
      allOver: 29_000,
    },
    'the results moved later, and a new failure': {
      plays: [PASSED(1000, 30_000), PASSED(1000, 61_000), FAILED(1000, 61_000)],
      edits: [move('results', 1000)],
      over: { 'playfield-2': 63_000, 'fail-2': 64_500, 'background-gameplay': 64_500 },
      results: 65_500,
    },
    'the results moved later, the second play earlier, and a new failure': {
      plays: [PASSED(1000, 12_000), PASSED(1000, 47_000), FAILED(1000, 47_000)],
      edits: [move('results', 1000), move('playfield-2', -200)],
      over: { 'playfield-2': 48_800, 'fail-2': 50_300, 'background-gameplay': 50_300 },
      results: 51_300,
    },
    'an element moved a little later, without cards, and a new failure': {
      plays: [PASSED(1000, 30_000), PASSED(1000, 61_000), FAILED(1000, 61_000)],
      edits: [{ op: 'move', clips: ['accuracy-2-clip'], delta: 200, alone: true }],
      plain: true,
      over: { 'fail-2': 61_500, 'background-gameplay': 61_700 },
    },
    'the background cut, without elements': {
      plays: [PASSED(1000, 12_000), PASSED(1000, 47_000), PASSED(1000, 75_000)],
      edits: [
        { op: 'delete', clips: ELEMENTS, alone: true },
        { op: 'trim', clips: ['background-gameplay'], edge: 'end', to: 40_000, alone: true },
      ],
      plain: true,
      over: { 'playfield-2': 74_000, 'background-gameplay': 40_000 },
      allOver: 74_000,
    },
    'the background split after the last picture': {
      plays: [PASSED(1000, 30_000), FAILED(1000, 61_000), PASSED(1000, 61_000)],
      edits: [
        move('results', 3000),
        { op: 'trim', clips: ['background-gameplay'], edge: 'end', to: 67_500, alone: true },
        { op: 'split', clips: ['background-gameplay'], at: 65_500, alone: true },
      ],
      over: { 'playfield-2': 63_000, 'background-gameplay': 65_500 },
      results: 66_000,
    },
    'the results deleted, and not their background': {
      plays: [PASSED(1000, 12_000), PASSED(1000, 61_000), PASSED(1000, 30_000)],
      edits: [
        { op: 'trim', clips: ['playfield-2'], edge: 'end', to: 30_000, alone: true },
        { op: 'delete', clips: ['results'], alone: true },
      ],
      over: { 'background-results': 72_000, 'results-music': 72_000 },
    },
    'the background cut, without results': {
      plays: [PASSED(1000, 61_000), PASSED(1000, 30_000), PASSED(1000, 75_000)],
      edits: [
        WITHOUT_RESULTS,
        { op: 'trim', clips: ['background-gameplay'], edge: 'end', to: 40_000, alone: false },
      ],
      over: { 'gameplay-audio-2': 77_000, 'background-gameplay': 40_000 },
    },
    'the first play moved a little later': {
      plays: [PASSED(1000, 61_000), PASSED(1000, 30_000), PASSED(1000, 75_000)],
      edits: [move('playfield-1', 200)],
      over: { 'playfield-2': 77_000, 'gameplay-audio-2': 77_000, 'background-gameplay': 77_000 },
      results: 77_000,
    },
    'a failure, the second play moved later': {
      plays: [FAILED(1000, 47_000), PASSED(1000, 47_000), PASSED(1000, 30_000)],
      edits: [move('playfield-2', 2000)],
      over: { fail: 50_500, 'background-gameplay': 50_500 },
      results: 50_500,
    },
    'the first play moved earlier, and a new failure': {
      plays: [PASSED(1000, 47_000), PASSED(1000, 30_000), FAILED(1000, 47_000)],
      edits: [move('playfield-1', -3000)],
      over: { 'fail-2': 50_500, 'background-gameplay': 53_500 },
      results: 53_500,
    },
    'the picture of the play that failed cut': {
      plays: [FAILED(1000, 61_000), PASSED(1000, 30_000), PASSED(1000, 47_000)],
      edits: [{ op: 'trim', clips: ['playfield-1'], edge: 'end', to: 20_000, alone: false }],
      over: { fail: 64_500, 'accuracy-1-clip': 63_000, 'player-info-2-clip': 63_000 },
      results: 64_500,
    },
  };
  it.each(Object.entries(CASES))('ends each thing in its place with %s', (_name, one) => {
    const [first, was, now] = one.plays;
    const video = one.edits.reduce(
      (timeline, edit) => ok(timeline, edit, { ...CTX, facts: twoPlays(first, was) }).timeline,
      newVideo(first, was, { ...(one.plain !== true && { cards: CARDS }) }),
    );
    const after = changed(video, was, now, first);
    const places = clipPlaces(after);
    const over = Object.keys(one.over).map((id) => [id, clipEnd(places.get(id)!.clip, 1)]);
    expect(Object.fromEntries(over)).toEqual(one.over);
    expect(places.get('results')?.clip.start).toBe(one.results);
    if (one.allOver !== undefined) expect(allOverOf(after)).toBe(one.allOver);
  });

  const ON_BLACK = ['picture on black', 'text on black', 'song on black'] as const;
  const UNDER = ['background', 'background on its own track', 'storyboard'] as const;
  const ENDINGS = [...UNDER, 'picture', 'storyboard under the plays', ...ON_BLACK] as const;
  type Ending = (typeof ENDINGS)[number];
  /** When the last picture of a play, or its failure, is over. */
  const picturesOver = (video: EditTimeline) => lastOf(spansOf(video, ['playfield', 'fail']));
  /**
   * A video the user lets go on after the plays, from `start` to `end` measured from the last
   * picture, and what was added for it. With results those come after it.
   */
  const withEnding = (
    plays: readonly [first: PlayFacts, was: PlayFacts],
    ending: Ending,
    { start: from, end: to }: Span,
    results = false,
  ): { video: EditTimeline; own: string[] } => {
    const context = { ...CTX, facts: twoPlays(...plays) };
    const edit = (timeline: EditTimeline, one: TimelineEdit) => ok(timeline, one, context).timeline;
    const made = newVideo(...plays, { ...(results && { cards: CARDS }) });
    const [start, end] = [picturesOver(made) + from, picturesOver(made) + to];
    const lasts = { start, duration: end - start };
    const clips = ['background-gameplay'];
    const longer = { op: 'trim', clips, edge: 'end', to: end, alone: true } as const;
    if (ending === 'background') {
      const split = { op: 'split', clips, at: start, alone: true } as const;
      return { video: edit(edit(made, longer), split), own: ['background-gameplay-2'] };
    }
    const isLonger = ending === 'picture' || ending === 'storyboard under the plays';
    const room = results ? edit(made, move('results', to)) : made;
    const video = isLonger ? edit(room, longer) : room;
    const places = clipPlaces(video);
    if (ending === 'background on its own track') {
      const under = places.get('background-gameplay')!.clip as BackgroundClip;
      video.video.splice(1, 0, videoTrack('own-track', [{ ...under, ...lasts, id: 'own' }]));
    } else if (ending === 'storyboard' || ending === 'storyboard under the plays') {
      const shown = ending === 'storyboard' ? lasts : { start: 0, duration: picturesOver(made) };
      const { skinId } = (places.get('playfield-1')!.clip as PlayfieldClip).look;
      const sound = storyboardAudioClip(shown.start, shown.duration, 5000, skinId);
      const story = { id: 'own', ...storyboardClip(shown.start, shown.duration, 5000, 0.5) };
      video.video.splice(1, 0, videoTrack('own-track', [story]));
      video.audio.push(audioTrack('own-sound-track', [{ id: 'own-sound', ...sound }]));
      return { video, own: ['own', 'own-sound'] };
    } else if (ending === 'song on black') {
      video.audio.push(audioTrack('own-track', [song('own', start, 1000, end - start)]));
    } else {
      const type = ending === 'text on black' ? 'text' : 'image';
      const added = element('own', type, start, end - start, { replay: null });
      video.video.push(videoTrack('own-track', [added]));
    }
    return { video, own: ['own'] };
  };
  it.each([
    ['background', -1000],
    ['background on its own track', -5000],
    ['storyboard', -10_000],
  ] as const)('keeps the %s the user lets go on alone after the plays', (ending, from) => {
    const [first, was] = [PASSED(1000, 30_000), PASSED(1000, 61_000)];
    const { video, own } = withEnding([first, was], ending, { start: from, end: 10_000 });
    const after = changed(video, was, first, first);
    const places = clipPlaces(after);
    for (const id of own) {
      const { clip } = places.get(id)!;
      expect([clip.disabled, clip.start, clipEnd(clip, 1)]).toEqual([false, 29_000, 39_000]);
    }
  });

  it('has the background under a picture after the plays when there is no failure any more', () => {
    const [first, was] = [PASSED(1000, 30_000), FAILED(1000, 61_000)];
    const { video } = withEnding([first, was], 'picture', { start: 300, end: 10_000 });
    const after = changed(video, was, PASSED(1000, 61_000), first);
    expect(openOf(video)).toBe(0);
    expect(openOf(after)).toBe(0);
  });

  const KINDS_OF_CHANGE: Record<string, [was: PlayFacts, now: PlayFacts]> = {
    'the same length': [PASSED(1000, 61_000), PASSED(1000, 61_000)],
    'no failure any more': [FAILED(1000, 61_000), PASSED(1000, 61_000)],
    'a new failure': [PASSED(1000, 61_000), FAILED(1000, 61_000)],
    'a longer play': [PASSED(1000, 61_000), PASSED(1000, 75_000)],
  };
  it.each(
    Object.keys(KINDS_OF_CHANGE).flatMap((kind) =>
      (['storyboard under the plays', ...ON_BLACK] as const).flatMap((ending) => [
        [kind, ending, false] as const,
        [kind, ending, true] as const,
      ]),
    ),
  )(
    'ends what is under the plays with them after %s, with a %s (results: %s)',
    (kind, ending, results) => {
      const first = PASSED(1000, 30_000);
      const [was, now] = KINDS_OF_CHANGE[kind]!;
      const { video, own } = withEnding([first, was], ending, { start: 0, end: 10_000 }, results);
      const after = changed(video, was, now, first);
      const places = clipPlaces(after);
      const under = ending === 'storyboard under the plays' ? own : ['background-gameplay'];
      for (const id of under) expect(clipEnd(places.get(id)!.clip, 1)).toBe(picturesOver(after));
    },
  );

  it('adds no song under results that are switched off', () => {
    const fails = FAILED(1000, 61_000);
    const video = ok(
      newVideo(FIRST, fails, { cards: CARDS }),
      { op: 'setEnabled', clips: ['results'], enabled: false, alone: true },
      { ...CTX, facts: twoPlays(FIRST, fails) },
    ).timeline;
    expect(clipPlaces(changed(video, fails, WAS)).has('results-music')).toBe(false);
  });

  it('has the background under the failure of the first play, which is the last picture', () => {
    const first = facts({ start: 2500, end: 47_000, failTime: 47_000 });
    const cut = ok(newVideo(first, WAS, { cards: CARDS }), CUT, {
      ...CTX,
      facts: twoPlays(first, WAS),
    }).timeline;
    const after = changed(cut, WAS, LONGER, first);
    const endOf = (id: string) => clipEnd(clipPlaces(after).get(id)!.clip, 1);
    expect(endOf('gameplay-audio-1')).toBe(endOf('playfield-1'));
    expect(endOf('fail')).toBeGreaterThan(endOf('playfield-1'));
    expect(endOf('background-gameplay')).toBe(endOf('fail'));
    expect(clipPlaces(after).get('results')!.clip.start).toBe(endOf('fail'));
  });

  it.each([30_000, 30_500])(
    'keeps the whole failure of the first play, with which the other was cut to end, before one that ends at %i',
    (end) => {
      const first = facts({ start: 2500, end: 30_000, failTime: 30_000 });
      const context = { ...CTX, facts: twoPlays(first, WAS) };
      const video = newVideo(first, WAS, { cards: CARDS });
      const to = clipEnd(clipPlaces(video).get('fail')!.clip, 1);
      const cut = ok(video, { ...CUT, to }, context).timeline;
      const failure = (timeline: EditTimeline) =>
        [...timeline.video, ...timeline.audio]
          .flatMap(({ clips }) => [...clips])
          .filter((clip) => clip.kind === 'fail' || ('part' in clip && clip.part === 'fail'))
          .map((clip) => [clip.id, clip.disabled === true, clipDuration(clip, 1)]);
      expect(failure(cut)).toHaveLength(2);
      const after = changed(cut, WAS, facts({ start: 1000, end }), first);
      expect(failure(after)).toEqual(failure(cut));
      const over = clipEnd(clipPlaces(after).get('fail')!.clip, 1);
      expect(clipPlaces(after).get('results')!.clip.start).toBe(over);
    },
  );

  it('leaves a text the user put up to the results, after the pictures, as it was', () => {
    const over = clipPlaces(edited(CUT)).get('results')!.clip.start;
    const video = edited(CUT, { op: 'addElement', type: 'text', at: over - 5000 });
    const text = video.video
      .flatMap(({ clips }) => [...clips])
      .find((clip) => clip.kind === 'element' && clip.type === 'text')!;
    expect(clipEnd(text, 1)).toBe(over);
    for (const now of [LONGER, facts({ start: 1000, end: 30_000 })]) {
      const { clip } = clipPlaces(changed(video, WAS, now)).get(text.id)!;
      expect([clip.disabled === true, clipDuration(clip, 1)]).toEqual([false, 5000]);
    }
  });

  it.each<[string, PlayFacts, PlayFacts, PlayFacts, TimelineEdit[]]>([
    [
      'a failure before a sound that stays later than the picture',
      facts({ end: 9000, failTime: 9000 }),
      facts({ end: 70_000 }),
      facts({ end: 9000, failTime: 9000 }),
      [
        { op: 'move', clips: ['playfield-2'], delta: 3006, alone: true },
        { op: 'startVideoAt', at: 6809 },
        { op: 'splitAll', at: 8183 },
      ],
    ],
    [
      'the name of the song in two, the first picture switched off',
      facts({ end: 9000, failTime: 9000 }),
      facts({ start: 4000 }),
      facts({}),
      [
        { op: 'splitAll', at: 4400 },
        { op: 'setEnabled', clips: ['playfield-1'], enabled: false, alone: true },
      ],
    ],
    [
      'a sound that comes to start the video at 1.5x and is shorter than the fade it gets',
      facts({ start: 0, end: 47_000, failTime: 47_000, clockRate: 1.5 }),
      facts({ end: 75_000, clockRate: 1.5 }),
      facts({ start: 4000, end: 9000, clockRate: 1.5 }),
      [
        { op: 'trim', clips: ['playfield-2'], edge: 'start', to: 27_789, alone: false },
        { op: 'trim', clips: ['playfield-1'], edge: 'start', to: 23_465, alone: true },
      ],
    ],
  ])('succeeds with %s', (_, first, was, now, edits) => {
    const context = { ...CTX, facts: twoPlays(first, was) };
    const video = edits.reduce(
      (timeline, edit) => ok(timeline, edit, context).timeline,
      newVideo(first, was, { cards: CARDS }),
    );
    expect(problemOf(changed(video, was, now, first))).toBeNull();
  });

  it('switches no song off when no picture of a play is left', () => {
    const start = edited(
      { op: 'setEnabled', clips: ['playfield-1'], enabled: false, alone: true },
      { ...CUT, to: 5000, alone: true },
    );
    const after = changed(start, WAS, facts({ start: 8000, end: 61_000 }));
    expect(spansOf(after, ['playfield'])).toEqual([]);
    expect(songsOf(after)).toHaveLength(songsOf(start).length);
  });

  it.each<[string, TimelineEdit]>([
    ['cut', { op: 'trim', clips: ['gameplay-audio-1'], edge: 'end', to: 55_000, alone: true }],
    ['moved', { op: 'move', clips: ['gameplay-audio-1'], delta: -500, alone: true }],
    [
      'switched off',
      { op: 'setEnabled', clips: ['gameplay-audio-1'], enabled: false, alone: true },
    ],
  ])('leaves a song the user %s as the fit has it', (_, edit) => {
    const after = changed(edited(CUT, edit), WAS, LONGER);
    const song = clipPlaces(after).get('gameplay-audio-1')!.clip;
    const last = clipPlaces(after).get('playfield-1')!.clip;
    expect(problemOf(after)).toBeNull();
    expect(clipEnd(song, 1)).not.toBe(clipEnd(last, 1));
  });

  it.each([
    ['at most two edits', 22, 2, 3000],
    ['five edits', 21, 5, 1500],
  ] as const)('always succeeds, and spoils nothing, after %s', (_name, seed, steps, rounds) => {
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let changes = 0;
    for (let round = 0; round < rounds; round++) {
      const clockRate = pick([1, 1, 1.5, 0.75]);
      const play = (): PlayFacts => {
        const end = pick([9000, 40_000, 61_000, 75_000]);
        const failTime = next() < 0.4 ? end : null;
        return facts({ start: pick([0, 1000, 4000]), end, clockRate, failTime });
      };
      const [first, was, now] = [play(), play(), play()];
      let video = newVideo(first, was, { ...(next() < 0.8 && { cards: CARDS }) });
      for (let step = 0; step < steps; step++) {
        const all = [...clipPlaces(video).values()].map(({ clip }) => clip);
        const shown = all.filter(
          ({ kind, id }) => /playfield|gameplayAudio|background/u.test(kind) || /^map/u.test(id),
        );
        const clip = pick(next() < 0.7 && shown.length > 0 ? shown : all);
        const at = clip.start + next() * clipDuration(clip, clockRate);
        const some = { clips: [clip.id], alone: next() < 0.5 };
        const edit = pick<TimelineEdit>([
          { op: 'splitAll', at },
          { op: 'split', ...some, at },
          { op: 'trim', ...some, edge: 'end', to: at },
          { op: 'trim', ...some, edge: 'start', to: at },
          { op: 'setEnabled', ...some, enabled: false },
          { op: 'delete', ...some },
          { op: 'move', ...some, delta: next() * 8000 - 4000 },
          { op: 'endVideoAt', at },
          { op: 'startVideoAt', at },
        ]);
        const done = applyEdit(video, edit, { ...CTX, facts: twoPlays(first, was) });
        if (done.ok) video = done.timeline;
      }
      const after = changed(video, was, now, first);
      const what = `round ${round}`;
      expect(problemOf(after), what).toBeNull();
      for (const [track, short] of shortOf(video)) {
        // What the user cut, or held longer, keeps its own length.
        if (short === null || Math.abs(short) > 0.01) continue;
        expect(shortOf(after).get(track) ?? 0, `${what}, ${track}`).toBeLessThanOrEqual(0.01);
      }
      const hasPicture = spansOf(after, ['playfield']).length > 0;
      if (steps === 2 && openOf(video) <= 0.01 && hasPicture) {
        expect(openOf(after), what).toBeLessThanOrEqual(0.01);
      }
      if (steps === 2 && openPlaysOf(video) <= 0.01 && hasPicture) {
        expect(openPlaysOf(after), what).toBeLessThanOrEqual(0.01);
      }
      if (steps === 2 && bareOf(video, 'all but a fail sound') <= 0.01 && hasPicture) {
        // Each rest before the results keeps the shortest length of a clip on its track.
        expect(bareOf(after), what).toBeLessThanOrEqual(steps * MIN_CLIP_MS + 0.01);
      }
      if (overResultsOf(video) <= 0.01 && hasPicture) {
        expect(overResultsOf(after), what).toBeLessThanOrEqual(0.01);
      }
      changes++;
    }
    expect(changes).toBe(rounds);
  });

  it('switches nothing off that the user lets go on after the plays, and puts nothing under what was on black', () => {
    const next = random(23);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    for (let round = 0; round < 2000; round++) {
      const clockRate = pick([1, 1, 1.5, 0.75]);
      const play = (): PlayFacts => {
        const end = pick([9000, 40_000, 61_000, 75_000]);
        return facts({
          start: pick([0, 1000, 4000]),
          end,
          clockRate,
          failTime: next() < 0.4 ? end : null,
        });
      };
      const [first, was, now] = [play(), play(), play()];
      const ending = pick(ENDINGS);
      const isUnder = UNDER.some((one) => one === ending);
      const results = ON_BLACK.some((one) => one === ending) && next() < 0.5;
      const start = pick(isUnder ? [-2000, -200, 0] : [0, 300]);
      const { video, own } = withEnding([first, was], ending, { start, end: 5000 }, results);
      const after = changed(video, was, now, first);
      const what = `round ${round}, ${ending}`;
      expect(problemOf(after), what).toBeNull();
      for (const id of own) expect(clipPlaces(after).get(id)?.clip.disabled, what).toBe(false);
      if (ending === 'picture' || ending === 'background') {
        expect(openOf(after), what).toBeLessThanOrEqual(0.01);
      }
      if (ON_BLACK.some((one) => one === ending)) {
        const { clip } = clipPlaces(after).get('background-gameplay')!;
        expect(clipEnd(clip, clockRate), what).toBeLessThanOrEqual(picturesOver(after) + 0.01);
      }
    }
  });

  it('leaves no black, nothing of the plays over the results, and one song that goes on, whatever was cut', () => {
    const next = random(20);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const play = (clockRate: number): PlayFacts => {
      const end = pick([30_000, 47_000, 61_000, 75_000]);
      const failTime = next() < 0.3 ? end : null;
      return facts({ start: pick([1000, 2500, 8000]), end, clockRate, failTime });
    };
    let changes = 0;
    for (let round = 0; round < 800; round++) {
      const clockRate = pick([1, 1, 1.5]);
      const first = play(clockRate);
      let other = play(clockRate);
      let video = newVideo(first, other, {
        shape: pick(['horizontal', 'vertical'] as const),
        ...(next() < 0.8 && { cards: CARDS }),
      });
      for (let step = 0; step < 4; step++) {
        const at = Math.floor(next() * 80_000);
        const cut = clipPlaces(video).get(pick(['playfield-1', 'playfield-2']))?.clip;
        const clips = cut === undefined ? [] : [cut.id];
        const to = cut === undefined ? at : cut.start + next() * clipDuration(cut, clockRate);
        const edit = pick<TimelineEdit | null>([
          null,
          { op: 'startVideoAt', at },
          { op: 'endVideoAt', at },
          { op: 'trim', clips, edge: 'start', to, alone: false },
          { op: 'trim', clips, edge: 'end', to, alone: false },
        ]);
        if (edit !== null) {
          const done = applyEdit(video, edit, { ...CTX, facts: twoPlays(first, other) });
          if (done.ok) video = done.timeline;
          continue;
        }
        const now = play(clockRate);
        const after = changed(video, other, now, first);
        const what = `round ${round}, step ${step}`;
        if (blackOf(video) <= 0.01) expect(blackOf(after), what).toBeLessThanOrEqual(0.01);
        if (overOf(video) <= 0.01) expect(overOf(after), what).toBeLessThanOrEqual(0.01);
        if (doubledOf(video) <= 0.01) expect(doubledOf(after), what).toBeLessThanOrEqual(0.01);
        if (jumpOf(video) <= 0.01) expect(jumpOf(after), what).toBeLessThanOrEqual(0.01);
        changes++;
        [video, other] = [after, now];
      }
    }
    expect(changes).toBeGreaterThan(400);
  });
});
