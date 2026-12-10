import { describe, expect, it } from 'vitest';
import {
  autoKeyFrames,
  createGame,
  framesFromInputs,
  framesWithUpdates,
  generateAutoInputs,
} from '@ord/core';
import type { HitSoundInfo, ProcessedBeatmap } from '@ord/core';
import { loopSpans } from '../src/export/audio/loops.ts';
import type { LoopSpan } from '../src/export/audio/loops.ts';
import { PlaybackSession } from '../src/playback/session.ts';
import type { SessionHitSounds, SessionMusic } from '../src/playback/session.ts';
import { CIRCLE, SLIDER, SPINNER, makeMap } from './play-helpers.ts';

const STEP = 10;

/** A clock the test moves by hand. */
class StepMusic implements SessionMusic {
  time = 0;
  isPlaying = false;
  currentTime(): number {
    return this.time;
  }
  contextTimeAt(): number | null {
    return null;
  }
  pause(): void {
    this.isPlaying = false;
  }
  resume(): void {
    this.isPlaying = true;
  }
  seek(time: number): void {
    this.time = time;
  }
  setRate(): void {}
}

/** Records which loops the session keeps playing. */
class LoopRecorder implements SessionHitSounds {
  slide: HitSoundInfo | null = null;
  spinRate: number | null = null;
  private readonly silent = { setRate() {}, setVolume() {}, stop() {} };
  playHitSound() {
    return this.silent;
  }
  playSliderTick() {
    return this.silent;
  }
  playSkinSound() {
    return this.silent;
  }
  startSliderSlide(info: HitSoundInfo): void {
    this.slide = info;
  }
  stopSliderSlide(): void {
    this.slide = null;
  }
  loopSkinSound() {
    this.spinRate = 1;
    return {
      setRate: (rate: number) => {
        this.spinRate = rate;
      },
      setVolume() {},
      stop: () => {
        this.spinRate = null;
      },
    };
  }
}

interface Step {
  time: number;
  slide: HitSoundInfo | null;
  spinRate: number | null;
}

/** What the player's loops do frame by frame, a frame every `STEP` ms from the first input. */
function playerLoops(beatmap: ProcessedBeatmap, spinnerFrequencyModulate: boolean): Step[] {
  const frames = framesFromInputs(generateAutoInputs(beatmap));
  const music = new StepMusic();
  const hitSounds = new LoopRecorder();
  const session = new PlaybackSession({
    beatmap,
    frames,
    keyFrames: autoKeyFrames(frames),
    createGame: () => createGame(beatmap),
    introStart: frames[0]!.time,
    renderer: { render() {}, reset() {} },
    music,
    hitSounds,
    spinnerFrequencyModulate,
  });
  const first = frames[0]!.time;
  session.start(first);
  const steps: Step[] = [];
  const end = beatmap.hitObjects.at(-1)!.endTime + 500;
  for (let k = 1; first + k * STEP <= end; k++) {
    music.time = first + k * STEP;
    session.update();
    steps.push({ time: music.time, slide: hitSounds.slide, spinRate: hitSounds.spinRate });
  }
  return steps;
}

function spansOf(beatmap: ProcessedBeatmap, spinnerFrequencyModulate: boolean): LoopSpan[] {
  const game = createGame(beatmap);
  const frames = framesFromInputs(generateAutoInputs(beatmap));
  return loopSpans(game, framesWithUpdates(frames, game.rules.updates), beatmap, {
    stepMs: STEP,
    spinnerFrequencyModulate,
  });
}

/** The loops of `spans` at `time`, as the player's recorder would show them. */
function stepOf(spans: readonly LoopSpan[], time: number): Step {
  let slide: HitSoundInfo | null = null;
  let spinRate: number | null = null;
  for (const span of spans) {
    if (time < span.start || time >= span.end) continue;
    if (span.kind === 'slide') slide = span.info;
    else spinRate = span.rates.find((step) => step.time === time)?.rate ?? Number.NaN;
  }
  return { time, slide, spinRate };
}

const TWO_SLIDERS = '300,200,4000,2,2,P|340:120|420:200,1,200,2|0,0:0|0:0,0:0:0:0:';

describe('loopSpans', () => {
  for (const modulate of [true, false]) {
    it(`makes the player's decisions at every step (spin pitch ${modulate ? 'rising' : 'steady'})`, () => {
      const beatmap = makeMap([CIRCLE, SLIDER, TWO_SLIDERS, SPINNER]);
      const spans = spansOf(beatmap, modulate);
      const player = playerLoops(beatmap, modulate);
      for (const step of player) expect(stepOf(spans, step.time)).toEqual(step);
      // The play has both kinds, so the comparison means something.
      expect(spans.filter((span) => span.kind === 'slide').length).toBeGreaterThanOrEqual(2);
      expect(spans.filter((span) => span.kind === 'spin')).toHaveLength(1);
    });
  }

  it('records the slides while tracked and the spin with its rising rate', () => {
    const beatmap = makeMap([SLIDER, SPINNER]);
    const spans = spansOf(beatmap, true);
    const slider = beatmap.hitObjects[0]!;
    const slide = spans.find((span) => span.kind === 'slide')!;
    expect(slide.start).toBeGreaterThanOrEqual(slider.time);
    expect(slide.start).toBeLessThan(slider.time + 2 * STEP);
    expect(slide.end).toBeGreaterThan(slider.endTime - 2 * STEP);
    const spin = spans.find((span) => span.kind === 'spin');
    if (spin?.kind !== 'spin') throw new Error('no spin');
    expect(spin.rates[0]!.time).toBe(spin.start);
    expect(spin.rates.at(-1)!.time).toBeLessThan(spin.end);
    expect(spin.rates.at(-1)!.rate).toBeGreaterThan(spin.rates[0]!.rate);
  });

  it('gives nothing without frames', () => {
    const beatmap = makeMap([SLIDER]);
    expect(loopSpans(createGame(beatmap), [], beatmap, { spinnerFrequencyModulate: true })).toEqual(
      [],
    );
  });
});
