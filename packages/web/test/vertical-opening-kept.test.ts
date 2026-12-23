/** What of the user's a vertical version leaves as it is where it opens and ends. */
import { describe, expect, it } from 'vitest';
import {
  backgroundsOfCards,
  clipDuration,
  clipEnd,
  linkOf,
  openedOnPlay,
  playfieldClipsOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, SceneClip, VideoTrack } from '@ord/core/edit';
import {
  audioTrack,
  background,
  element,
  media,
  scene,
  song,
  transition,
  videoTrack,
} from '../../core/test/edit-fixtures.ts';
import type { StudioProject } from '../src/project/project.ts';
import { editContext } from './project-fixtures.ts';
import {
  FAILED,
  FRAME,
  INTRO,
  PASSED,
  cardsOf,
  clipsOf,
  edited,
  expectOpensOnPlay,
  expectSpan,
  find,
  horizontal,
  span,
  vertical,
} from './vertical-opening-fixtures.ts';

/** Where the play and its results meet in the horizontal version, and where the video ends. */
const RESULTS = 40_000;
const END = 49_000;
/** Where the results start in the vertical one, when its opening went. */
const OVER = 28_050;

function changed(change: (timeline: EditTimeline) => void, facts = PASSED): StudioProject {
  const project = structuredClone(horizontal(facts));
  change(project.timeline);
  return project;
}
const trackOf = (timeline: EditTimeline, id: string): VideoTrack =>
  timeline.video.find((track) => track.clips.some((clip) => clip.id === id))!;
const playTrack = (timeline: EditTimeline): VideoTrack =>
  trackOf(timeline, playfieldClipsOf(timeline)[0]!.id);
function sorted(track: VideoTrack, ...clips: VideoTrack['clips']): void {
  track.clips = [...track.clips, ...clips].sort((a, b) => a.start - b.start);
}
/** Moves `cards` to the track of the play, with no transition of theirs. */
function toPlayTrack(timeline: EditTimeline, cards: readonly SceneClip[]): void {
  for (const card of cards) {
    const from = trackOf(timeline, card.id);
    from.clips = from.clips.filter(({ id }) => id !== card.id);
    from.transitions = from.transitions.filter(
      ({ at }) => at.edge === 'join' || at.clip !== card.id,
    );
    const to = playTrack(timeline);
    to.transitions = [];
    sorted(to, card);
  }
}
const cardMusic = (timeline: EditTimeline) =>
  timeline.audio.find((track) => track.id === 'card-music')!;

function expectOpeningKept(made: StudioProject, was: StudioProject): void {
  const { timeline } = made;
  expect(playfieldClipsOf(timeline)[0]!.start).toBe(INTRO);
  for (const card of ['playerCard', 'beatmapCard']) {
    const spans = (of: EditTimeline) => cardsOf(of, card).map((clip) => span(of, clip));
    expect(spans(timeline)).toEqual(spans(was.timeline));
  }
}
/** The end of the horizontal version, `taken` ms earlier. */
function expectEndingKept({ timeline }: StudioProject, taken = INTRO): void {
  const [results] = cardsOf(timeline, 'results');
  expectSpan(span(timeline, results!), RESULTS - taken, END - taken);
  expect(results!.styleId).toBe('builtin:results.arc-vertical');
  expect(results!.behind).toBeUndefined();
}

