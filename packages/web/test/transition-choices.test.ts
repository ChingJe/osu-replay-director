/**
 * What a transition can be set to at a card, in the Inspector and the settings alike: the kinds,
 * and the transition the Inspector's kind menu makes for a join: it keeps the length, and the
 * alignment and game sound where the join has a use for them, and starts from the default for a
 * card when the join was a cut.
 */
import { describe, expect, it } from 'vitest';
import type { JoinKind, Transition } from '@ord/core/edit';
import {
  CARD_KINDS,
  PLAY_KINDS,
  hasCardSide,
  kindOptions,
  transitionOfKind,
} from '../src/ui/transition-choices.ts';

const OPENING: JoinKind = { kind: 'card', card: 'left' };
const CARDS: JoinKind = { kind: 'card', card: 'both' };
const PLAYS: JoinKind = { kind: 'play' };
const DEFAULT: Transition = {
  kind: 'crossfade',
  durationMs: 800,
  align: 'card',
  fadeGameplaySound: false,
};

describe('the transition a kind menu makes', () => {
  it('keeps the length, alignment and game sound of a card and a play', () => {
    const from: Transition = {
      kind: 'crossfade',
      durationMs: 1200,
      align: 'center',
      fadeGameplaySound: true,
    };
    expect(transitionOfKind('fade', from, OPENING, DEFAULT)).toEqual({
      kind: 'fade',
      durationMs: 1200,
      align: 'center',
      fadeGameplaySound: true,
    });
  });

  it('starts a cut at a card from the default for cards', () => {
    expect(transitionOfKind('crossfade', { kind: 'cut' }, OPENING, DEFAULT)).toEqual(DEFAULT);
    expect(transitionOfKind('fade', { kind: 'cut' }, OPENING, DEFAULT)).toEqual({
      ...DEFAULT,
      kind: 'fade',
    });
  });

  it('centres a join of two cards, with no game sound', () => {
    const from: Transition = { ...DEFAULT, fadeGameplaySound: true };
    expect(transitionOfKind('crossfade', from, CARDS, DEFAULT)).toEqual({
      ...DEFAULT,
      align: 'center',
    });
    expect(transitionOfKind('crossfade', { kind: 'cut' }, CARDS, DEFAULT)).toEqual({
      ...DEFAULT,
      align: 'center',
    });
  });

  it('centres a join of two plays and leaves its sound alone', () => {
    expect(transitionOfKind('fade', { kind: 'cut' }, PLAYS, DEFAULT)).toEqual({
      kind: 'fade',
      durationMs: 600,
      align: 'center',
      fadeGameplaySound: false,
    });
    expect(transitionOfKind('timeJump', { kind: 'fastForward', speed: 8 }, PLAYS, DEFAULT)).toEqual(
      { kind: 'timeJump', durationMs: 1500 },
    );
    expect(transitionOfKind('fastForward', { kind: 'cut' }, PLAYS, DEFAULT)).toEqual({
      kind: 'fastForward',
      speed: 16,
    });
  });
});

describe('the choices of a kind menu', () => {
  it('are named as the time line names them, and a card has no fast-forward or time skip', () => {
    expect(kindOptions(CARD_KINDS)).toEqual([
      { value: 'cut', label: 'Cut' },
      { value: 'fade', label: 'Fade through black' },
      { value: 'crossfade', label: 'Crossfade' },
    ]);
    expect(kindOptions(PLAY_KINDS).map((option) => option.value)).toEqual([
      'cut',
      'fade',
      'crossfade',
      'fastForward',
      'timeJump',
    ]);
  });

  it('tell a card beside a play from two cards and two plays', () => {
    expect(hasCardSide(OPENING)).toBe(true);
    expect(hasCardSide({ kind: 'card', card: 'right' })).toBe(true);
    expect(hasCardSide(CARDS)).toBe(false);
    expect(hasCardSide(PLAYS)).toBe(false);
  });
});
