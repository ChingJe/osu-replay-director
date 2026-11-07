import { describe, expect, it } from 'vitest';
import type { GameplayClip, SceneClip, Transition } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX, ok, refused, scenario } from './edit-ops-fixtures.ts';

const into = (timeline: Parameters<typeof clipOf>[0], id: string) =>
  (clipOf(timeline, id) as SceneClip).transitionIn;

const CARD_SIDE: Transition = {
  kind: 'crossfade',
  durationMs: 800,
  align: 'card',
  fadeGameplaySound: true,
};

describe('card joins kept by the edits', () => {
  it('starts a join as a cut when a card comes to touch a play, without a default', () => {
    const away = ok(scenario(), { op: 'move', clips: ['card'], delta: 2000, alone: true }).timeline;
    expect(into(away, 'card')).toBeNull();
    const back = ok(away, { op: 'move', clips: ['card'], delta: -2000, alone: true }).timeline;
    expect(into(back, 'card')).toEqual({ kind: 'cut' });
  });

  it('starts it with the default card transition when there is one', () => {
    const context = { ...CTX, defaultCardTransition: CARD_SIDE };
    const away = ok(scenario(), { op: 'move', clips: ['card'], delta: 2000, alone: true }, context);
    const back = ok(
      away.timeline,
      { op: 'move', clips: ['card'], delta: -2000, alone: true },
      context,
    );
    expect(into(back.timeline, 'card')).toEqual(CARD_SIDE);
    // Not the default for plays: a join between plays uses its own.
    expect(CTX.defaultTransition).toBeUndefined();
  });

  it('keeps the transition a join has when other clips are edited', () => {
    const base = scenario();
    (base.video[0]!.clips[2] as SceneClip).transitionIn = { ...CARD_SIDE };
    const result = ok(base, { op: 'move', clips: ['e1'], delta: 100, alone: false }).timeline;
    expect(into(result, 'card')).toEqual(CARD_SIDE);
  });

  it('centres the default at a join between two cards and leaves out the gameplay sound', () => {
    const base = scenario();
    base.video[0]!.clips.push(scene('end', 50_000, 5000, { scene: 'results' }));
    expect(
      into(ok(base, { op: 'move', clips: ['e1'], delta: 100, alone: true }).timeline, 'end'),
    ).toBeNull();
    const touching = ok(
      base,
      { op: 'move', clips: ['end'], delta: -5000, alone: true },
      { ...CTX, defaultCardTransition: CARD_SIDE },
    ).timeline;
    expect(into(touching, 'end')).toEqual({
      ...CARD_SIDE,
      align: 'center',
      fadeGameplaySound: false,
    });
  });

  it('falls back to a cut when the default card transition is not one a card can have', () => {
    const base = scenario();
    base.video[0]!.clips.push(scene('end', 50_000, 5000, { scene: 'results' }));
    const result = ok(
      base,
      { op: 'move', clips: ['end'], delta: -5000, alone: true },
      { ...CTX, defaultCardTransition: { kind: 'fastForward', speed: 8 } },
    ).timeline;
    expect(into(result, 'end')).toEqual({ kind: 'cut' });
  });

  it('makes no join between the halves of a card cut in two', () => {
    const base = scenario();
    (base.video[0]!.clips[2] as SceneClip).transitionIn = { ...CARD_SIDE };
    const result = ok(base, { op: 'split', clips: ['card'], at: 42_000, alone: false }).timeline;
    const [left, right] = result.video[0]!.clips.slice(2) as SceneClip[];
    expect(left!.transitionIn).toEqual(CARD_SIDE);
    expect(right!.transitionIn).toBeNull();
  });

  it('starts the join of two plays afresh when the card between them goes', () => {
    const base = timeline({
      video: [
        videoTrack('main', [
          gameplay('a', 0, 1000, 21_000),
          scene('card', 20_000, 5000, { transitionIn: { ...CARD_SIDE } }),
          gameplay('b', 25_000, 21_000, 41_000, { transitionIn: { ...CARD_SIDE } }),
        ]),
      ],
    });
    const edit: TimelineEdit = { op: 'rippleDelete', clips: ['card'], alone: false };
    // The plays now touch. The card's crossfade was not made for plays: the join gets the
    // default for plays, a cut when there is none, not the card's crossfade eating into the plays.
    expect((clipOf(ok(base, edit).timeline, 'b') as GameplayClip).transitionIn).toEqual({
      kind: 'cut',
    });
    const wanted: Transition = {
      kind: 'fade',
      durationMs: 400,
      align: 'center',
      fadeGameplaySound: false,
    };
    const context = { ...CTX, defaultTransition: wanted };
    expect((clipOf(ok(base, edit, context).timeline, 'b') as GameplayClip).transitionIn).toEqual(
      wanted,
    );
  });

  it('starts a card join afresh when a play with a join of its own comes to touch a card', () => {
    const PLAY_JOIN: Transition = {
      kind: 'crossfade',
      durationMs: 1500,
      align: 'center',
      fadeGameplaySound: false,
    };
    const base = timeline({
      video: [
        videoTrack('main', [
          gameplay('a', 0, 1000, 21_000),
          gameplay('b', 20_000, 21_000, 41_000, { transitionIn: { ...PLAY_JOIN } }),
        ]),
        videoTrack('alt', [scene('card', 50_000, 5000)]),
      ],
    });
    // b leaves its play join for the track where the card is, and lands right after the card.
    const edit: TimelineEdit = {
      op: 'move',
      clips: ['b'],
      delta: 35_000,
      toTrack: 'alt',
      alone: false,
    };
    const context = { ...CTX, defaultCardTransition: CARD_SIDE };
    expect((clipOf(ok(base, edit, context).timeline, 'b') as GameplayClip).transitionIn).toEqual(
      CARD_SIDE,
    );
    // The same kind of join with another neighbour keeps what it has.
    const kept = ok(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 1000, 21_000),
            gameplay('b', 20_000, 21_000, 41_000, { transitionIn: { ...PLAY_JOIN } }),
          ]),
          videoTrack('alt', [gameplay('c', 50_000, 41_000, 61_000)]),
        ],
      }),
      { op: 'move', clips: ['b'], delta: 50_000, toTrack: 'alt', alone: false },
    );
    expect((clipOf(kept.timeline, 'b') as GameplayClip).transitionIn).toEqual(PLAY_JOIN);
  });

  it('starts a card join afresh when the transition the play had cannot be one at a card', () => {
    const base = timeline({
      video: [
        videoTrack('main', [
          scene('card', 0, 5000),
          gameplay('a', 5000, 1000, 21_000, { transitionIn: { kind: 'cut' } }),
          gameplay('b', 25_000, 21_000, 41_000, {
            transitionIn: { kind: 'fastForward', speed: 8 },
          }),
        ]),
      ],
    });
    // Deleting the first play pulls the second up to the card, and its fast-forward has no play
    // to skip from.
    const edit: TimelineEdit = { op: 'rippleDelete', clips: ['a'], alone: false };
    expect((clipOf(ok(base, edit).timeline, 'b') as GameplayClip).transitionIn).toEqual({
      kind: 'cut',
    });
    const context = { ...CTX, defaultCardTransition: CARD_SIDE };
    expect((clipOf(ok(base, edit, context).timeline, 'b') as GameplayClip).transitionIn).toEqual(
      CARD_SIDE,
    );
  });

  it('drops the join of a card moved away from the play, and its transition with it', () => {
    const base = scenario();
    (base.video[0]!.clips[2] as SceneClip).transitionIn = { ...CARD_SIDE };
    const result = ok(base, { op: 'move', clips: ['card'], delta: 1000, alone: true }).timeline;
    expect(into(result, 'card')).toBeNull();
  });
});