describe('what of the user keeps the opening', () => {
  it.each([
    ['a background on a track of its own', background('mine', 1000, 3000)],
    ['a background that ends with the cards', background('mine', 4000, 6000)],
    ['a background just as long as a card', background('mine', 5000, 5000)],
  ])('is %s', async (_, clip) => {
    const was = changed(({ video }) => video.push(videoTrack('user', [clip])));
    const made = await vertical(was, PASSED);
    expectOpeningKept(made, was);
    expect(find(made.timeline, 'mine')).toEqual(clip);
  });

  it('is a background when there is no card', async () => {
    const was = changed((timeline) => {
      const cards = [...cardsOf(timeline, 'playerCard'), ...cardsOf(timeline, 'beatmapCard')];
      const gone = new Set(cards.flatMap(({ id }) => linkOf(timeline, id)!.clips));
      for (const track of timeline.video) {
        track.clips = track.clips.filter(({ id }) => !gone.has(id));
        track.transitions = [];
      }
      timeline.links = timeline.links.filter(({ clips }) => !clips.some((id) => gone.has(id)));
      timeline.video.push(videoTrack('user', [background('mine', 4000, 6000)]));
    });
    const { timeline } = await vertical(was, PASSED);
    expect(playfieldClipsOf(timeline)[0]!.start).toBe(INTRO);
    expect(find(timeline, 'mine')).toMatchObject({ start: 4000, duration: 6000 });
  });

  it.each([
    ['under both cards', song('mine', 2000, 0, 6000)],
    ['just as long as a card', song('mine', 5000, 0, 5000)],
  ])('is a song %s', async (_, clip) => {
    const was = changed(({ audio }) => audio.push(audioTrack('user', [clip])));
    const made = await vertical(was, PASSED);
    expectOpeningKept(made, was);
    expect(find(made.timeline, 'mine')).toEqual(clip);
  });

  it('is a card on the track of the play', async () => {
    for (const scenes of [['playerCard', 'beatmapCard'], ['playerCard'], ['beatmapCard']]) {
      const was = changed((timeline) =>
        toPlayTrack(
          timeline,
          scenes.flatMap((kind) => cardsOf(timeline, kind)),
        ),
      );
      expectOpeningKept(await vertical(was, PASSED), was);
    }
  });

  it('is a card that reaches into the play', async () => {
    const was = changed((timeline) => {
      cardsOf(timeline, 'beatmapCard')[0]!.duration += 1000;
    });
    expectOpeningKept(await vertical(was, PASSED), was);
  });

  it('is the start of the play, switched off', async () => {
    const [play] = playfieldClipsOf(horizontal(PASSED).timeline);
    const cut = edited(horizontal(PASSED), PASSED, {
      op: 'split',
      clips: [play!.id],
      at: 13_000,
      alone: true,
    });
    const was = structuredClone(cut);
    playfieldClipsOf(was.timeline)[0]!.disabled = true;
    const { timeline } = await vertical(was, PASSED);
    const starts = playfieldClipsOf(timeline).map(({ start }) => Math.round(start));
    expect(starts).toEqual([INTRO, 13_000]);
    expect(cardsOf(timeline, 'playerCard')).toHaveLength(1);
  });
});

describe('what the app put before the play', () => {
  it('goes, with the music of the rules, linked or not', async () => {
    for (const linked of [true, false]) {
      const was = changed((timeline) => {
        const cards = [...cardsOf(timeline, 'playerCard'), ...cardsOf(timeline, 'beatmapCard')];
        const track = cardMusic(timeline);
        cards.forEach((card, index) => {
          const music = song(`${card.id}-music`, card.start, 5000 * index, card.duration);
          track.clips.splice(index, 0, music);
          const link = linkOf(timeline, card.id)!;
          if (linked) link.clips = [...link.clips, music.id].sort();
          else timeline.links = timeline.links.filter((each) => each !== link);
        });
      });
      const { timeline } = await vertical(was, PASSED);
      expectOpensOnPlay(timeline, PASSED.play.start);
      expect(find(timeline, 'player-card-music')).toBeUndefined();
      expect(find(timeline, 'beatmap-card-music')).toBeUndefined();
    }
  });

  it('goes, with a background linked to a card that is of another length', async () => {
    const was = changed((timeline) => {
      const [card] = cardsOf(timeline, 'playerCard');
      const under = find(timeline, backgroundsOfCards(timeline).get(card!.id)!)!;
      Object.assign(under, { duration: 4000 });
    });
    expectOpensOnPlay((await vertical(was, PASSED)).timeline, PASSED.play.start);
  });
});

