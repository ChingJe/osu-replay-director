import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  buildProgram,
  programFrameAt,
} from '@ord/core';
import type { ProgramSettings, Segment, Transition } from '@ord/core';
import { previewShot } from '../src/studio/program-preview.ts';
import { studioKey } from '../src/studio/studio.ts';
import { chipLabel, played, transitionLabel } from '../src/studio/transition-labels.ts';

function seg(start: number, end: number, changes: Partial<Transition> = {}): Segment {
  return { start, end, transition: { ...DEFAULT_TRANSITION, ...changes } };
}

/** The shot of video time `videoMs` of A 10–20 s, the transition, B 50–60 s, at `rate`. */
function shotAt(change: Partial<Transition>, videoMs: number, rate = 1) {
  const settings: ProgramSettings = {
    ...structuredClone(DEFAULT_PROGRAM_SETTINGS),
    segments: [seg(10_000, 20_000, change), seg(50_000, 60_000)],
  };
  const timeline = buildProgram(settings, {
    start: 0,
    end: 100_000,
    failTime: null,
    clockRate: rate,
  });
  // After the 10 s of intro scenes.
  const at = 10_000 + videoMs;
  const frame = programFrameAt(timeline, at);
  const clip = timeline.clips.find((c) => c.start <= at && at < c.start + c.duration)!;
  return previewShot(frame, clip, rate);
}

describe('the preview of a program', () => {
  it('holds the playback during the scenes and runs it in gameplay', () => {
    const scene = shotAt({}, -5000);
    expect(scene).toMatchObject({ speed: 0, hud: 0, sound: false });
    expect(Number.isNaN(scene.time)).toBe(true);
    expect(shotAt({}, 1000, 1.5)).toEqual({
      time: 11_500,
      speed: 1,
      black: 0,
      still: 0,
      hud: 1,
      sound: true,
    });
  });

  it('shows fades in black and crossfades over a still of the outgoing picture', () => {
    expect(shotAt({ kind: 'fade', fadeMs: 1000 }, 10_250)).toMatchObject({
      time: 20_250,
      speed: 1,
      black: 0.5,
    });
    const crossfade = shotAt({ kind: 'crossfade', crossfadeMs: 1000 }, 10_500);
    expect(crossfade).toMatchObject({ time: 49_500, speed: 1, sound: true });
    expect(crossfade.still).toBeCloseTo(0.5, 9);
  });

  it('runs a fast-forward at its own speed without sound, and holds a card', () => {
    // 30 s skipped in 1,875 ms: 16 times the play's speed.
    expect(shotAt({ kind: 'fastForward', speed: 16 }, 10_000)).toMatchObject({
      time: 20_000,
      speed: 16,
      sound: false,
    });
    // At rate 1.5, 30 s of beatmap time are 20 s of play: 1,250 ms of video at 16×.
    expect(shotAt({ kind: 'fastForward', speed: 16 }, 10_000 / 1.5, 1.5)).toMatchObject({
      speed: 16,
    });
    expect(shotAt({ kind: 'card', cardMs: 2000 }, 11_000)).toMatchObject({
      time: 50_000,
      speed: 0,
      black: 0.6,
      sound: false,
    });
  });
});

describe('the transition labels', () => {
  it('names a transition as it plays', () => {
    const before = seg(0, 10_000, { kind: 'fastForward', speed: 32 });
    const cut = played(before, seg(10_500, 20_000), 1);
    expect(cut).toEqual({ kind: 'cut', duration: 0 });
    const fastForward = played(before, seg(30_000, 40_000), 1);
    expect(fastForward.kind).toBe('fastForward');
    expect(transitionLabel(before.transition, cut)).toBe('Cut (no gap to fast-forward)');
    expect(transitionLabel(before.transition, fastForward)).toBe('Fast-forward 32×');
    expect(chipLabel(before.transition, fastForward)).toBe('32×');
    const fade = { ...DEFAULT_TRANSITION, kind: 'fade' as const, fadeMs: 1200 };
    const fading = { kind: 'fade' as const, duration: 1200 };
    expect(transitionLabel(fade, fading)).toBe('Fade 1.2 s');
    expect(chipLabel(fade, fading)).toBe('Fade 1.2s');
    expect(transitionLabel(DEFAULT_TRANSITION, { kind: 'card', duration: 1500 })).toBe(
      'Time skip card 1.5 s',
    );
  });

  it('gives a crossfade the length it plays for when it is shortened to fit', () => {
    const crossfade = seg(0, 10_000, { kind: 'crossfade', crossfadeMs: 2000 });
    const whole = played(crossfade, seg(20_000, 30_000), 1);
    expect(whole).toEqual({ kind: 'crossfade', duration: 2000 });
    expect(transitionLabel(crossfade.transition, whole)).toBe('Crossfade 2.0 s');
    expect(chipLabel(crossfade.transition, whole)).toBe('Crossfade 2.0s');
    // The next segment is 1.2 s long, at 1.5× 0.8 s of video: the crossfade is that long.
    const short = played(crossfade, seg(20_000, 21_200), 1.5);
    expect(short.duration).toBeCloseTo(800, 9);
    expect(transitionLabel(crossfade.transition, short)).toBe('Crossfade 0.8 s (shortened to fit)');
    expect(chipLabel(crossfade.transition, short)).toBe('Crossfade 0.8s');
  });
});

describe('the keys of the studio', () => {
  const press = (
    code: string,
    mods: Partial<Record<'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey', boolean>> = {},
  ) =>
    studioKey({ code, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods })
      ?.type ?? null;

  it('maps the letters, Del, the arrows and the undo keys', () => {
    expect(press('KeyE')).toBe('toggle');
    expect(press('KeyI')).toBe('in');
    expect(press('KeyO')).toBe('out');
    expect(press('KeyS')).toBe('split');
    expect(press('Delete')).toBe('delete');
    expect(press('Backspace')).toBe('delete');
    expect(press('KeyP')).toBe('preview');
    expect(press('KeyZ', { ctrlKey: true })).toBe('undo');
    expect(press('KeyZ', { metaKey: true })).toBe('undo');
    expect(press('KeyZ', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(press('KeyY', { ctrlKey: true })).toBe('redo');
    expect(
      studioKey({ code: 'ArrowUp', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false }),
    ).toEqual({ type: 'nudge', dx: 0, dy: -10 });
    expect(
      studioKey({
        code: 'ArrowLeft',
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toEqual({ type: 'nudge', dx: -1, dy: 0 });
  });

  it('leaves other keys and combinations alone', () => {
    expect(press('KeyE', { shiftKey: true })).toBeNull();
    expect(press('KeyT')).toBeNull();
    expect(press('KeyS', { ctrlKey: true })).toBeNull();
    expect(press('KeyZ')).toBeNull();
    expect(press('KeyZ', { ctrlKey: true, altKey: true })).toBeNull();
    expect(press('KeyZ', { ctrlKey: true, metaKey: true })).toBeNull();
    expect(press('Space')).toBeNull();
  });
});
