import { describe, expect, it } from 'vitest';
import type { MediaFacts, SoundFacts, VideoFacts } from '../src/media/facts.ts';
import { measuredPixelsPerSecond } from '../src/media/estimate.ts';
import { judgeMedia } from '../src/media/judge.ts';
import type { JudgeEnv } from '../src/media/judge.ts';
import type { MediaFact } from '../src/media/inspection.ts';
import { MAX_VIDEO_MS } from '../src/edit/limits.ts';
import { MEDIA_LIMITS } from '../src/media/limits.ts';

const video = (extra: Partial<VideoFacts> = {}): VideoFacts => ({
  codec: 'h264',
  codecId: 'avc1',
  codecName: 'H.264',
  profile: 100,
  profileName: 'High',
  level: '4.2',
  storedWidth: 1920,
  storedHeight: 1080,
  width: 1920,
  height: 1080,
  orientation: 0,
  unsupportedTurn: false,
  bitDepth: 8,
  chroma: '4:2:0',
  progressive: true,
  colour: null,
  dolbyVision: false,
  alpha: false,
  frameRate: { average: 30, min: 30, max: 30, variable: false },
  frames: 1800,
  encrypted: false,
  packed: false,
  ...extra,
});

const aac = (index = 0, extra: Partial<SoundFacts> = {}): SoundFacts => ({
  index,
  codec: 'aac',
  codecId: 'mp4a',
  codecName: 'AAC LC',
  direct: true,
  channels: 2,
  sampleRate: 48000,
  bitDepth: null,
  name: null,
  language: null,
  encrypted: false,
  ...extra,
});

const media = (extra: Partial<MediaFacts> = {}): MediaFacts => ({
  kind: 'video',
  container: 'mp4',
  fragmented: false,
  durationMs: 60_000,
  video: video(),
  sounds: [aac()],
  image: null,
  problem: null,
  ...extra,
});

const FULL = {
  media: {
    filters: { zscale: true, tonemap: true, bwdif: true, amix: true },
    encoders: { libx264: true, libopenh264: false, aac: true },
    heic: true,
    ffprobe: null,
  },
  hardwareH264: false,
} as const;

const env = (extra: Partial<JudgeEnv> = {}): JudgeEnv => ({
  ffmpeg: FULL,
  bytes: 50_000_000,
  local: true,
  prefs: { linkAboveBytes: 1024 ** 3, sounds: 'each', quality: 'balanced' },
  pageUnsupported: { video: false, sounds: [] },
  convertPixelsPerSecond: null,
  ...extra,
});

const verdicts = (facts: MediaFacts, e = env()) =>
  Object.fromEntries(
    judgeMedia(facts, e).facts.map((f) => [f.property + (f.sound ?? ''), f.verdict]),
  );

const find = (facts: MediaFacts, property: MediaFact['property'], e = env()) =>
  judgeMedia(facts, e).facts.find((f) => f.property === property)!;