describe('the beatmap card over the play', () => {
  it('is the one that is shown, of two', async () => {
    const was = changed((timeline) => {
      const [card] = cardsOf(timeline, 'beatmapCard');
      const off = { scene: 'beatmapCard' as const, disabled: true };
      timeline.video.push(videoTrack('user', [scene('off', 1000, 3000, off)]));
      expect(card!.start).toBeGreaterThan(1000);
    });
    const { timeline } = await vertical(was, PASSED);
    const [card, ...others] = cardsOf(timeline, 'beatmapCard');
    expect(others).toEqual([]);
    expect(card!.id).toBe('beatmap-card');
    expect(card!.disabled).toBe(false);
  });

  it('dissolves into the play where it dipped to black, and comes in as it did', async () => {
    const was = changed((timeline) => {
      const [player] = cardsOf(timeline, 'playerCard');
      const [card] = cardsOf(timeline, 'beatmapCard');
      // The player card goes with all of its link, so that the way in is an edge.
      const gone = new Set(linkOf(timeline, player!.id)!.clips);
      for (const track of timeline.video) {
        track.clips = track.clips.filter(({ id }) => !gone.has(id));
        track.transitions = track.transitions.filter(({ at }) => at.edge !== 'join');
      }
      timeline.links = timeline.links.filter(({ clips }) => !clips.includes(player!.id));
      const way = { durationMs: 400 } as const;
      trackOf(timeline, card!.id).transitions = [
        { ...way, id: 'in', kind: 'crossDissolve', at: { edge: 'start', clip: card!.id } },
        { ...way, id: 'out', kind: 'dipToBlack', at: { edge: 'end', clip: card!.id } },
      ];
    });
    const { timeline } = await vertical(was, PASSED);
    const [card] = cardsOf(timeline, 'beatmapCard');
    expect(card!.start).toBe(0);
    const ways = trackOf(timeline, card!.id).transitions.filter(
      ({ at }) => at.edge !== 'join' && at.clip === card!.id,
    );
    expect(ways.map(({ kind, durationMs, at }) => [at.edge, kind, durationMs])).toEqual([
      ['start', 'crossDissolve', 400],
      ['end', 'crossDissolve', 400],
    ]);
  });

  // The layout preset gives a card what is behind it, so only the edit itself can be asked.
  it('darkens nothing of the play', () => {
    const was = changed((timeline) => {
      cardsOf(timeline, 'beatmapCard')[0]!.behind = { dim: 0.7, blur: 28 };
    });
    const { timeline } = openedOnPlay(was.timeline, editContext(PASSED))!;
    expect(cardsOf(timeline, 'beatmapCard')).toHaveLength(1);
    expect(cardsOf(timeline, 'beatmapCard')[0]!.behind).toBeUndefined();
  });

  it('fades out as well where another clip follows at once, which stays', async () => {
    const text = element('mine', 'text', 11_500, 1500);
    const was = changed((timeline) =>
      sorted(trackOf(timeline, cardsOf(timeline, 'beatmapCard')[0]!.id), text),
    );
    const { timeline } = await vertical(was, PASSED);
    const [card] = cardsOf(timeline, 'beatmapCard');
    expectSpan(span(timeline, card!), 0, 1500);
    expect(card!.fadeOutMs).toBe(500);
    expect(trackOf(timeline, card!.id).transitions.some(({ at }) => at.edge === 'join')).toBe(
      false,
    );
    expect(find(timeline, 'mine')).toMatchObject({ start: 1500, duration: 1500 });
  });
});

it('keeps the fades the user gave the play and its sound', async () => {
  const was = changed((timeline) => {
    playfieldClipsOf(timeline)[0]!.fadeInMs = 800;
    for (const { clips } of timeline.audio) {
      for (const clip of clips) if (clip.kind === 'gameplayAudio') clip.fadeInMs = 1200;
    }
  });
  const { timeline } = await vertical(was, PASSED);
  const [play] = playfieldClipsOf(timeline);
  expect(play).toMatchObject({ start: 0, fadeInMs: 800 });
  const sound = timeline.audio
    .flatMap(({ clips }) => clips)
    .find((c) => c.kind === 'gameplayAudio');
  expect(sound).toMatchObject({ start: 0, fadeInMs: 1200 });
});

