// The sound output of automated runs, and the check that the sound clock still runs in real
// time. The app's playback follows the Web Audio clock, so a clock that stalls or runs slow
// makes timing-dependent tests fail for reasons that have nothing to do with the code.

/**
 * Chromium switches for automated runs. `--disable-audio-output` makes Chromium play to its fake
 * output, which consumes audio on a timer and never opens the host's audio device. Host audio
 * stacks differ and change (WSLg's PulseAudio bridge, for one, can leave the Web Audio clock
 * running at half speed or stalled after a restart), while the tests are silent anyway;
 * decoding, offline rendering and the context's clock keep working. `--mute-audio` stays so that
 * nothing is audible even where the fake output is not honoured.
 */
export const AUDIO_SWITCHES = ['--mute-audio', '--disable-audio-output'];

/** The rates of the sound clock (audio seconds per wall-clock second) the tests accept. */
export const AUDIO_RATE_RANGE = { min: 0.95, max: 1.05 } as const;

/** How long the preflight lets the sound clock run before reading its rate. */
export const AUDIO_PROBE_MS = 1500;

/** What the preflight read from a page's `AudioContext`. */
export interface AudioClockReading {
  /** The context's state after it was asked to resume. */
  state: string;
  /** Audio seconds elapsed per wall-clock second over the measured stretch. */
  rate: number;
}

/**
 * Why the sound clock is not fit for the tests, or null when it is: the context did not reach
 * `running`, or its rate is outside {@link AUDIO_RATE_RANGE}.
 */
export function audioClockProblem(reading: AudioClockReading): string | null {
  if (reading.state !== 'running') {
    return `the AudioContext is "${reading.state}", not "running"`;
  }
  const { min, max } = AUDIO_RATE_RANGE;
  if (!Number.isFinite(reading.rate) || reading.rate < min || reading.rate > max) {
    return `the sound clock runs at ${reading.rate.toFixed(3)}x real time (accepted: ${min} to ${max})`;
  }
  return null;
}

/**
 * A script for a page that measures the sound clock: resumes an `AudioContext`, lets it run for
 * `AUDIO_PROBE_MS`, and answers an {@link AudioClockReading}.
 */
export function audioClockScript(): string {
  return `(async () => {
    const context = new AudioContext();
    await context.resume().catch(() => {});
    // Reading starts once the clock has begun, so the start-up of the device is not counted.
    const deadline = performance.now() + 3000;
    while (context.state === 'running' && context.currentTime === 0 && performance.now() < deadline)
      // allow-timer: the page's own clock is what is measured
      await new Promise((resolve) => setTimeout(resolve, 20));
    const audio0 = context.currentTime;
    const wall0 = performance.now();
    // allow-timer: the clock runs for a set time and is compared with the wall clock
    await new Promise((resolve) => setTimeout(resolve, ${AUDIO_PROBE_MS}));
    const rate = (context.currentTime - audio0) / ((performance.now() - wall0) / 1000);
    const state = context.state;
    await context.close().catch(() => {});
    return { state, rate };
  })()`;
}
