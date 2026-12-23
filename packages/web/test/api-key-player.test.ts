import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyStepsPlayer, keyStepLabel, keyStepsStart } from '../src/settings/api-key-player.ts';
import type { KeyStepsState } from '../src/settings/api-key-player.ts';
import { fireOnDocument, installFakeDom } from './fake-dom.ts';
import { stubFrames } from './key-steps-frames.ts';

beforeEach(installFakeDom);
afterEach(() => vi.unstubAllGlobals());

function setHidden(hidden: boolean): void {
  (document as unknown as { hidden: boolean }).hidden = hidden;
  fireOnDocument('visibilitychange');
}

function play(options: { reducedMotion?: boolean; inUse?: () => boolean } = {}) {
  const frames = stubFrames(options);
  const ended = new AbortController();
  const seen: KeyStepsState[] = [];
  const start = keyStepsStart();
  const player = new KeyStepsPlayer(
    start,
    (state) => seen.push(state),
    ended.signal,
    options.inUse,
  );
  return { frames, ended, seen, player, start, now: () => seen.at(-1) ?? start };
}

describe('the clock of the key steps', () => {
  it('plays from the start and begins again after the last step', () => {
    const { frames, now } = play();
    frames.frame(1000);
    expect(now()).toEqual({ timeMs: 0, playing: true });
    frames.frame(1500);
    expect(now().timeMs).toBe(500);
    frames.frame(1000 + 17_000 + 200);
    expect(now().timeMs).toBe(200);
  });

  it('does not start by itself with reduced motion: the first step at 90 %', () => {
    const { frames, player, start, now } = play({ reducedMotion: true });
    expect(start).toEqual({ timeMs: 3060, playing: false });
    expect(frames.waiting()).toBe(0);
    player.toggle();
    expect(now().playing).toBe(true);
    expect(frames.waiting()).toBe(1);
  });

  it('pauses and goes on where it was, however long the pause', () => {
    const { frames, player, now } = play();
    frames.frame(0);
    frames.frame(700);
    player.toggle();
    expect(now()).toEqual({ timeMs: 700, playing: false });
    expect(frames.waiting()).toBe(0);
    player.toggle();
    frames.frame(90_000);
    frames.frame(90_100);
    expect(now().timeMs).toBe(800);
  });

  it('goes to the start of a step while playing, and to 90 % of it while paused', () => {
    const { player, frames, now } = play();
    player.show(3);
    expect(now()).toEqual({ timeMs: 10_200, playing: true });
    expect(frames.waiting()).toBe(1);
    player.toggle();
    player.show(1);
    expect(now()).toEqual({ timeMs: 6460, playing: false });
    expect(frames.waiting()).toBe(0);
  });

  it('stands still while the window is hidden', () => {
    const { frames, now } = play();
    frames.frame(0);
    frames.frame(300);
    setHidden(true);
    expect(frames.waiting()).toBe(0);
    setHidden(false);
    frames.frame(60_000);
    frames.frame(60_050);
    expect(now()).toEqual({ timeMs: 350, playing: true });
  });

  it('stays paused when the window comes back', () => {
    const { frames, player } = play();
    player.toggle();
    setHidden(true);
    setHidden(false);
    expect(frames.waiting()).toBe(0);
  });

  it('ends with its signal, for good', () => {
    const { frames, ended, player } = play();
    frames.frame(0);
    ended.abort();
    expect(frames.waiting()).toBe(0);
    player.show(2);
    setHidden(false);
    expect(frames.waiting()).toBe(0);
  });

  it('ends once it is no longer in use', () => {
    let inUse = true;
    const { frames, seen } = play({ inUse: () => inUse });
    frames.frame(0);
    inUse = false;
    frames.frame(100);
    expect(seen).toHaveLength(1);
    expect(frames.waiting()).toBe(0);
  });

  it('names the button of a step', () => {
    expect(keyStepLabel(0)).toBe('Step 1: Click your picture, then Settings');
  });
});