describe('what of the user keeps the ending', () => {
  it('is a results card on the track of the play', async () => {
    const was = changed((timeline) => toPlayTrack(timeline, cardsOf(timeline, 'results')));
    expectEndingKept(await vertical(was, PASSED));
    const bare = changed((timeline) => {
      const [card] = cardsOf(timeline, 'results');
      const under = backgroundsOfCards(timeline).get(card!.id)!;
      const track = trackOf(timeline, under);
      track.clips = track.clips.filter(({ id }) => id !== under);
      track.transitions = [];
      timeline.links = timeline.links.filter(({ clips }) => !clips.includes(card!.id));
      toPlayTrack(timeline, [card!]);
    });
    expectEndingKept(await vertical(bare, PASSED));
  });

  it.each([
    ['a text on the track of the cards', element('mine', 'text', 37_000, 2500), 'cards'],
    ['a text that ends with the results', element('mine', 'text', 41_000, 8000), 'user'],
    ['a background under the results', background('mine', 39_000, 8000), 'user'],
  ] as const)('is %s', async (_, clip, where) => {
    const was = changed((timeline) => {
      if (where === 'user') timeline.video.push(videoTrack('user', [clip]));
      else sorted(trackOf(timeline, cardsOf(timeline, 'results')[0]!.id), clip);
    });
    const made = await vertical(was, PASSED);
    expectEndingKept(made);
    expect(find(made.timeline, 'mine')).toMatchObject({
      start: clip.start - INTRO,
      duration: clip.duration,
    });
  });

  it.each([
    ['starts after the last object', media('mine', 38_500, 10_500)],
    ['ends before the video does', media('mine', 37_000, 9000)],
  ])('is a sound that %s', async (_, clip) => {
    const was = changed(({ audio }) => audio.push(audioTrack('user', [clip])));
    const made = await vertical(was, PASSED);
    expectEndingKept(made);
    expect(find(made.timeline, 'mine')).toMatchObject({ duration: clip.duration });
  });

  it('is a text linked to the results card, longer than the new card', async () => {
    const was = changed((timeline) => {
      const [card] = cardsOf(timeline, 'results');
      timeline.video.push(videoTrack('user', [element('mine', 'text', RESULTS + 1000, 7000)]));
      const link = linkOf(timeline, card!.id)!;
      link.clips = [...link.clips, 'mine'].sort();
    });
    const made = await vertical(was, PASSED);
    expectEndingKept(made);
    expect(find(made.timeline, 'mine')).toMatchObject({ duration: 7000 });
  });

  it.each([
    ['a text', element('mine', 'text', 41_000, 6000)],
    ['a watermark', element('mine', 'image', 12_000, 37_000)],
  ])('is a locked track with %s that goes on past the new end', async (_, clip) => {
    const was = changed((timeline) => {
      const track = videoTrack('user', [clip]);
      timeline.video.push({ ...track, locked: true });
    });
    // A locked track keeps the opening as well.
    const made = await vertical(was, PASSED);
    expectEndingKept(made, 0);
    expect(find(made.timeline, 'mine')).toMatchObject({
      start: clip.start,
      duration: clip.duration,
    });
  });
});

describe('a clip along the whole video', () => {
  it.each([
    ['a watermark', 'image', PASSED, OVER + 5000],
    ['a watermark on a failed play', 'image', FAILED, 27_500],
    ['a video', 'video', PASSED, OVER + 5000],
    ['a text', 'text', PASSED, OVER + 5000],
  ] as const)('ends with the results: %s', async (_, type, facts, end) => {
    const last = timelineEnd(horizontal(facts).timeline);
    const clip = element('mine', type, 12_000, last - 12_000, { fadeOutMs: 700 });
    const fade = transition('fade', 'crossDissolve', 500, { edge: 'end', clip: 'mine' });
    const was = changed(({ video }) => {
      video.push({ ...videoTrack('user', [clip]), transitions: [fade] });
    }, facts);
    const { timeline } = await vertical(was, facts);
    const mine = clipsOf(timeline).find(({ id }) => id === 'mine')!;
    expectSpan(span(timeline, mine), 2000, end, FRAME);
    expect(mine.fadeOutMs).toBe(700);
    expect(trackOf(timeline, 'mine').transitions).toMatchObject([
      { kind: fade.kind, durationMs: 500, at: { edge: 'end', clip: 'mine' } },
    ]);
    expect(cardsOf(timeline, 'results')[0]!.duration).toBeCloseTo(5000, 3);
    expect(timelineEnd(timeline)).toBeCloseTo(clipEnd(cardsOf(timeline, 'results')[0]!, 1), 3);
  });
});

describe('music under the whole video', () => {
  const music = media('mine', 12_000, 37_000);
  it.each([
    ['a pass', PASSED, OVER + 5000],
    ['a failed play', FAILED, 27_500],
  ])('ends with the results of %s, and fades with them', async (_, facts, end) => {
    const wide = horizontal(facts).timeline;
    const clip = { ...music, duration: timelineEnd(wide) - 12_000 };
    const was = changed(({ audio }) => audio.push(audioTrack('user', [clip])), facts);
    const { timeline } = await vertical(was, facts);
    const mine = find(timeline, 'mine') as typeof clip;
    expectSpan(span(timeline, mine), 2000, end, FRAME);
    expect(mine.fadeOutMs).toBe(1000);
    expect(timelineEnd(timeline)).toBeCloseTo(clipEnd(cardsOf(timeline, 'results')[0]!, 1), 3);
  });

  it('is left with what the user has after a failed play, uncut', async () => {
    const text = element('mine', 'text', 33_000, 8000);
    const was = changed(({ video }) => video.push(videoTrack('user', [text])), FAILED);
    const { timeline } = await vertical(was, FAILED);
    const [card] = cardsOf(timeline, 'results');
    expect(clipDuration(card!, 1)).toBeCloseTo(9000, 3);
    expect(find(timeline, 'mine')).toMatchObject({ start: 23_000, duration: 8000 });
    expect(clipsOf(timeline).filter(({ kind }) => kind === 'fail')).toHaveLength(1);
  });
});
