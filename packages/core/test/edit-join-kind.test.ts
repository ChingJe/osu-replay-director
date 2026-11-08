import { describe, expect, it } from 'vitest';
import type { Transition } from '../src/edit/edit-timeline.ts';
import {
  fitTransition,
  joinKind,
  startingTransition,
  transitionFits,
} from '../src/edit/join-kind.ts';
import { element, fail, gameplay, scene } from './edit-fixtures.ts';

const play = gameplay('g', 0, 0, 1000);
const play2 = gameplay('g2', 1000, 1000, 2000);
const failing = fail('f', 0);
const player = scene('c1', 0, 1000, { scene: 'playerCard' });
const beatmap = scene('c2', 0, 1000, { scene: 'beatmapCard' });
const results = scene('c3', 0, 1000, { scene: 'results' });
const bit = element('e', 'custom-text', 0, 1000);

describe('joinKind', () => {
  it('joins two gameplay clips as a play join', () => {
    expect(joinKind(play, play2)).toEqual({ kind: 'play' });
  });

  it('joins a card and a play as a card join, saying which side has the card', () => {
    expect(joinKind(player, play)).toEqual({ kind: 'card', card: 'left' });
    expect(joinKind(play, results)).toEqual({ kind: 'card', card: 'right' });
    expect(joinKind(failing, results)).toEqual({ kind: 'card', card: 'right' });
  });

  it('joins two different cards, the player card to the beatmap card and the beatmap card to the results', () => {
    expect(joinKind(player, beatmap)).toEqual({ kind: 'card', card: 'both' });
    expect(joinKind(scene('f', 0, 1000, { scene: 'beatmapCard' }), results)).toEqual({
      kind: 'card',
      card: 'both',
    });
  });

  it('makes no join between the halves of one card, nor from a play to a failure effect', () => {
    expect(joinKind(player, scene('again', 1000, 1000, { scene: 'playerCard' }))).toBeNull();
    expect(joinKind(play, failing)).toBeNull();
    expect(joinKind(player, failing)).toBeNull();
    expect(joinKind(failing, play)).toBeNull();
    expect(joinKind(failing, failing)).toBeNull();
  });

  it('makes no join with an element clip', () => {
    expect(joinKind(bit, play)).toBeNull();
    expect(joinKind(play, bit)).toBeNull();
    expect(joinKind(player, bit)).toBeNull();
  });
});

const CARD_SIDE: Transition = {
  kind: 'crossfade',
  durationMs: 800,
  align: 'card',
  fadeGameplaySound: true,
};
const CENTRED: Transition = { ...CARD_SIDE, align: 'center', fadeGameplaySound: false };

describe('transitionFits and fitTransition', () => {
  it('lets a card join with a play keep the card side and the gameplay sound', () => {
    expect(transitionFits(CARD_SIDE, { kind: 'card', card: 'left' })).toBe(true);
    expect(transitionFits(CARD_SIDE, { kind: 'card', card: 'right' })).toBe(true);
    expect(fitTransition(CARD_SIDE, { kind: 'card', card: 'left' })).toBe(CARD_SIDE);
  });

  it('centres the window and leaves the game sound alone between two cards and between two plays', () => {
    for (const join of [{ kind: 'card', card: 'both' }, { kind: 'play' }] as const) {
      expect(transitionFits(CARD_SIDE, join)).toBe(false);
      expect(fitTransition(CARD_SIDE, join)).toEqual(CENTRED);
      expect(transitionFits(CENTRED, join)).toBe(true);
    }
  });

  it('refuses a fast-forward and a time skip at a card, and keeps them at a play join', () => {
    const fast: Transition = { kind: 'fastForward', speed: 8 };
    const jump: Transition = { kind: 'timeJump', durationMs: 1000 };
    for (const join of [
      { kind: 'card', card: 'left' },
      { kind: 'card', card: 'right' },
      { kind: 'card', card: 'both' },
    ] as const) {
      expect(fitTransition(fast, join)).toBeNull();
      expect(fitTransition(jump, join)).toBeNull();
    }
    expect(fitTransition(fast, { kind: 'play' })).toBe(fast);
    expect(fitTransition(jump, { kind: 'play' })).toBe(jump);
  });

  it('fits a cut everywhere', () => {
    const cut: Transition = { kind: 'cut' };
    expect(fitTransition(cut, { kind: 'card', card: 'both' })).toBe(cut);
  });
});

describe('startingTransition', () => {
  const CARD: Transition = {
    kind: 'crossfade',
    durationMs: 800,
    align: 'card',
    fadeGameplaySound: true,
  };
  const FADE: Transition = {
    kind: 'fade',
    durationMs: 300,
    align: 'center',
    fadeGameplaySound: false,
  };

  it('gives the default of the join’s kind, and a cut where there is none', () => {
    const defaults = { play: FADE, card: CARD };
    expect(startingTransition({ kind: 'play' }, defaults)).toEqual(FADE);
    expect(startingTransition({ kind: 'card', card: 'left' }, defaults)).toEqual(CARD);
    expect(startingTransition({ kind: 'play' }, { card: CARD })).toEqual({ kind: 'cut' });
    expect(startingTransition({ kind: 'card', card: 'right' })).toEqual({ kind: 'cut' });
  });

  it('fits the default to the join', () => {
    expect(startingTransition({ kind: 'card', card: 'both' }, { card: CARD })).toEqual({
      ...CARD,
      align: 'center',
      fadeGameplaySound: false,
    });
    expect(
      startingTransition(
        { kind: 'card', card: 'left' },
        { card: { kind: 'fastForward', speed: 8 } },
      ),
    ).toEqual({ kind: 'cut' });
  });

  it('copies the default', () => {
    const made = startingTransition({ kind: 'card', card: 'left' }, { card: CARD });
    expect(made).toEqual(CARD);
    expect(made).not.toBe(CARD);
  });
});