describe('setTransition on a card', () => {
  it('sets the transition into a card that joins the play before it', () => {
    const result = ok(scenario(), {
      op: 'setTransition',
      clip: 'card',
      transition: CARD_SIDE,
    });
    expect(into(result.timeline, 'card')).toEqual(CARD_SIDE);
    expect(result.label).toBe('Set crossfade transition on ‘Player card’');
  });

  it('refuses a fast-forward or the card side where they do not fit', () => {
    expect(
      refused(scenario(), {
        op: 'setTransition',
        clip: 'card',
        transition: { kind: 'fastForward', speed: 8 },
      }),
    ).toMatch(/cut, fade or crossfade/);
    expect(
      refused(scenario(), {
        op: 'setTransition',
        clip: 'g2',
        transition: CARD_SIDE,
      }),
    ).toMatch(/align must be center/);
  });

  it('refuses a card with no join, and a clip that is no card or play', () => {
    const base = scenario();
    expect(refused(base, { op: 'setTransition', clip: 'e1', transition: { kind: 'cut' } })).toMatch(
      /no cut on its left/,
    );
    const apart = ok(base, { op: 'move', clips: ['card'], delta: 1000, alone: true }).timeline;
    expect(
      refused(apart, { op: 'setTransition', clip: 'card', transition: { kind: 'cut' } }),
    ).toMatch(/no cut on its left/);
  });
});