describe('judgeMedia: what is read as it is', () => {
  it('reads H.264 in an MP4 with AAC sound, and can link it', () => {
    const judged = judgeMedia(media(), env());
    expect(judged).toMatchObject({
      kind: 'video',
      outcome: 'ready',
      blockedBy: null,
      refusal: null,
      conversion: null,
      linkable: true,
      shown: { width: 1920, height: 1080 },
      durationMs: 60_000,
    });
    expect(judged.facts.every((fact) => fact.verdict === 'direct')).toBe(true);
    expect(judged.facts.map((fact) => fact.property)).toEqual([
      'container',
      'video',
      'picture',
      'size',
      'frameRate',
      'color',
      'length',
      'sound',
    ]);
    expect(find(media(), 'video').value).toBe('H.264 High @ L4.2');
    expect(find(media(), 'length').value).toBe('1:00');
    expect(judged.sounds).toEqual([
      {
        index: 0,
        name: 'Track 1',
        codec: 'AAC LC',
        channels: 2,
        sampleRate: 48000,
        verdict: 'direct',
      },
    ]);
  });

  it('reads VP8, VP9 profile 0 and AV1 in Matroska and WebM, and H.264 profiles from Baseline to High 4:4:4', () => {
    for (const [container, codec] of [
      ['webm', 'vp8'],
      ['webm', 'vp9'],
      ['matroska', 'av1'],
      ['mov', 'h264'],
    ] as const) {
      const judged = judgeMedia(
        media({ container, video: video({ codec, profile: codec === 'h264' ? 100 : 0 }) }),
        env(),
      );
      expect(judged.outcome, `${container} ${codec}`).toBe('ready');
    }
    for (const profile of [66, 77, 88, 100]) {
      expect(judgeMedia(media({ video: video({ profile }) }), env()).outcome).toBe('ready');
    }
    expect(verdicts(media({ video: video({ profile: 118 }) })).video).toBe('convert');
  });

  it('reads a rotation tag and a variable frame rate, and says so', () => {
    const turned = media({
      video: video({
        orientation: 5,
        width: 1080,
        height: 1920,
        storedWidth: 1920,
        storedHeight: 1080,
        frameRate: { average: 29.98, min: 12, max: 60, variable: true },
      }),
    });
    expect(judgeMedia(turned, env()).outcome).toBe('ready');
    expect(find(turned, 'size').value).toBe('1080 × 1920');
    expect(find(turned, 'size').note).toBe('stored as 1920 × 1080 with a rotation tag');
    expect(find(turned, 'frameRate').value).toBe('29.98 fps average · variable (12–60)');
  });

  it('reads files with no sound and without a length', () => {
    const judged = judgeMedia(media({ sounds: [], durationMs: null }), env());
    expect(judged.outcome).toBe('ready');
    expect(judged.defaults.sounds).toEqual({ tracks: [], mix: false });
    expect(judged.facts.some((fact) => fact.property === 'length')).toBe(false);
  });
});

