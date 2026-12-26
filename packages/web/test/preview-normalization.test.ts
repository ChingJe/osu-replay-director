/**
 * The loudness normalisation of the preview is the export's: once the gain of the whole mix is
 * known, the sound the stream plays is the export's mix times that gain, sample for sample.
 */
import { PerPlay } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { mixPlanOf } from '../src/export/audio/audio-plan.ts';
import type { PlaySounds } from '../src/export/audio/audio-plan.ts';
import { measureLoudness, normalizationGain } from '../src/export/audio/loudness.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import { mix } from '../src/export/audio/mixer.ts';
import { MixFeeder } from '../src/studio/preview/mix-feeder.ts';
import { PREVIEW_RATE, PreviewStream } from '../src/studio/preview/preview-stream.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

function click(): Pcm {
  const data = new Float32Array(2400);
  for (let i = 0; i < data.length; i++) {
    data[i] = 0.5 * Math.exp(-i / 400) * Math.sin((2 * Math.PI * 1500 * i) / PREVIEW_RATE);
  }
  return { sampleRate: PREVIEW_RATE, channels: [data] };
}

function sounds(): PlaySounds {
  const hits = [];
  for (let time = FACTS.play.start + 100; time < FACTS.play.end; time += 120) {
    hits.push({ time, action: { type: 'skin', name: 'combobreak' } as const });
  }
  return {
    sounds: hits,
    loops: [],
    samplesOf: () => [{ url: 'click', gain: 1 }],
    failSound: null,
    storyboardSample: () => null,
    skinOnly: { samplesOf: () => [{ url: 'click', gain: 1 }], failSound: null },
    speed: { rate: 1, pitch: 1 },
    skins: new Map(),
    ensureSkins: async () => undefined,
  };
}

const ASSETS = { music: null, samples: new Map([['click', click()]]) };

describe('the preview’s loudness normalisation', () => {
  it('plays the export’s normalised mix once its gain is known', async () => {
    const plan = mixPlanOf({
      timeline: newTimeline(),
      facts: new PerPlay(FACTS),
      frameMs: 1000 / 60,
      offline: new Set(),
      sounds: new PerPlay(sounds()),
      media: { files: new Map() },
      solo: { preview: false, tracks: new Set() },
      range: null,
    });
    const exported = await mix(plan, ASSETS);
    const gain = normalizationGain(measureLoudness(exported), -14);
    expect(gain).not.toBe(1);
    for (const channel of exported.channels) {
      for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
    }

    const feeder = new MixFeeder(ASSETS);
    feeder.begin({ gen: 1, mix: 1, mode: 'seek', first: { plan, fromFrame: 0 }, loop: null });
    const stream = new PreviewStream();
    stream.setPlaying(true);
    stream.setNormalization(gain);
    const heard = [new Float32Array(exported.channels[0]!.length), new Float32Array(1)];
    const right = new Float32Array(480);
    const left = new Float32Array(480);
    let at = 0;
    while (at < heard[0]!.length) {
      feeder.fill(stream.buffered, 20_000, (chunk) => stream.push(chunk));
      const count = Math.min(480, heard[0]!.length - at);
      stream.read(left, right, count);
      heard[0]!.set(left.subarray(0, count), at);
      at += count;
    }
    // After the ramps in (the start of the stream, the gain) the sound is the export's.
    let worst = 0;
    for (let i = 6000; i < heard[0]!.length; i++) {
      worst = Math.max(worst, Math.abs(heard[0]![i]! - exported.channels[0]![i]!));
    }
    expect(worst).toBe(0);
  });

  describe('what the measure reads', () => {
    /** The loudness the preview measures for `timeline`: the export's plan, mixed, before any normalising gain. */
    async function measured(timeline: ReturnType<typeof newTimeline>) {
      const plan = mixPlanOf({
        timeline,
        facts: new PerPlay(FACTS),
        frameMs: 1000 / 60,
        offline: new Set(),
        sounds: new PerPlay(sounds()),
        media: { files: new Map() },
        solo: { preview: false, tracks: new Set() },
        range: null,
      });
      return measureLoudness(await mix(plan, ASSETS));
    }

    it('is of the mix after the track faders: a fader moved by 0.6 dB moves the measure by 0.6 dB', async () => {
      const base = newTimeline();
      const raised = newTimeline();
      for (const track of raised.audio) track.volumeDb = 0.6;
      const before = await measured(base);
      const after = await measured(raised);
      expect(after.integratedLufs - before.integratedLufs).toBeCloseTo(0.6, 2);
      expect(20 * Math.log10(after.samplePeak / before.samplePeak)).toBeCloseTo(0.6, 2);
    });

    it('is of the mix before the normalising gain: the master’s volume and target do not enter it', async () => {
      const base = newTimeline();
      const other = newTimeline();
      other.master.volumeDb = -20;
      other.master.targetLufs = -23;
      expect(base.master.normalize).toBe(true);
      expect(await measured(other)).toEqual(await measured(base));
    });
  });
});
