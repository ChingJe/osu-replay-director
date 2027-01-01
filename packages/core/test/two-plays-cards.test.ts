/** A card of two plays on the time line: what it reads of them, and who it has on its left. */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import { showsFinalTag } from '../src/edit/final-tag.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import { applyLayoutPresetScenes } from '../src/edit/preset-scenes-apply.ts';
import { projectMediaClips } from '../src/edit/project-media.ts';
import { DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { facts } from './edit-fixtures.ts';
import { CTX, ok, problemOf } from './edit-ops-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { BOTH, twoPlays } from './two-plays-fixtures.ts';
import { OTHER_PAIR, PAIR, PAIR_STYLES, pairCard, withCards } from './two-plays-card-fixtures.ts';

const context: EditContext = { ...CTX, facts: BOTH, styles: PAIR_STYLES };
const edited = (timeline: EditTimeline, edit: TimelineEdit): EditTimeline =>
  ok(timeline, edit, context).timeline;
const cardOf = (timeline: EditTimeline, id = 'card'): SceneClip =>
  clipPlaces(timeline).get(id)!.clip as SceneClip;
const layerAt = (timeline: EditTimeline, t: number, played = BOTH) =>
  ofKind(layersAt(input(timeline, { facts: played, styles: PAIR_STYLES }), t), 'scene')[0]!;
const advanced = (timeline: EditTimeline, t: number) => {
  const planner = new FramePlanner(input(timeline, { facts: BOTH, styles: PAIR_STYLES }));
  return planner.advance(planner.select(t), t).reads;
};

describe('what a card of two plays reads', () => {
  it('is the result of both once both are over, left first', () => {
    const layer = layerAt(withCards(pairCard('card', 63_000, 61_000)), 64_000);
    expect(layer.sides).toEqual([{ kind: 'result' }, { kind: 'result', play: 2 }]);
    expect(layer.data).toBeUndefined();
    const swapped = withCards(pairCard('card', 63_000, 61_000, { 'left-play': 'second' }));
    expect(layerAt(swapped, 64_000).sides).toEqual([
      { kind: 'result', play: 2 },
      { kind: 'result' },
    ]);
  });

  it('is both plays at the moment while one of them goes on, though the other is over', () => {
    // At 45 s the second play has failed at 40 s of the beatmap; the first is at 43 s.
    const timeline = withCards(pairCard('card', 45_000, 43_000));
    const [left, right] = layerAt(timeline, 46_000).sides!;
    expect(left).toMatchObject({ kind: 'replay', time: 44_000 });
    expect(right).toMatchObject({ kind: 'replay', play: 2, time: 40_000, glideTime: 44_000 });
    expect(advanced(timeline, 46_000)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ time: 44_000 }),
        expect.objectContaining({ play: 2, time: 40_000 }),
      ]),
    );
  });

  it('is both plays at the moment while the second goes on, though the first is over', () => {
    const sooner = twoPlays(facts({}, { decidedAt: 30_000 }), BOTH.others[0]!.facts);
    const layer = layerAt(withCards(pairCard('card', 37_000, 35_000)), 38_000, sooner);
    expect(layer.sides!.map(({ kind }) => kind)).toEqual(['replay', 'replay']);
  });

  it('is nothing of the second play on a card of one', () => {
    const one = withCards({
      ...pairCard('card', 45_000, 43_000, {}),
      styleId: 'builtin:results.arc',
      options: {},
    });
    expect(layerAt(one, 46_000).sides).toBeUndefined();
  });

  it('goes on from where both plays are, and from the later end after them', () => {
    const put = (start: number): number => {
      const card = pairCard('card', start, null);
      const shown = edited(withCards(card), {
        op: 'setReplay',
        clips: ['card'],
        patch: { source: 'replay' },
      });
      return cardOf(shown).replay!.inPoint;
    };
    expect(put(45_000)).toBe(43_000);
    expect(put(64_000)).toBe(61_000);
  });

  it('is not the final result while one of them goes on', () => {
    const tagged = (start: number): boolean => {
      const card: SceneClip = { ...pairCard('card', start, null), finalTag: true };
      return showsFinalTag(withCards(card), card, BOTH);
    };
    expect(tagged(45_000)).toBe(true);
    expect(tagged(63_000)).toBe(false);
  });

  it('keeps past the later end when the plays change', () => {
    const now = twoPlays(facts({}), facts({ start: 5000, end: 58_000 }));
    expect(
      cardOf(fitTimelineToPlay(withCards(pairCard('card', 63_000, 61_000)), now)).replay,
    ).toEqual({
      inPoint: 61_000,
    });
  });

  it('needs a video of two plays', () => {
    const { others: _, ...one } = withCards(pairCard('card', 63_000, 61_000));
    const video = one.video.filter(({ id }) => id === 'cards-1' || id === 'one');
    expect(problemOf({ ...one, video, audio: [], links: [] })).toMatch(/needs a second play/);
  });
});