describe('judgeMedia: what is converted, and why', () => {
  it('converts HEVC, ProRes and other codecs', () => {
    for (const codec of ['hevc', 'prores', 'dnxhd', 'mpeg4', 'mjpeg', 'other'] as const) {
      const judged = judgeMedia(media({ video: video({ codec, codecName: codec }) }), env());
      expect(judged.outcome, codec).toBe('convert');
      expect(judged.facts.find((fact) => fact.property === 'video')?.reason?.title).toBeTruthy();
    }
  });

  it('converts 10-bit, 4:2:2 and 4:4:4 video, with the reason in Color', () => {
    for (const extra of [
      { bitDepth: 10 },
      { chroma: '4:2:2' as const },
      { chroma: '4:4:4' as const },
    ]) {
      const facts = media({ video: video(extra) });
      expect(verdicts(facts).color).toBe('convert');
      expect(verdicts(facts).video).toBe('direct');
      expect(judgeMedia(facts, env()).outcome).toBe('convert');
    }
    expect(find(media({ video: video({ bitDepth: 10 }) }), 'color').value).toBe(
      '10-bit 4:2:0 · SDR',
    );
  });

  it('words the colour of a ProRes file by what its kind says and leaves out what is not known', () => {
    const prores = (codecId: string): VideoFacts =>
      video({ codec: 'prores', codecId, bitDepth: null, chroma: null });
    expect(find(media({ video: prores('apch') }), 'color').value).toBe('10-bit 4:2:2 · SDR');
    expect(find(media({ video: prores('ap4h') }), 'color').value).toBe('10-bit 4:4:4 · SDR');
    // Nothing known of the pixels: only what is known of the colour is said.
    const unknown = video({ codec: 'vp9', codecId: 'vp09', bitDepth: null, chroma: null });
    expect(find(media({ video: unknown }), 'color').value).not.toMatch(/unknown/i);
  });

  it('converts PQ, HLG, BT.2020 and Dolby Vision with tone mapping', () => {
    const hlg = video({
      codec: 'hevc',
      codecName: 'HEVC',
      bitDepth: 10,
      colour: { primaries: 9, transfer: 18, matrix: 9, fullRange: false },
    });
    const judged = judgeMedia(media({ container: 'mov', video: hlg }), env());
    expect(judged.conversion?.label).toBe('HEVC HDR QuickTime MOV → H.264 SDR MP4');
    expect(find(media({ video: hlg }), 'color')).toMatchObject({
      value: '10-bit 4:2:0 · HDR (HLG)',
      verdict: 'convert',
    });
    const pq = video({ colour: { primaries: 1, transfer: 16, matrix: 1, fullRange: null } });
    expect(find(media({ video: pq }), 'color').value).toContain('HDR (PQ)');
    const wide = video({ colour: { primaries: 9, transfer: 1, matrix: 9, fullRange: null } });
    expect(find(media({ video: wide }), 'color').reason?.title).toBe('HDR');
    const dolby = video({ dolbyVision: true });
    expect(find(media({ video: dolby }), 'color').value).toContain('Dolby Vision');
  });

  it('says when this ffmpeg cannot tone map', () => {
    const hdr = media({
      video: video({ colour: { primaries: 9, transfer: 16, matrix: 9, fullRange: null } }),
    });
    const without = {
      ...FULL,
      media: { ...FULL.media, filters: { ...FULL.media.filters, zscale: false } },
    };
    const judged = judgeMedia(hdr, env({ ffmpeg: without }));
    expect(judged.outcome).toBe('convert');
    expect(judged.facts.find((fact) => fact.property === 'color')?.reason?.detail).toMatch(
      /washed out/,
    );
  });

  it('converts interlaced video, pictures larger than 3,840 pixels and rates over 240 fps', () => {
    expect(verdicts(media({ video: video({ progressive: false }) })).picture).toBe('convert');
    expect(
      verdicts(
        media({
          video: video({ width: 4096, height: 2160, storedWidth: 4096, storedHeight: 2160 }),
        }),
      ).size,
    ).toBe('convert');
    expect(
      verdicts(
        media({
          video: video({ frameRate: { average: 480, min: 480, max: 480, variable: false } }),
        }),
      ).frameRate,
    ).toBe('convert');
    expect(
      verdicts(
        media({
          video: video({ frameRate: { average: 240, min: 240, max: 240, variable: false } }),
        }),
      ).frameRate,
    ).toBe('direct');
  });

  it('lists what converting also does', () => {
    const judged = judgeMedia(
      media({
        video: video({
          codec: 'hevc',
          orientation: 5,
          progressive: false,
          alpha: true,
          width: 4096,
          height: 2160,
          frameRate: { average: 30, min: 12, max: 60, variable: true },
        }),
      }),
      env(),
    );
    expect(judged.conversion?.also).toEqual([
      'Rotation applied',
      'Frame rate made constant (30 fps)',
      'Deinterlaced',
      'Scaled down to 3840 pixels a side',
      'Transparency dropped',
    ]);
  });

  it('converts sound the decoder may not read, and what the browser says it cannot decode', () => {
    const facts = media({
      sounds: [aac(0), aac(1, { codec: 'ac3', codecName: 'AC-3', direct: false, channels: 6 })],
    });
    expect(verdicts(facts)).toMatchObject({ sound0: 'direct', sound1: 'convert' });
    expect(find(facts, 'sound').value).toBe('AAC LC · stereo · 48 kHz');
    const page = env({ pageUnsupported: { video: false, sounds: [0] } });
    expect(verdicts(facts, page).sound0).toBe('convert');
    expect(verdicts(media(), env({ pageUnsupported: { video: true, sounds: [] } })).video).toBe(
      'convert',
    );
    expect(judgeMedia(facts, page).sounds.map((sound) => sound.verdict)).toEqual([
      'convert',
      'convert',
    ]);
  });

  it('converts containers that are only recognized', () => {
    const avi = media({
      kind: 'other',
      container: 'avi',
      video: null,
      sounds: [],
      durationMs: null,
    });
    const judged = judgeMedia(avi, env());
    expect(judged).toMatchObject({ kind: 'other', outcome: 'convert', linkable: false });
    expect(judged.conversion?.label).toBe('AVI → H.264 MP4');
  });

  it('converts a plain sound file longer than an hour to M4A, not a shorter one', () => {
    const wav = (durationMs: number) =>
      media({
        kind: 'audio',
        container: 'wav',
        video: null,
        durationMs,
        sounds: [aac(0, { codec: 'pcm', codecName: 'WAV', codecId: 'wav' })],
      });
    expect(judgeMedia(wav(59 * 60_000), env()).outcome).toBe('ready');
    const long = judgeMedia(wav(90 * 60_000), env());
    expect(long).toMatchObject({ outcome: 'convert', kind: 'audio' });
    expect(long.conversion?.label).toBe('WAV → M4A (AAC)');
  });

  it('converts HEIF pictures to PNG, and animated ones to video; reads small PNGs', () => {
    const image = (format: string, extra = {}) =>
      media({
        kind: 'image',
        container: format,
        video: null,
        sounds: [],
        durationMs: null,
        image: {
          format,
          width: 4032,
          height: 3024,
          frames: 1,
          sequence: false,
          colour: null,
          ...extra,
        },
      });
    expect(judgeMedia(image('heif'), env())).toMatchObject({
      outcome: 'convert',
      shown: { width: 4032, height: 3024 },
    });
    expect(judgeMedia(image('heif'), env()).conversion?.label).toBe('HEIF → PNG');
    expect(judgeMedia(image('avif', { sequence: true }), env()).conversion?.label).toBe(
      'AVIF → PNG (video)',
    );
    expect(judgeMedia(image('png', { width: 100, height: 100 }), env()).outcome).toBe('ready');
    expect(judgeMedia(image('png', { width: 9000, height: 100 }), env()).outcome).toBe('convert');
    expect(judgeMedia(image('jpeg', { width: 8000, height: 6000 }), env()).outcome).toBe('convert');
  });
});

