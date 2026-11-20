/** The check of the sound clock that stops an end-to-end run on a machine whose audio is off. */
import { describe, expect, it } from 'vitest';
import {
  AUDIO_RATE_RANGE,
  AUDIO_SWITCHES,
  audioClockProblem,
  audioClockScript,
} from '../../../test-support/audio-clock.ts';

describe('the sound clock check of the end-to-end runs', () => {
  it('accepts a running context whose clock is at real time', () => {
    expect(audioClockProblem({ state: 'running', rate: 1 })).toBeNull();
    expect(audioClockProblem({ state: 'running', rate: 1.004 })).toBeNull();
    expect(audioClockProblem({ state: 'running', rate: AUDIO_RATE_RANGE.min })).toBeNull();
    expect(audioClockProblem({ state: 'running', rate: AUDIO_RATE_RANGE.max })).toBeNull();
  });

  it('refuses a slow, fast or stalled clock, and says the rate', () => {
    expect(audioClockProblem({ state: 'running', rate: 0.55 })).toContain('0.550x');
    expect(audioClockProblem({ state: 'running', rate: 0.949 })).not.toBeNull();
    expect(audioClockProblem({ state: 'running', rate: 1.051 })).not.toBeNull();
    expect(audioClockProblem({ state: 'running', rate: 0 })).toContain('0.000x');
    expect(audioClockProblem({ state: 'running', rate: Number.NaN })).not.toBeNull();
  });

  it('refuses a context that did not reach running, whatever its rate', () => {
    expect(audioClockProblem({ state: 'suspended', rate: 1 })).toContain('"suspended"');
    expect(audioClockProblem({ state: 'closed', rate: 1 })).not.toBeNull();
  });

  it('measures a page with an AudioContext and runs the fake output without the host device', () => {
    expect(audioClockScript()).toContain('new AudioContext()');
    expect(AUDIO_SWITCHES).toEqual(['--mute-audio', '--disable-audio-output']);
  });
});
