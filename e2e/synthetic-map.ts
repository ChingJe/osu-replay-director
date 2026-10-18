// A short synthetic beatmap for the playback tests: three circles, a slider
// with one tick, a break and a spinner, with a generated click track as its
// audio.
// Everything is made at test time; nothing here is a third-party asset.

/** Beat length of the map (120 BPM), in ms. */
const BEAT = 500;

/**
 * The map's maximum combo, counted by hand from the objects below (not by
 * the engine): 3 circles, the slider's head, tick and tail, and the spinner.
 */
export const SYNTHETIC_MAX_COMBO = 3 + 3 + 1;
/** Circles, the slider and the spinner. */
export const SYNTHETIC_OBJECT_COUNT = 5;

/** When the objects are, for screenshots. */
export const SYNTHETIC_TIMES = {
  circles: 1500,
  /** The slider runs from 2500 to 3500 ms; its tick is at 3000. */
  sliderMiddle: 3050,
  /** The spinner runs from 4500 to 6500 ms. */
  spinnerMiddle: 5600,
} as const;

export function syntheticOsuFile(audio: string, version = 'Auto Test'): string {
  return [
    'osu file format v14',
    '',
    '[General]',
    `AudioFilename: ${audio}`,
    'AudioLeadIn: 0',
    'Mode: 0',
    '',
    '[Metadata]',
    'Title:Synthetic Song',
    'Artist:Synthetic Artist',
    'Creator:Test Mapper',
    `Version:${version}`,
    '',
    '[Difficulty]',
    'HPDrainRate:4',
    'CircleSize:4',
    'OverallDifficulty:6',
    'ApproachRate:8',
    // 140 osu! pixels per beat: the 280-pixel slider lasts two beats.
    'SliderMultiplier:1.4',
    'SliderTickRate:1',
    '',
    '[Events]',
    // A break between the slider and the spinner, marked on the timeline.
    '2,3600,4400',
    '',
    '[TimingPoints]',
    `0,${BEAT},4,1,0,70,1,0`,
    '',
    '[HitObjects]',
    '100,100,1000,5,0,0:0:0:0:',
    '220,140,1500,1,2,0:0:0:0:',
    '340,100,2000,1,0,0:0:0:0:',
    '100,260,2500,2,0,L|380:260,1,280',
    '256,192,4500,12,0,6500,0:0:0:0:',
    '',
  ].join('\n');
}

/**
 * A 16-bit mono PCM WAV of `durationMs` with a short 880 Hz click on every
 * beat, so that the music can be heard against the hit sounds.
 */
export function clickTrackWav(durationMs: number, sampleRate = 22050): Buffer {
  const samples = Math.round((sampleRate * durationMs) / 1000);
  const dataBytes = samples * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  const clickSamples = Math.round(sampleRate * 0.03);
  for (let i = 0; i < samples; i++) {
    const sinceBeat = i % Math.round((sampleRate * BEAT) / 1000);
    const value =
      sinceBeat < clickSamples
        ? Math.sin((2 * Math.PI * 880 * i) / sampleRate) * 0.3 * (1 - sinceBeat / clickSamples)
        : 0;
    wav.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return wav;
}
