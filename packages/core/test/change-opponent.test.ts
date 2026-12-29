import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { withOpponent } from '../src/edit/change-opponent.ts';
import type { OpponentChange } from '../src/edit/change-opponent.ts';
import type { BuildTwoPlaysInput } from '../src/edit/build-two-plays.ts';
import { clipEnd, clipPlaces } from '../src/edit/clips.ts';
import type { EditTimeline, PlayfieldClip, VideoClip } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { extentOf } from '../src/edit/plays.ts';
import { facts } from './edit-fixtures.ts';
import { CTX, ok, problemOf, refused, scenario } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';
import { problemWithPlays, randomRound } from './two-plays-random.ts';

const playsAt = (clockRate: number) => ({
  same: facts({ clockRate }),
  shorter: facts({ end: 50_000, clockRate }),
  longer: facts({ end: 70_000, clockRate }),
  later: facts({ start: 4000, clockRate }),
  earlier: facts({ start: 0, clockRate }),
  fails: facts({ end: 40_000, failTime: 40_000, clockRate }),
  failsSoon: facts({ end: 9000, failTime: 9000, clockRate }),
  failsLast: facts({ end: 70_000, failTime: 70_000, clockRate }),
});
const PLAYS = playsAt(1);
const FIRST = PLAYS.same;
type Kind = keyof typeof PLAYS;
const KINDS = Object.keys(PLAYS) as Kind[];
const OTHER = { kind: 'replay', hash: 'c'.repeat(32) } as const;
const NAMES = { was: ['Made Up', 'Invented'], now: ['Made Up', 'Nobody'] } as const;

const change = (was: Kind, now: Kind, more: Partial<OpponentChange> = {}): OpponentChange => ({
  replay: OTHER,
  facts: { was: twoPlays(FIRST, PLAYS[was]), now: twoPlays(FIRST, PLAYS[now]) },
  names: NAMES,
  ...more,
});
const editedAs = (was: Kind, edits: readonly TimelineEdit[]): EditTimeline =>
  edits.reduce(
    (video, edit) => ok(video, edit, { ...CTX, facts: twoPlays(FIRST, PLAYS[was]) }).timeline,
    newVideo(FIRST, PLAYS[was]),
  );
const clipOf = (timeline: EditTimeline, id: string) => clipPlaces(timeline).get(id)!.clip;

