import { describe, expect, it } from 'vitest';
import {
  FRAME_STEP_MS,
  formatPlayerTime,
  formatSpeed,
  playerKey,
  stepTarget,
  timeAtFraction,
  timelineFraction,
} from '../src/play/controls.ts';
import { clampToTimeline } from '../src/playback/timeline-range.ts';
import { PLAYBACK_SPEEDS } from '../src/keys/shortcuts.ts';
import type { KeyPress } from '../src/keys/shortcuts.ts';
import { breakSpans, objectDensity } from '../src/play/timeline-data.ts';
import { makeMap } from './play-helpers.ts';

function key(code: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  return { code, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...modifiers };
}

describe('player keys', () => {
  it('plays and pauses with Space, jumps with the arrows, steps frames with , and .', () => {
    expect(playerKey(key('Space'))).toEqual({ type: 'playPause' });
    expect(playerKey(key('ArrowLeft'))).toEqual({ type: 'jump', ms: -1000 });
    expect(playerKey(key('ArrowRight'))).toEqual({ type: 'jump', ms: 1000 });
    expect(playerKey(key('ArrowLeft', { shiftKey: true }))).toEqual({ type: 'jump', ms: -5000 });
    expect(playerKey(key('ArrowRight', { shiftKey: true }))).toEqual({ type: 'jump', ms: 5000 });
    expect(playerKey(key('Comma'))).toEqual({ type: 'frame', frames: -1 });
    expect(playerKey(key('Period'))).toEqual({ type: 'frame', frames: 1 });
    expect(playerKey(key('KeyH'))).toEqual({ type: 'toggleHud' });
    expect(playerKey(key('KeyN'))).toEqual({ type: 'marker', direction: 1 });
    expect(playerKey(key('KeyN', { shiftKey: true }))).toEqual({ type: 'marker', direction: -1 });
    // Fullscreen is the window's (F11, which the page never sees), not the player's.
    expect(playerKey(key('KeyF'))).toBeNull();
    expect(playerKey(key('F11'))).toBeNull();
    expect(playerKey(key('Escape'))).toEqual({ type: 'back' });
    expect(playerKey(key('Escape', { shiftKey: true }))).toEqual({ type: 'back' });
  });

  it('chooses the speeds with 1 to 6', () => {
    expect(PLAYBACK_SPEEDS).toEqual([0.25, 0.5, 0.75, 1, 1.5, 2]);
    expect([1, 2, 3, 4, 5, 6].map((digit) => playerKey(key(`Digit${digit}`)))).toEqual(
      PLAYBACK_SPEEDS.map((speed) => ({ type: 'speed', speed })),
    );
    for (const code of ['Digit7', 'Digit8', 'Digit9', 'Digit0']) {
      expect(playerKey(key(code))).toBeNull();
    }
    expect(playerKey(key('Digit1', { shiftKey: true }))).toBeNull();
  });

  it('leaves keys with Ctrl, Alt or Meta, and unknown keys, alone', () => {
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey'] as const) {
      expect(playerKey(key('Space', { [modifier]: true }))).toBeNull();
      expect(playerKey(key('ArrowLeft', { [modifier]: true }))).toBeNull();
    }
    expect(playerKey(key('KeyQ'))).toBeNull();
    expect(playerKey(key('Space', { shiftKey: true }))).toBeNull();
    for (const code of ['Comma', 'Period', 'KeyH']) {
      expect(playerKey(key(code, { shiftKey: true }))).toBeNull();
    }
  });
});

describe('the timeline', () => {
  const range = { start: -1000, end: 9000 };

  it('keeps jumps and frame steps inside its span', () => {
    expect(stepTarget(0, { type: 'jump', ms: 5000 }, range)).toBe(5000);
    expect(stepTarget(8000, { type: 'jump', ms: 5000 }, range)).toBe(9000);
    expect(stepTarget(0, { type: 'jump', ms: -5000 }, range)).toBe(-1000);
    expect(stepTarget(100, { type: 'frame', frames: 1 }, range)).toBeCloseTo(100 + FRAME_STEP_MS);
    expect(stepTarget(100, { type: 'frame', frames: -1 }, range)).toBeCloseTo(100 - 1000 / 60);
    expect(clampToTimeline(-5000, range)).toBe(-1000);
  });

  it('maps times to fractions of its width and back', () => {
    expect(timelineFraction(-1000, range)).toBe(0);
    expect(timelineFraction(4000, range)).toBe(0.5);
    expect(timelineFraction(20000, range)).toBe(1);
    expect(timeAtFraction(0.25, range)).toBe(1500);
    expect(timeAtFraction(-1, range)).toBe(-1000);
    expect(timeAtFraction(2, range)).toBe(9000);
    expect(timeAtFraction(Number.NaN, range)).toBe(-1000);
    expect(timelineFraction(5, { start: 5, end: 5 })).toBe(0);
  });

  it('formats times to the hundredth and speeds with a times sign', () => {
    expect(formatPlayerTime(0)).toBe('0:00.00');
    expect(formatPlayerTime(83456)).toBe('1:23.46');
    expect(formatPlayerTime(-1500)).toBe('-0:01.50');
    expect(formatPlayerTime(59999)).toBe('1:00.00');
    expect(formatSpeed(0.25)).toBe('0.25×');
    expect(formatSpeed(1)).toBe('1×');
  });

  it('graphs the object density, the fullest part being 1', () => {
    const map = makeMap([
      '100,100,0,1,0,0:0:0:0:',
      '100,100,100,1,0,0:0:0:0:',
      '100,100,200,1,0,0:0:0:0:',
      '100,100,700,1,0,0:0:0:0:',
      '100,100,1000,1,0,0:0:0:0:',
    ]);
    expect(objectDensity(map, { start: 0, end: 1000 }, 4)).toEqual([1, 0, 1 / 3, 1 / 3]);
    expect(objectDensity(map, { start: 2000, end: 3000 }, 2)).toEqual([0, 0]);
  });

  it('places the breaks on it', () => {
    const map = makeMap(['100,100,1000,1,0,0:0:0:0:', '100,100,9000,1,0,0:0:0:0:']);
    const withBreak = { ...map, breaks: [{ startTime: 3000, endTime: 7000 }] };
    expect(breakSpans(withBreak, { start: -1000, end: 9000 })).toEqual([{ left: 0.4, width: 0.4 }]);
    expect(breakSpans(withBreak, { start: 8000, end: 9000 })).toEqual([]);
  });
});
