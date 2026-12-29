import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  FailClip,
  GameplayAudioClip,
  OtherPlayEntry,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { buildTwoPlaysTimeline } from '../src/edit/build-two-plays.ts';
import type { BuildTwoPlaysInput } from '../src/edit/build-two-plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { canNameAPlay, extentOf, onePlay, playOf } from '../src/edit/plays.ts';
import type { PlayNumber, PlaysFacts } from '../src/edit/plays.ts';
import { failAudio } from './edit-audio-fixtures.ts';
import {
  audioTrack,
  background,
  element,
  fail,
  facts,
  gameplay,
  playAudio,
  scene,
  song,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';

const SECOND_REPLAY = { kind: 'replay', hash: 'b'.repeat(32) } as const;

export function second(start: number, end: number): OtherPlayEntry[] {
  return [{ play: 2, replay: SECOND_REPLAY, playExtent: { start, end } }];
}

/** `clip` reading the second play. */
export function ofSecond<C extends PlayfieldClip | FailClip | ElementClip | GameplayAudioClip>(
  clip: C,
): C {
  return { ...clip, play: 2 };
}

export function twoPlays(first: PlayFacts, other: PlayFacts): PlaysFacts {
  return { first, others: [{ play: 2, facts: other }] };
}

/** The first play passes, 1 s to 61 s; the second runs from 5 s and fails at 40 s. */
export const BOTH = twoPlays(
  facts({}, { decidedAt: 59_000 }),
  facts({ start: 5000, end: 40_000, failTime: 40_000 }, { decidedAt: 40_000 }),
);

export const FIRST_TRACKS = ['one', 'hud-one', 'sound-one'] as const;
export const SECOND_TRACKS = ['two', 'hud-two', 'sound-two'] as const;

/** The plays of `BOTH` in step with each other, the first cut in two, each with a counter and its sound. */
export function sideBySide(): EditTimeline {
  return timeline({
    others: second(5000, 40_000),
    video: [
      videoTrack('back', [background('b1', 0, 68_000)]),
      videoTrack(
        'one',
        [gameplay('g1', 3000, 1000, 31_000), gameplay('g1b', 33_000, 31_000, 61_000)],
        {
          transitions: [
            transition('t1', 'crossDissolve', 400, {
              edge: 'join',
              left: 'g1',
              right: 'g1b',
              align: 'center',
            }),
          ],
        },
      ),
      videoTrack('two', [
        ofSecond(gameplay('g2', 7000, 5000, 40_000)),
        ofSecond(fail('f2', 42_000)),
      ]),
      videoTrack('hud-one', [element('e1', 'score', 3000, 60_000, { replay: { inPoint: 1000 } })]),
      videoTrack('hud-two', [
        ofSecond(element('e2', 'score', 7000, 35_000, { replay: { inPoint: 5000 } })),
      ]),
      videoTrack('cards', [
        scene('card', 63_000, 5000, { scene: 'results', replay: { inPoint: 61_000 } }),
      ]),
    ],
    audio: [
      audioTrack('sound-one', [
        playAudio('s1', 3000, 1000, 31_000),
        playAudio('s1b', 33_000, 31_000, 61_000),
      ]),
      audioTrack('sound-two', [
        ofSecond(playAudio('s2', 7000, 5000, 40_000)),
        ofSecond(failAudio('fs2', 42_000, 1500)),
      ]),
      audioTrack('music', [song('m1', 63_000, 61_000, 5000, 'play')]),
    ],
    links: [
      { id: 'link-f2', clips: ['f2', 'fs2'], fadesLinked: true },
      { id: 'link-g1', clips: ['g1', 's1'], fadesLinked: true },
      { id: 'link-g1b', clips: ['g1b', 's1b'], fadesLinked: true },
      { id: 'link-g2', clips: ['g2', 's2'], fadesLinked: true },
    ],
  });
}

/** `value` with the clips of `play` only, as the time line of a video of that play alone. */
export function alone(value: Readonly<EditTimeline>, play: PlayNumber): EditTimeline {
  const kept = structuredClone(value) as EditTimeline;
  kept.playExtent = { ...extentOf(value, play) };
  delete kept.others;
  const ids = new Set<string>();
  const own = <C extends VideoClip | AudioClip>(clips: C[]): C[] => {
    const left = clips.filter((clip) => canNameAPlay(clip.kind) && playOf(clip) === play);
    for (const clip of left) {
      if ('play' in clip) delete clip.play;
      ids.add(clip.id);
    }
    return left;
  };
  for (const track of kept.video) {
    track.clips = own(track.clips);
    track.transitions = track.transitions.filter(({ at }) =>
      at.edge === 'join' ? ids.has(at.left) && ids.has(at.right) : ids.has(at.clip),
    );
  }
  for (const track of kept.audio) track.clips = own(track.clips);
  kept.links = kept.links.filter((link) => link.clips.every((id) => ids.has(id)));
  return kept;
}

export function factsAlone(facts: PlaysFacts, play: PlayNumber): PlaysFacts {
  return play === 1
    ? onePlay(facts.first)
    : onePlay(facts.others.find((other) => other.play === play)!.facts);
}

/** `value` as the first play would have it: no names of the second, in its keys either. */
export function unnamed<T>(value: T): T {
  const text = JSON.stringify(value)
    .replaceAll('replay:2:', 'replay:')
    .replaceAll(String.raw`,{\"play\":2}`, '');
  return JSON.parse(text, (key, item: unknown) =>
    key === 'play' && item === 2 ? undefined : item,
  ) as T;
}

/** Start in the video, then the beatmap range. */
export type Cut = readonly [start: number, inPoint: number, outPoint: number];
type Range = readonly [start: number, end: number];

export const WHOLE: Range = [1000, 61_000];

/** The playfields of two plays: `a1`, `b1`… of the first, `a2`, `b2`… of the second. */
export function fields(first: readonly Cut[], other: readonly Cut[], extents = [WHOLE, WHOLE]) {
  const [own, others] = extents as [Range, Range];
  return timeline({
    playExtent: { start: own[0], end: own[1] },
    others: second(...others),
    video: [
      videoTrack(
        'one',
        first.map((cut, n) => gameplay(`${'abcd'[n]}1`, ...cut)),
      ),
      videoTrack(
        'two',
        other.map((cut, n) => ofSecond(gameplay(`${'abcd'[n]}2`, ...cut))),
      ),
    ],
  });
}

export const to = (first: Range, other: Range = first, clockRate = 1): PlaysFacts =>
  twoPlays(
    facts({ start: first[0], end: first[1], clockRate }),
    facts({ start: other[0], end: other[1], clockRate }),
  );

/** `id start: from-to`, `off` after what is off, for every playfield. */
export const said = (value: EditTimeline): string[] =>
  value.video.flatMap((track) =>
    (track.clips.filter(({ kind }) => kind === 'playfield') as PlayfieldClip[]).map((clip) => {
      const range = `${Math.round(clip.inPoint)}-${Math.round(clip.outPoint)}`;
      return `${clip.id} ${Math.round(clip.start)}: ${range}${clip.disabled ? ' off' : ''}`;
    }),
  );

/** The time line of a new video of two plays. */
export function newVideo(
  first: PlayFacts,
  other: PlayFacts,
  input: Partial<BuildTwoPlaysInput> = {},
): EditTimeline {
  return buildTwoPlaysTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    facts: twoPlays(first, other),
    second: SECOND_REPLAY,
    players: ['Made Up', 'Invented'],
    look: 'arc',
    ...input,
  });
}