describe('another opponent', () => {
  it.each(
    (['same', 'fails', 'failsLast'] as const).flatMap((first) =>
      [
        { layout: {}, clockRate: 1 },
        { layout: { shape: 'vertical' }, clockRate: 1 },
        { layout: { left: 2 }, clockRate: 1 },
        { layout: {}, clockRate: 1.5 },
      ].map((video) => ({ first, ...video }) as const),
    ),
  )(
    'gives a video nobody edited what a new one has: the first $first, $layout, $clockRate×',
    ({ first, layout, clockRate }) => {
      const plays = playsAt(clockRate);
      const input = layout as Partial<BuildTwoPlaysInput>;
      for (const was of KINDS) {
        const video = newVideo(plays[first], plays[was], input);
        const before = structuredClone(video);
        for (const now of KINDS) {
          const changed = withOpponent(
            video,
            change(was, now, {
              facts: {
                was: twoPlays(plays[first], plays[was]),
                now: twoPlays(plays[first], plays[now]),
              },
            }),
          );
          const fresh = { ...input, players: NAMES.now, second: OTHER };
          expect(problemOf(changed), `${was} to ${now}`).toBeNull();
          expect(changed, `${was} to ${now}`).toEqual(newVideo(plays[first], plays[now], fresh));
        }
        expect(video).toEqual(before);
      }
    },
  );

  it('keeps places, looks, skins, sounds and names of the user', () => {
    const edits: TimelineEdit[] = [
      { op: 'swapSides' },
      { op: 'setClipSkin', clips: ['playfield-2', 'gameplay-audio-2'], skinId: 'builtin:neon' },
      { op: 'setLook', clips: ['player-info-2-clip'], option: { key: 'avatar', value: false } },
      { op: 'setProperty', clip: 'accuracy-2-clip', property: 'opacity', value: 0.5, at: null },
      { op: 'setGroup', group: 'player-2', patch: { name: 'The champion' } },
      { op: 'setTrack', track: 'playfield-of-2', patch: { name: 'Mine' } },
    ];
    const video = editedAs('same', edits);
    const changed = withOpponent(video, change('same', 'same'));
    const expected = structuredClone(video);
    expected.others![0]!.replay = OTHER;
    expected.audio.find(({ id }) => id === 'gameplay-audio-of-2')!.name = 'Gameplay audio · Nobody';
    expect(changed).toEqual(expected);
  });

  it('puts the failure of the new play where and as the user has its picture', () => {
    const video = editedAs('same', [
      { op: 'setClipSkin', clips: ['playfield-2', 'gameplay-audio-2'], skinId: 'builtin:neon' },
      { op: 'setProperty', clip: 'playfield-2', property: 'scale', value: 0.5, at: 1000 },
      { op: 'setProperty', clip: 'playfield-2', property: 'scale', value: 0.7, at: 3000 },
    ]);
    const rect = { x: 960, y: 40, width: 640, height: 480 };
    (clipOf(video, 'playfield-2') as PlayfieldClip).transform.rect = rect;
    const changed = withOpponent(video, change('same', 'fails'));
    const field = clipOf(changed, 'playfield-2') as PlayfieldClip;
    expect(clipOf(changed, 'fail-2')).toMatchObject({
      play: 2,
      start: 39_000,
      look: field.look,
      transform: { rect, scale: { value: 0.7, keys: [] } },
    });
    expect(clipOf(changed, 'fail-audio-2')).toMatchObject({ play: 2, skinId: 'builtin:neon' });
  });

  it('gives no failure back that the user deleted, and none after a picture they cut', () => {
    const without = editedAs('fails', [{ op: 'delete', clips: ['fail-2'], alone: false }]);
    expect(clipPlaces(withOpponent(without, change('fails', 'failsSoon'))).has('fail-2')).toBe(
      false,
    );
    const cut = editedAs('same', [
      { op: 'trim', clips: ['playfield-2'], edge: 'end', to: 20_000, alone: true },
    ]);
    const changed = withOpponent(cut, change('same', 'fails'));
    expect(clipPlaces(changed).has('fail-2')).toBe(false);
    expect(clipOf(changed, 'playfield-2')).toEqual(clipOf(cut, 'playfield-2'));
  });

  it('leaves a background and a song name the user cut as they are', () => {
    const cut = editedAs('longer', [
      { op: 'trim', clips: ['background-gameplay'], edge: 'end', to: 30_000, alone: true },
      { op: 'trim', clips: ['map-info-clip'], edge: 'end', to: 30_000, alone: true },
    ]);
    const changed = withOpponent(cut, change('longer', 'fails'));
    for (const id of ['background-gameplay', 'map-info-clip']) {
      expect(clipOf(changed, id)).toEqual(clipOf(cut, id));
    }
  });

  it('stops the background at the clip after it', () => {
    const video = newVideo(FIRST, PLAYS.longer);
    const { clips } = video.video.find(({ id }) => id === 'background')!;
    const last = clips.at(-1)!;
    clips.push({ ...structuredClone(last), id: 'after', start: clipEnd(last, 1) } as VideoClip);
    expect(problemOf(video)).toBeNull();
    const changed = withOpponent(video, change('longer', 'failsLast'));
    expect(problemOf(changed)).toBeNull();
    expect(clipOf(changed, last.id)).toEqual(last);
  });

  it('is one edit, refused in a video of one play', () => {
    const { replay, names } = change('same', 'fails');
    const edit = { op: 'setOpponent', replay, names, facts: PLAYS.fails } as const;
    const video = newVideo(FIRST, PLAYS.same);
    const done = ok(video, edit, { ...CTX, facts: twoPlays(FIRST, PLAYS.same) });
    expect(done.timeline).toEqual(withOpponent(video, change('same', 'fails')));
    expect(done.label).toBe('Change Invented');
    expect(refused(scenario(), edit)).toContain('two plays');
  });

  it('names two plays of one player anew, both of them', () => {
    const names = {
      was: ['Made Up', 'Invented'],
      now: ['Made Up · HD', 'Made Up · HR'],
    } as const;
    const changed = withOpponent(newVideo(FIRST, PLAYS.same), change('same', 'same', { names }));
    expect(changed.groups.map(({ name }) => name)).toEqual(names.now);
    const back = withOpponent(
      changed,
      change('same', 'same', { names: { was: names.now, now: names.was } }),
    );
    expect(back.groups.map(({ name }) => name)).toEqual(names.was);
  });

  it('gives a sound time line whatever was done to the video', () => {
    const next = random(2207);
    for (let round = 0; round < 400; round++) {
      const { value, now } = randomRound(next);
      const failTime = (end: number): number | null => (next() < 0.5 ? end : null);
      const factsNow = (range: { start: number; end: number }) =>
        facts({ ...range, failTime: failTime(range.end), clockRate: value.clockRate });
      const first = factsNow(value.playExtent);
      const { start, end } = now.others[0]!.facts.play;
      const changed = withOpponent(value, {
        ...change('same', 'same'),
        facts: {
          was: twoPlays(first, factsNow(extentOf(value, 2))),
          now: twoPlays(first, factsNow({ start, end })),
        },
      });
      expect(problemWithPlays(changed), `round ${round}`).toBeNull();
    }
  });
});