describe('judgeMedia: no ffmpeg, a weak one, and files that are refused', () => {
  it('blocks what must be converted when there is no ffmpeg, and marks it red', () => {
    const hevc = media({ video: video({ codec: 'hevc' }) });
    const judged = judgeMedia(hevc, env({ ffmpeg: null }));
    expect(judged).toMatchObject({ outcome: 'blocked', blockedBy: 'noFfmpeg', linkable: false });
    expect(judged.facts.find((fact) => fact.property === 'video')?.verdict).toBe('blocked');
    expect(judged.facts.find((fact) => fact.property === 'container')?.verdict).toBe('direct');
    // What is read as it is does not need ffmpeg.
    expect(judgeMedia(media(), env({ ffmpeg: null })).outcome).toBe('ready');
  });

  it('blocks when the ffmpeg cannot write H.264 or AAC, unless a hardware encoder can', () => {
    const hevc = media({ video: video({ codec: 'hevc' }) });
    const none = {
      media: { ...FULL.media, encoders: { libx264: false, libopenh264: false, aac: true } },
      hardwareH264: false,
    };
    // There is an ffmpeg: it is not said to be missing.
    expect(judgeMedia(hevc, env({ ffmpeg: none }))).toMatchObject({
      outcome: 'blocked',
      blockedBy: 'noEncoder',
    });
    expect(judgeMedia(hevc, env({ ffmpeg: { ...none, hardwareH264: true } })).outcome).toBe(
      'convert',
    );
    const open = {
      ...none,
      media: { ...none.media, encoders: { libx264: false, libopenh264: true, aac: true } },
    };
    expect(judgeMedia(hevc, env({ ffmpeg: open })).outcome).toBe('convert');
    const noAac = {
      ...FULL,
      media: { ...FULL.media, encoders: { ...FULL.media.encoders, aac: false } },
    };
    expect(judgeMedia(hevc, env({ ffmpeg: noAac })).blockedBy).toBe('noEncoder');
  });

  it('blocks HEIC with an ffmpeg older than 7.1', () => {
    const heif = media({
      kind: 'image',
      container: 'heif',
      video: null,
      sounds: [],
      durationMs: null,
      image: { format: 'heif', width: 10, height: 10, frames: 1, sequence: false, colour: null },
    });
    const old = { ...FULL, media: { ...FULL.media, heic: false } };
    expect(judgeMedia(heif, env({ ffmpeg: old }))).toMatchObject({
      outcome: 'blocked',
      blockedBy: 'oldFfmpeg',
    });
    expect(judgeMedia(heif, env({ ffmpeg: null })).blockedBy).toBe('noFfmpeg');
  });

  it('refuses files that are damaged, encrypted, too long or not media', () => {
    const refusal = (facts: MediaFacts) => judgeMedia(facts, env());
    expect(refusal(media({ problem: 'The video file is damaged (x).' }))).toMatchObject({
      outcome: 'refused',
      refusal: 'The video file is damaged (x).',
      facts: [],
    });
    expect(refusal(media({ video: video({ encrypted: true }) })).refusal).toMatch(/encrypted/);
    expect(refusal(media({ sounds: [aac(0, { encrypted: true })] })).refusal).toMatch(/encrypted/);
    // The longest file is the longest video the program makes, so that a file is placed whole.
    expect(MEDIA_LIMITS.durationMs).toBe(MAX_VIDEO_MS);
    expect(refusal(media({ durationMs: 6 * 3_600_000 + 1 })).refusal).toBe(
      'The file is longer than 6 hours, the longest video this program makes.',
    );
    expect(refusal(media({ durationMs: 12 * 3_600_000 })).outcome).toBe('refused');
    expect(refusal(media({ durationMs: 6 * 3_600_000 })).outcome).toBe('ready');
    expect(refusal(media({ video: video({ frames: 6 * 3600 * 240 + 1 }) })).outcome).toBe(
      'refused',
    );
    expect(
      refusal(media({ kind: 'unknown', container: '', video: null, sounds: [] })).outcome,
    ).toBe('refused');
  });
});