/** `timeline` with the first play on the left half of the video and the second on the right. */
function apart(timeline: EditTimeline): EditTimeline {
  for (const clip of timeline.video.flatMap(({ clips }) => clips)) {
    if (clip.kind !== 'playfield') continue;
    clip.transform.rect = { x: clip.play === 2 ? 1220 : 100, y: 300, width: 600, height: 450 };
  }
  return timeline;
}

describe('who a card of two plays has on its left', () => {
  const two = () => withCards(pairCard('card', 63_000, 61_000), pairCard('other', 63_000, 61_000));

  it('is of each card: another keeps its own', () => {
    const after = edited(two(), {
      op: 'setLook',
      clips: ['card'],
      option: { key: 'left-play', value: 'second' },
    });
    expect(cardOf(after).options['left-play']).toBe('second');
    expect(cardOf(after, 'other')).toEqual(cardOf(two(), 'other'));
  });

  it('goes over with Swap sides, and back', () => {
    const before = two();
    const swapped = edited(before, { op: 'swapSides' });
    expect(
      [cardOf(swapped), cardOf(swapped, 'other')].map(({ options }) => options['left-play']),
    ).toEqual(['second', 'second']);
    expect(edited(swapped, { op: 'swapSides' })).toEqual(before);
  });

  it('stays, as what it compares, in another style and when its options are reset', () => {
    const before = withCards(
      pairCard('card', 63_000, 61_000, { 'left-play': 'second', compare: 'score', lines: false }),
    );
    const kept = { 'left-play': 'second', compare: 'score', lines: true };
    const styled = edited(before, { op: 'setLook', clips: ['card'], styleId: OTHER_PAIR.id });
    expect(cardOf(styled).options).toEqual(kept);
    const reset = edited(before, { op: 'setLook', clips: ['card'], resetOptions: true });
    expect(cardOf(reset).options).toEqual(kept);
  });

  it('is the play on the left of the video for a card that had none', () => {
    const one = apart(
      withCards({
        ...pairCard('card', 63_000, 61_000),
        styleId: 'builtin:results.arc',
        options: {},
      }),
    );
    const styled = (timeline: EditTimeline) =>
      cardOf(edited(timeline, { op: 'setLook', clips: ['card'], styleId: PAIR.id })).options[
        'left-play'
      ];
    expect(styled(one)).toBe('first');
    expect(styled(edited(one, { op: 'swapSides' }))).toBe('second');
  });

  const choice = { ...builtinSceneChoices().results, styleId: PAIR.id };
  const look = { ...choice, options: { compare: 'score', lines: true, 'left-play': 'first' } };

  it('is its own when a layout preset gives it its look', () => {
    const before = withCards(pairCard('card', 63_000, 61_000, { 'left-play': 'second' }));
    const choices = builtinSceneChoices();
    const after = applyLayoutPresetScenes(
      before,
      {
        playerCard: [choices.playerCard],
        beatmapCard: [choices.beatmapCard],
        results: [look],
      },
      () => DEFAULT_BACKGROUNDS.cards.results,
    );
    expect(cardOf(after).options).toEqual({ compare: 'score', lines: true, 'left-play': 'second' });
  });

  it('is the play on the left of the video on a card put in from the Media tab', () => {
    const put = (timeline: EditTimeline) =>
      projectMediaClips(
        'results',
        timeline,
        BOTH,
        {
          rules: DEFAULT_TIMELINE_RULES,
          cards: { ...builtinSceneChoices(), results: look },
          gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
        },
        63_000,
        { look: { skinId: 'x' } } as never,
      )!.video[0] as SceneClip;
    const before = apart(withCards());
    expect(put(before)).toMatchObject({
      options: { 'left-play': 'first' },
      replay: { inPoint: 61_000 },
    });
    expect(put(edited(before, { op: 'swapSides' })).options['left-play']).toBe('second');
  });
});
