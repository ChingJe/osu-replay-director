import { describe, expect, it } from 'vitest';
import type { EditTimeline, Transition, VideoClip } from '../src/edit/edit-timeline.ts';
import { effectiveTransition } from '../src/edit/transition.ts';
import { facts, fail, gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';

const FRAME = 1000 / 60;
const PLAY = facts({ start: 0, end: 100_000 });
const AT = { facts: PLAY, frameMs: FRAME };

const crossfade = (
  durationMs: number,
  align: 'card' | 'center' = 'card',
  fadeGameplaySound = false,
): Transition => ({ kind: 'crossfade', durationMs, align, fadeGameplaySound });

const track = (...clips: VideoClip[]): EditTimeline =>
  timeline({ video: [videoTrack('v', clips)] });

describe('effectiveTransition: a join with a card', () => {
  it('puts the whole window on the card in front of a play, ending at the cut', () => {
    const value = track(
      scene('card', 0, 5000),
      gameplay('g', 5000, 10_000, 20_000, { transitionIn: crossfade(800) }),
    );
    expect(effectiveTransition(value, 'g', AT)).toEqual({
      left: 'card',
      right: 'g',
      join: { kind: 'card', card: 'left' },
      cut: 5000,
      kind: 'crossfade',
      align: 'card',
      duration: 800,
      start: 4200,
      end: 5000,
      requested: 800,
      shortened: false,
      speed: null,
      fadeGameplaySound: false,
      hold: { left: 0, right: 800 },
    });
  });

  it('puts the whole window on the card after a play, starting at the cut', () => {
    const value = track(
      gameplay('g', 0, 10_000, 20_000),
      scene('card', 10_000, 5000, { transitionIn: crossfade(800, 'card', true) }),
    );
    expect(effectiveTransition(value, 'card', AT)).toMatchObject({
      join: { kind: 'card', card: 'right' },
      cut: 10_000,
      align: 'card',
      duration: 800,
      start: 10_000,
      end: 10_800,
      fadeGameplaySound: true,
      hold: { left: 800, right: 0 },
    });
  });

  it('centres the window on the cut when it says so, as between two plays', () => {
    const value = track(
      scene('card', 0, 5000),
      gameplay('g', 5000, 10_000, 20_000, { transitionIn: crossfade(1200, 'center') }),
    );
    expect(effectiveTransition(value, 'g', AT)).toMatchObject({
      align: 'center',
      duration: 1200,
      start: 4400,
      end: 5600,
      // The card holds its last moment after the cut; the play has a handle before its start.
      hold: { left: 600, right: 0 },
    });
  });

  it('holds the play’s edge frame when the centred window’s handle runs past the play', () => {
    const value = track(
      scene('card', 0, 5000),
      gameplay('g', 5000, 0, 20_000, { transitionIn: crossfade(1200, 'center') }),
    );
    expect(effectiveTransition(value, 'g', AT)!.hold).toEqual({ left: 600, right: 600 });
    const partly = track(
      gameplay('g', 0, 99_000, 100_000),
      scene('end', 1000, 5000, { scene: 'results', transitionIn: crossfade(1200, 'center') }),
    );
    expect(effectiveTransition(partly, 'end', AT)!.hold).toEqual({ left: 600, right: 600 });
    const handle = track(
      gameplay('g', 0, 50_000, 60_000),
      scene('end', 10_000, 5000, { scene: 'results', transitionIn: crossfade(1200, 'center') }),
    );
    expect(effectiveTransition(handle, 'end', AT)!.hold).toEqual({ left: 0, right: 600 });
  });

  it('shortens a window on the card to the card’s length', () => {
    const value = track(
      scene('card', 0, 600),
      gameplay('g', 600, 10_000, 20_000, { transitionIn: crossfade(800) }),
    );
    expect(effectiveTransition(value, 'g', AT)).toMatchObject({
      kind: 'crossfade',
      duration: 600,
      start: 0,
      end: 600,
      requested: 800,
      shortened: true,
    });
  });

  it('shortens a centred window to twice what the shorter side has', () => {
    const value = track(
      scene('card', 0, 300),
      gameplay('g', 300, 10_000, 20_000, { transitionIn: crossfade(800, 'center') }),
    );
    expect(effectiveTransition(value, 'g', AT)).toMatchObject({
      duration: 600,
      start: 0,
      end: 600,
      shortened: true,
    });
  });

  it('plays a window shortened under two frames as a cut, keeping what was asked for', () => {
    const value = track(
      scene('card', 0, 20),
      gameplay('g', 20, 10_000, 20_000, { transitionIn: crossfade(800) }),
    );
    expect(effectiveTransition(value, 'g', AT)).toMatchObject({
      kind: 'cut',
      duration: 0,
      start: 20,
      end: 20,
      requested: 800,
      shortened: true,
    });
  });

  it('gives way left to right when a card has a window at both its ends', () => {
    // play → card → play: the card is 1,000 ms; each window asks for 800 ms on it.
    const value = track(
      gameplay('a', 0, 10_000, 20_000),
      scene('card', 10_000, 1000, { transitionIn: crossfade(800) }),
      gameplay('b', 11_000, 30_000, 40_000, { transitionIn: crossfade(800) }),
    );
    expect(effectiveTransition(value, 'card', AT)).toMatchObject({
      duration: 800,
      start: 10_000,
      end: 10_800,
      shortened: false,
    });
    expect(effectiveTransition(value, 'b', AT)).toMatchObject({
      duration: 200,
      start: 10_800,
      end: 11_000,
      requested: 800,
      shortened: true,
    });
  });

  it('keeps the other end of a card when a centred window takes half of it', () => {
    const value = track(
      gameplay('a', 0, 10_000, 20_000),
      scene('card', 10_000, 1000, { transitionIn: crossfade(800, 'center') }),
      gameplay('b', 11_000, 30_000, 40_000, { transitionIn: crossfade(800) }),
    );
    // The first window takes 400 ms of the card; 600 are left for the second.
    expect(effectiveTransition(value, 'b', AT)).toMatchObject({
      duration: 600,
      start: 10_400,
      end: 11_000,
      shortened: true,
    });
  });

  it('puts a fade through black on the card side too, and gives it holds', () => {
    const value = track(
      scene('card', 0, 5000),
      gameplay('g', 5000, 10_000, 20_000, {
        transitionIn: { kind: 'fade', durationMs: 800, align: 'card', fadeGameplaySound: false },
      }),
    );
    expect(effectiveTransition(value, 'g', AT)).toMatchObject({
      kind: 'fade',
      start: 4200,
      end: 5000,
      hold: { left: 0, right: 800 },
    });
  });

  it('holds nothing in a fade through black centred on the cut, which shows each side as it is', () => {
    const opening = track(
      scene('card', 0, 5000),
      gameplay('g', 5000, 10_000, 20_000, {
        transitionIn: { kind: 'fade', durationMs: 800, align: 'center', fadeGameplaySound: false },
      }),
    );
    expect(effectiveTransition(opening, 'g', AT)).toMatchObject({
      kind: 'fade',
      start: 4600,
      end: 5400,
      hold: { left: 0, right: 0 },
    });
    // Not even where the play has no handle to show: the fade never draws it before its start.
    const noHandle = effectiveTransition(opening, 'g', { ...AT, facts: facts({ start: 10_000 }) });
    expect(noHandle!.hold).toEqual({ left: 0, right: 0 });
    const closing = track(
      gameplay('g', 0, 10_000, 20_000),
      scene('end', 10_000, 5000, {
        scene: 'results',
        transitionIn: { kind: 'fade', durationMs: 800, align: 'center', fadeGameplaySound: false },
      }),
    );
    expect(effectiveTransition(closing, 'end', AT)!.hold).toEqual({ left: 0, right: 0 });
  });

  it('centres the window between two cards, whatever the transition says', () => {
    const value = track(
      scene('a', 0, 3000, { scene: 'playerCard' }),
      scene('b', 3000, 3000, { scene: 'beatmapCard', transitionIn: crossfade(800, 'card', true) }),
    );
    expect(effectiveTransition(value, 'b', AT)).toMatchObject({
      join: { kind: 'card', card: 'both' },
      align: 'center',
      start: 2600,
      end: 3400,
      fadeGameplaySound: true,
      hold: { left: 400, right: 400 },
    });
  });

  it('joins a failure effect to the card after it, holding the effect’s end', () => {
    const value = track(
      fail('fx', 0, 1500),
      scene('end', 1500, 4000, {
        scene: 'failCard',
        transitionIn: crossfade(800, 'center'),
      }),
    );
    expect(effectiveTransition(value, 'end', AT)).toMatchObject({
      join: { kind: 'card', card: 'right' },
      start: 1100,
      end: 1900,
      hold: { left: 400, right: 400 },
    });
  });

  it('plays a fast-forward or time skip set on a card as a cut', () => {
    for (const transition of [
      { kind: 'fastForward', speed: 8 },
      { kind: 'timeJump', durationMs: 1000 },
    ] as const) {
      const value = track(
        scene('card', 0, 5000),
        gameplay('g', 5000, 10_000, 20_000, { transitionIn: transition }),
      );
      expect(effectiveTransition(value, 'g', AT)).toMatchObject({ kind: 'cut', duration: 0 });
    }
  });

  it('has no join next to a disabled card, nor between the halves of a card', () => {
    const value = track(
      scene('card', 0, 5000),
      gameplay('g', 5000, 10_000, 20_000, { transitionIn: crossfade(800) }),
    );
    value.video[0]!.clips[0]!.disabled = true;
    expect(effectiveTransition(value, 'g', AT)).toBeNull();
    const halves = track(
      scene('a', 0, 3000),
      scene('b', 3000, 3000, { transitionIn: crossfade(800, 'center') }),
    );
    expect(effectiveTransition(halves, 'b', AT)).toBeNull();
  });

  it('takes the other joins of the track as they were', () => {
    const value = track(
      gameplay('a', 0, 0, 10_000),
      gameplay('b', 10_000, 20_000, 30_000, { transitionIn: crossfade(1000, 'center') }),
    );
    expect(effectiveTransition(value, 'b', AT)).toMatchObject({
      join: { kind: 'play' },
      align: 'center',
      start: 9500,
      end: 10_500,
      fadeGameplaySound: false,
    });
  });
});