describe('judgeMedia: a file that does not say what it needs', () => {
  it('converts VP9 profile 1 and 3, which are never 4:2:0 8-bit, when the file does not say the chroma', () => {
    for (const profile of [1, 3]) {
      const facts = media({
        container: 'webm',
        video: video({ codec: 'vp9', profile, bitDepth: 8, chroma: null }),
      });
      expect(judgeMedia(facts, env()).outcome, `profile ${profile}`).toBe('convert');
      expect(find(facts, 'color').reason?.title).toBe('Color format');
    }
    // Profile 0 says it itself.
    const plain = media({
      container: 'webm',
      video: video({ codec: 'vp9', profile: 0, bitDepth: null, chroma: null }),
    });
    expect(judgeMedia(plain, env()).outcome).toBe('ready');
  });

  it('converts H.264 High 10 and High 4:2:2 whose parameter set could not be read, not Baseline to High', () => {
    for (const profile of [110, 122, 244]) {
      const facts = media({
        video: video({ profile, bitDepth: null, chroma: null, progressive: null }),
      });
      expect(judgeMedia(facts, env()).outcome, `profile ${profile}`).toBe('convert');
    }
    for (const profile of [66, 77, 88, 100]) {
      const facts = media({ video: video({ profile, bitDepth: null, chroma: null }) });
      expect(judgeMedia(facts, env()).outcome, `profile ${profile}`).toBe('ready');
    }
    // AV1 says its depth in its record; without it, no guess.
    expect(
      judgeMedia(
        media({ container: 'webm', video: video({ codec: 'av1', profile: 0, bitDepth: null }) }),
        env(),
      ).outcome,
    ).toBe('convert');
  });

  it('refuses a video of no pixels', () => {
    const facts = media({ video: video({ width: 0, height: 0 }) });
    expect(judgeMedia(facts, env())).toMatchObject({
      outcome: 'refused',
      refusal: 'The video has no pixels.',
    });
  });
});

