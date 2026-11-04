/**
 * The plan the studio's preview mixes is the export's plan cut at the playhead: from video time 0
 * it is the export's own, and the sounds of a plan cut at a later time are the sounds of the whole
 * plan there, sample for sample.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import { mixPlanOf } from '../src/export/audio/audio-plan.ts';
import type { MixPlanInput, PlaySounds } from '../src/export/audio/audio-plan.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import { mix } from '../src/export/audio/mixer.ts';
import { MixFeeder, frameOfMs } from '../src/studio/preview/mix-feeder.ts';
import type { FedChunk } from '../src/studio/preview/mix-feeder.ts';
import { PREVIEW_RATE } from '../src/studio/preview/preview-stream.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

/** A click at the mix's rate. */
function click(): Pcm {
  const data = new Float32Array(1200);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.exp(-i / 200) * Math.sin((2 * Math.PI * 1800 * i) / PREVIEW_RATE);
  }
  return { sampleRate: PREVIEW_RATE, channels: [data] };
}

/** Hits every 300 ms of the play, from its start. */
function sounds(): PlaySounds {
  const hits = [];
  for (let time = FACTS.play.start + 300; time < FACTS.play.end; time += 300) {
    hits.push({ time, action: { type: 'skin', name: 'combobreak' } as const });
  }
  return {
    sounds: hits,
    loops: [],
    samplesOf: () => [{ url: 'click', gain: 0.7 }],
    failSound: null,
    speed: { rate: 1, pitch: 1 },
  };
}

function input(range: MixPlanInput['range']): MixPlanInput {
  return {
    timeline: newTimeline(defaultLayout()),
    facts: FACTS,
    layout: defaultLayout(),
    assets: [],
    frameMs: 1000 / 60,
    offline: new Set(),
    sounds: sounds(),
    media: { files: new Map(), gainOf: () => 1 },
    volume: { music: 100, effects: 100 },
    fades: { inMs: range === null ? 1000 : 0, outMs: 2000 },
    solo: { preview: true, tracks: new Set() },
    range,
  };
}

const ASSETS = { music: null, samples: new Map([['click', click()]]) };

function joined(chunks: readonly FedChunk[]): Float32Array {
  const out = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.left.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk.left, at);
    at += chunk.left.length;
  }
  return out;
}

function feed(plan: ReturnType<typeof mixPlanOf>, fromFrame: number): Float32Array {
  const feeder = new MixFeeder(ASSETS);
  feeder.begin({ gen: 1, mode: 'seek', first: { plan, fromFrame }, loop: null });
  const chunks: FedChunk[] = [];
  for (let chunk = feeder.next(); chunk !== null; chunk = feeder.next()) chunks.push(chunk);
  return joined(chunks);
}

describe('the preview’s mix of the time line', () => {
  const total = timelineEnd(input(null).timeline);

  it('from the start is the export’s mix, sample for sample', async () => {
    const plan = mixPlanOf(input(null));
    const exported = await mix(plan, ASSETS);
    const heard = feed(plan, 0);
    expect(heard.length).toBe(exported.channels[0]!.length);
    expect(heard.length).toBe(frameOfMs(total));
    let same = true;
    const expected = exported.channels[0]!;
    for (let i = 0; i < heard.length && same; i++) same = Object.is(heard[i], expected[i]);
    expect(same).toBe(true);
    // The video has sound: the hits are there.
    expect(heard.some((value) => Math.abs(value) > 0.1)).toBe(true);
  });

  it('cut at the playhead has the sounds of the whole mix from there on', async () => {
    const whole = (await mix(mixPlanOf(input(null)), ASSETS)).channels[0]!;
    // Inside the play, well away from the video's own fades: a cut on the sound's frame grid.
    const from = 14_000;
    const fromFrame = frameOfMs(from);
    const range = { start: (fromFrame * 1000) / PREVIEW_RATE, end: total };
    const heard = feed(mixPlanOf(input(range)), fromFrame);
    expect(heard.length).toBe(whole.length - fromFrame);
    // Over the span in which the whole mix has no fade of its own (before the last two seconds): the
    // hits the cut keeps are the whole mix's, bit for bit; the ones that began before it are not in it.
    const until = whole.length - frameOfMs(2500);
    let checked = 0;
    for (let i = frameOfMs(300); i < until - fromFrame; i++) {
      if (!Object.is(heard[i], whole[fromFrame + i])) {
        throw new Error(`The sounds differ ${(i / PREVIEW_RATE).toFixed(3)} s after the cut`);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(PREVIEW_RATE);
    expect(
      heard.slice(frameOfMs(300), until - fromFrame).some((value) => Math.abs(value) > 0.1),
    ).toBe(true);
  });

  it('ends exactly where the whole mix does, with its fade out', async () => {
    const whole = (await mix(mixPlanOf(input(null)), ASSETS)).channels[0]!;
    const from = 14_000;
    const fromFrame = frameOfMs(from);
    const heard = feed(
      mixPlanOf(input({ start: (fromFrame * 1000) / PREVIEW_RATE, end: total })),
      fromFrame,
    );
    const tail = heard.subarray(heard.length - 100);
    const expected = whole.subarray(whole.length - 100);
    for (let i = 0; i < 100; i++) expect(tail[i]).toBeCloseTo(expected[i]!, 6);
    expect(Math.abs(heard.at(-1)!)).toBeLessThan(1e-3);
  });
});