describe('judgeMedia: the defaults and the estimates', () => {
  it('links big local files that are read as they are, and copies the rest', () => {
    const big = env({ bytes: 2 * 1024 ** 3 });
    expect(judgeMedia(media(), big).defaults.store).toBe('link');
    expect(judgeMedia(media(), env({ ...big, local: false })).defaults.store).toBe('copy');
    expect(judgeMedia(media(), env({ bytes: 1024 ** 3 })).defaults.store).toBe('copy');
    const never = env({
      bytes: 2 * 1024 ** 3,
      prefs: { linkAboveBytes: 0, sounds: 'each', quality: 'balanced' },
    });
    expect(judgeMedia(media(), never).defaults.store).toBe('copy');
    // A file that is converted cannot be linked.
    const hevc = media({ video: video({ codec: 'hevc' }) });
    expect(judgeMedia(hevc, big)).toMatchObject({ linkable: false, defaults: { store: 'copy' } });
  });

  it('takes the sound choice, the quality and the source monitor from the settings and the length', () => {
    const two = media({ sounds: [aac(0), aac(1)], durationMs: 11 * 60_000 });
    const choose = (sounds: 'each' | 'first' | 'mixed' | 'none') =>
      judgeMedia(two, env({ prefs: { linkAboveBytes: 1, sounds, quality: 'high' } })).defaults;
    expect(choose('each')).toMatchObject({
      sounds: { tracks: [0, 1], mix: false },
      quality: 'high',
      openSource: true,
    });
    expect(choose('first').sounds).toEqual({ tracks: [0], mix: false });
    expect(choose('mixed').sounds).toEqual({ tracks: [0, 1], mix: true });
    expect(choose('none').sounds).toEqual({ tracks: [], mix: false });
    expect(judgeMedia(media({ durationMs: 10 * 60_000 }), env()).defaults.openSource).toBe(false);
  });

  it('estimates larger and slower for better quality, and smaller at half size', () => {
    const judged = judgeMedia(media({ video: video({ codec: 'hevc' }) }), env());
    const estimates = judged.conversion!.estimates;
    expect(estimates.high.full.bytes).toBeGreaterThan(estimates.balanced.full.bytes);
    expect(estimates.balanced.full.bytes).toBeGreaterThan(estimates.efficient.full.bytes);
    expect(estimates.high.full.seconds).toBeGreaterThan(estimates.efficient.full.seconds);
    expect(estimates.balanced.half.bytes).toBeLessThan(estimates.balanced.full.bytes);
    expect(estimates.balanced.half.seconds).toBeLessThan(estimates.balanced.full.seconds);
    const fast = judgeMedia(
      media({ video: video({ codec: 'hevc' }) }),
      env({ convertPixelsPerSecond: 400_000_000 }),
    );
    expect(fast.conversion!.estimates.balanced.full.seconds).toBeLessThan(
      estimates.balanced.full.seconds,
    );
  });
});

describe('measuredPixelsPerSecond', () => {
  const facts = (over: Partial<MediaFacts> = {}): MediaFacts => ({
    kind: 'video',
    container: 'mov',
    fragmented: false,
    durationMs: 60_000,
    video: video(),
    sounds: [],
    image: null,
    problem: null,
    ...over,
  });

  it('tells how fast a conversion ran, so that the next estimate takes the same time', () => {
    // A minute of 1080p at 30 fps (3.7 billion pixels) in 31 seconds (one is the fixed part).
    const speed = measuredPixelsPerSecond(facts(), 'balanced', false, 31_000)!;
    expect(speed).toBe(Math.round((60 * 1920 * 1080 * 30) / 30));
    const estimated = judgeMedia(
      facts({ container: 'avi' }),
      env({ convertPixelsPerSecond: speed }),
    );
    expect(estimated.conversion!.estimates.balanced.full.seconds).toBe(31);
  });

  it('counts the quality and the size, and says nothing when there is little to measure from', () => {
    const balanced = measuredPixelsPerSecond(facts(), 'balanced', false, 61_000)!;
    // The high quality takes twice the time at the same speed: the same run means a faster computer.
    expect(measuredPixelsPerSecond(facts(), 'high', false, 61_000)).toBe(balanced * 2);
    // Half the size is a quarter of the pixels.
    expect(measuredPixelsPerSecond(facts(), 'balanced', true, 61_000)).toBe(
      Math.round(balanced / 4),
    );
    expect(measuredPixelsPerSecond(facts(), 'balanced', false, 1500)).toBeNull();
    expect(measuredPixelsPerSecond(facts({ video: null }), 'balanced', false, 31_000)).toBeNull();
    expect(
      measuredPixelsPerSecond(facts({ durationMs: null }), 'balanced', false, 31_000),
    ).toBeNull();
  });
});
