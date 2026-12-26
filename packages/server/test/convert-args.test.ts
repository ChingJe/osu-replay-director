import type { FfmpegMediaSupport, MediaFacts, VideoFacts } from '@ord/core';
import { describe, expect, it } from 'vitest';
import {
  constantFrameRate,
  copyMark,
  convertArguments,
  convertedKind,
  convertedSounds,
  hasFpsMode,
  convertedSize,
  pictureFit,
} from '../src/media/convert-args.ts';
import type { ConvertRequest } from '../src/media/convert-args.ts';

const ALL_TOOLS: FfmpegMediaSupport = {
  filters: { zscale: true, tonemap: true, bwdif: true, amix: true },
  encoders: { libx264: true, libopenh264: false, aac: true },
  heic: true,
  ffprobe: null,
};

function video(over: Partial<VideoFacts> = {}): VideoFacts {
  return {
    codec: 'h264',
    codecId: 'avc1',
    codecName: 'H.264',
    profile: 100,
    profileName: 'High',
    level: '4.0',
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
    frames: 300,
    encrypted: false,
    packed: false,
    ...over,
  };
}

type SoundFacts = MediaFacts['sounds'][number];

function sound(index: number, over: Partial<SoundFacts> = {}): SoundFacts {
  return {
    index,
    codec: 'aac',
    codecId: 'mp4a',
    codecName: 'AAC LC',
    direct: true,
    channels: 2,
    sampleRate: 48_000,
    bitDepth: null,
    name: null,
    language: null,
    encrypted: false,
    ...over,
  };
}

function facts(over: Partial<MediaFacts> = {}): MediaFacts {
  return {
    kind: 'video',
    container: 'mov',
    fragmented: false,
    durationMs: 10_000,
    video: video(),
    sounds: [sound(0)],
    image: null,
    problem: null,
    ...over,
  };
}

function request(over: Partial<ConvertRequest> & { facts?: MediaFacts } = {}): ConvertRequest {
  return {
    facts: facts(),
    input: 'in.mov',
    output: 'out.mp4',
    options: { quality: 'balanced', size: 'full', sounds: { tracks: [0, 1], mix: false } },
    tools: ALL_TOOLS,
    encoder: 'libx264',
    ...over,
  };
}

/** The value after the option `name` in `args`. */
function after(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
}

const filterOf = (args: readonly string[]): string[] => (after(args, '-vf') ?? '').split(',');

describe('video conversion arguments', () => {
  it('makes an H.264 MP4 at the balanced quality with a key frame every second', () => {
    const args = convertArguments(request());
    expect(args.slice(0, 7)).toEqual([
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostats',
      '-progress',
      'pipe:1',
      '-y',
    ]);
    expect(after(args, '-i')).toBe('in.mov');
    expect(args.at(-1)).toBe('out.mp4');
    expect(after(args, '-c:v')).toBe('libx264');
    expect(after(args, '-preset')).toBe('medium');
    expect(after(args, '-crf')).toBe('20');
    expect(after(args, '-profile:v')).toBe('high');
    expect(after(args, '-bf')).toBe('2');
    expect(after(args, '-pix_fmt')).toBe('yuv420p');
    expect(after(args, '-g')).toBe('30');
    expect(after(args, '-keyint_min')).toBe('30');
    expect(after(args, '-sc_threshold')).toBe('0');
    expect(after(args, '-fps_mode')).toBe('passthrough');
    expect(after(args, '-movflags')).toBe('+faststart');
    expect(after(args, '-map_metadata')).toBe('-1');
    // The picture needs no scaling, tone mapping or deinterlacing.
    expect(filterOf(args)).toEqual(['format=yuv420p']);
    expect(args).not.toContain('-colorspace');
  });

  it('takes the quality: efficient is faster and smaller, high is slower and larger', () => {
    const quality = (name: 'efficient' | 'balanced' | 'high') =>
      convertArguments(
        request({
          options: { quality: name, size: 'full', sounds: { tracks: [0, 1], mix: false } },
        }),
      );
    expect([after(quality('efficient'), '-preset'), after(quality('efficient'), '-crf')]).toEqual([
      'faster',
      '23',
    ]);
    expect([after(quality('high'), '-preset'), after(quality('high'), '-crf')]).toEqual([
      'slow',
      '17',
    ]);
  });

  it('maps HDR to standard range with zscale and tonemap, and tags the result as BT.709', () => {
    const hlg = facts({
      video: video({
        codec: 'hevc',
        colour: { primaries: 9, transfer: 18, matrix: 9, fullRange: false },
      }),
    });
    const args = convertArguments(request({ facts: hlg }));
    expect(filterOf(args).join(',')).toBe(
      'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,' +
        'zscale=t=bt709:m=bt709:r=tv,format=yuv420p',
    );
    expect(after(args, '-colorspace')).toBe('bt709');
    expect(after(args, '-color_primaries')).toBe('bt709');
    expect(after(args, '-color_trc')).toBe('bt709');
  });

  it('still converts HDR with a build that has no zscale, tagged as standard range', () => {
    const pq = facts({
      video: video({ colour: { primaries: 9, transfer: 16, matrix: 9, fullRange: false } }),
    });
    const tools = { ...ALL_TOOLS, filters: { ...ALL_TOOLS.filters, zscale: false } };
    const args = convertArguments(request({ facts: pq, tools }));
    expect(filterOf(args)).toEqual([
      'scale=out_color_matrix=bt709:out_range=tv',
      'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
      'format=yuv420p',
    ]);
    expect(after(args, '-color_trc')).toBe('bt709');
  });

  it("applies the rotation tag by ffmpeg's own autorotate and scales by the size shown", () => {
    // 1080 x 1920 shown, stored as 1920 x 1080 with a tag: no filter of ours, no -noautorotate.
    const phone = facts({
      video: video({
        width: 1080,
        height: 1920,
        storedWidth: 1920,
        storedHeight: 1080,
        orientation: 5,
      }),
    });
    const args = convertArguments(request({ facts: phone }));
    expect(args).not.toContain('-noautorotate');
    expect(filterOf(args)).toEqual(['format=yuv420p']);
  });

  it('makes a variable frame rate constant at a usual rate, or at the average, with a filter', () => {
    const vfr = (average: number) =>
      convertArguments(
        request({
          facts: facts({
            kind: 'other',
            container: 'avi',
            video: video({ frameRate: { average, min: 12, max: 60, variable: true } }),
          }),
        }),
      );
    const a = vfr(29.98);
    expect([after(a, '-fps_mode'), after(a, '-r'), after(a, '-g')]).toEqual([
      'passthrough',
      undefined,
      '30',
    ]);
    const padded = (value: number) => `tpad=stop_mode=clone:stop_duration=${1 / value}`;
    expect(filterOf(a).slice(0, 2)).toEqual([padded(29.97), 'fps=30000/1001']);
    const b = vfr(47.3);
    expect([filterOf(b).slice(0, 2), after(b, '-g')]).toEqual([[padded(47.3), 'fps=47.3'], '47']);
    expect(filterOf(vfr(59.9))[1]).toBe('fps=60000/1001');
    expect(constantFrameRate(24).fraction).toBe('24');
    expect(constantFrameRate(23.98).fraction).toBe('24000/1001');
  });

  it('converts a video faster than 240 fps to 240 fps even when the rate is constant', () => {
    const fast = facts({
      kind: 'other',
      container: 'avi',
      video: video({ frameRate: { average: 480, min: 480, max: 480, variable: false } }),
    });
    const args = convertArguments(request({ facts: fast }));
    expect([after(args, '-fps_mode'), after(args, '-r'), after(args, '-g')]).toEqual([
      'cfr',
      '240',
      '240',
    ]);
    expect(filterOf(args)).toEqual(['format=yuv420p']);
  });

  it('makes a changing rate constant with a filter, and a constant one where the times are kept', () => {
    for (const start of [-0.021, 0, 600, null]) {
      for (const [average, fraction, gop] of [
        [29.98, '30000/1001', '30'],
        [480, '240', '240'],
      ] as const) {
        const variable = average < 100;
        const rates = { average, min: variable ? 12 : 480, max: 480, variable };
        const args = convertArguments(
          request({ facts: facts({ video: video({ frameRate: rates }) }), start }),
        );
        const filtered = variable || (start !== 0 && start !== null);
        expect([after(args, '-fps_mode'), after(args, '-r'), after(args, '-g')]).toEqual([
          filtered ? 'passthrough' : 'cfr',
          filtered ? undefined : fraction,
          gop,
        ]);
        const first = variable ? [`tpad=stop_mode=clone:stop_duration=${1 / 29.97}`] : [];
        expect(filterOf(args).slice(0, -1)).toEqual(
          filtered ? [...first, `fps=${fraction}`] : [],
        );
      }
    }
    const interlaced = video({
      progressive: false,
      frameRate: { ...video().frameRate!, variable: true },
    });
    const args = convertArguments(request({ facts: facts({ video: interlaced }), start: 0 }));
    expect(filterOf(args).slice(0, 3)).toEqual([
      'bwdif=mode=send_frame',
      `tpad=stop_mode=clone:stop_duration=${1 / 30}`,
      'fps=30',
    ]);
  });

  it('marks the options of a copy that keeps the times of the original or makes a changing rate constant', () => {
    const changing = { average: 29.98, min: 12, max: 60, variable: true };
    const steady = { average: 30, min: 30, max: 30, variable: false };
    const mp4 = (frameRate: typeof steady) => facts({ video: video({ frameRate }) });
    expect(copyMark(mp4(steady), 0)).toBe('');
    expect(copyMark(mp4(steady), null)).toBe('');
    expect(copyMark(mp4(steady), 0.021)).toBe('|clock');
    expect(copyMark(mp4(changing), 0)).toBe('|frames');
    expect(copyMark(mp4(changing), null)).toBe('|frames');
    expect(copyMark(mp4(changing), -0.021)).toBe('|clock');
    expect(
      copyMark(
        facts({ container: 'avi', kind: 'other', video: video({ frameRate: changing }) }),
        1.4,
      ),
    ).toBe('|frames');
    expect(copyMark(facts({ kind: 'audio', video: null }), 0)).toBe('');
    expect(copyMark(facts({ kind: 'audio', video: video({ frameRate: changing }) }), 0)).toBe('');
    const fast = { average: 480, min: 480, max: 480, variable: false };
    expect([copyMark(mp4(fast), 0), copyMark(mp4(fast), null), copyMark(mp4(fast), 0.021)]).toEqual(
      ['', '', '|clock'],
    );
  });

  it('deinterlaces first, with bwdif when the build has it and yadif otherwise', () => {
    const interlaced = facts({ video: video({ progressive: false }) });
    expect(filterOf(convertArguments(request({ facts: interlaced })))[0]).toBe(
      'bwdif=mode=send_frame',
    );
    const tools = { ...ALL_TOOLS, filters: { ...ALL_TOOLS.filters, bwdif: false } };
    expect(filterOf(convertArguments(request({ facts: interlaced, tools })))[0]).toBe(
      'yadif=mode=0',
    );
  });

  it('scales a video larger than 3,840 pixels down, and halves on request, always to even sides', () => {
    const big = facts({ video: video({ width: 7680, height: 4320 }) });
    expect(filterOf(convertArguments(request({ facts: big })))[0]).toBe(
      'scale=3840:2160:flags=lanczos',
    );
    const half = convertArguments(
      request({
        options: { quality: 'balanced', size: 'half', sounds: { tracks: [0, 1], mix: false } },
      }),
    );
    expect(filterOf(half)[0]).toBe('scale=960:540:flags=lanczos');
    // Odd sides are made even even when nothing else changes.
    const odd = facts({ video: video({ width: 1281, height: 721 }) });
    expect(filterOf(convertArguments(request({ facts: odd })))[0]).toBe(
      'scale=1282:722:flags=lanczos',
    );
    expect(convertedSize({ width: 3840, height: 2160 }, false)).toEqual({
      width: 3840,
      height: 2160,
    });
    // Past the limit it is scaled into it first, and then halved.
    expect(convertedSize({ width: 2160, height: 7680 }, true)).toEqual({
      width: 540,
      height: 1920,
    });
    expect(convertedSize({ width: 2160, height: 7680 }, false)).toEqual({
      width: 1080,
      height: 3840,
    });
  });

  it('writes sound as AAC at 192 kb/s and 48 kHz, each track on its own, and mixes 5.1 down to stereo', () => {
    const args = convertArguments(request());
    expect(
      args.filter((arg, index) => arg === '-map' && args[index + 1]?.startsWith('0:')),
    ).toHaveLength(2);
    expect(after(args, '-c:a')).toBe('aac');
    expect(after(args, '-b:a')).toBe('192k');
    expect(after(args, '-ar')).toBe('48000');
    expect(args).not.toContain('-ac');
    const surround = facts({ sounds: [sound(0, { channels: 6 })] });
    expect(after(convertArguments(request({ facts: surround })), '-ac')).toBe('2');
  });

  it('chooses the sound tracks: each, one, all mixed into one, or none', () => {
    const two = facts({ sounds: [sound(0), sound(1, { channels: 1 })] });
    const maps = (sounds: ConvertRequest['options']['sounds'], tools = ALL_TOOLS) => {
      const args = convertArguments(
        request({ facts: two, options: { quality: 'balanced', size: 'full', sounds }, tools }),
      );
      return args.flatMap((arg, index) => (arg === '-map' ? [args[index + 1]] : []));
    };
    expect(maps({ tracks: [0, 1], mix: false })).toEqual(['0:v:0', '0:a:0', '0:a:1']);
    expect(maps({ tracks: [1], mix: false })).toEqual(['0:v:0', '0:a:1']);
    expect(maps({ tracks: [], mix: false })).toEqual(['0:v:0']);
    const mixed = convertArguments(
      request({
        facts: two,
        options: { quality: 'balanced', size: 'full', sounds: { tracks: [0, 1], mix: true } },
      }),
    );
    expect(after(mixed, '-filter_complex')).toBe(
      '[0:a:0]aresample=48000,aformat=channel_layouts=stereo[s0];' +
        '[0:a:1]aresample=48000,aformat=channel_layouts=stereo[s1];[s0][s1]amix=inputs=2:normalize=0[mixed]',
    );
    expect(maps({ tracks: [0, 1], mix: true })).toEqual(['0:v:0', '[mixed]']);
    // A build without amix keeps the tracks apart.
    const noMix = { ...ALL_TOOLS, filters: { ...ALL_TOOLS.filters, amix: false } };
    expect(maps({ tracks: [0, 1], mix: true }, noMix)).toEqual(['0:v:0', '0:a:0', '0:a:1']);
    const none = convertArguments(
      request({
        facts: two,
        options: { quality: 'balanced', size: 'full', sounds: { tracks: [], mix: false } },
      }),
    );
    expect(none).toContain('-an');
  });

  it('uses the encoders the build has: hardware ones by their own quality settings', () => {
    const nvenc = convertArguments(request({ encoder: 'h264_nvenc' }));
    expect([after(nvenc, '-c:v'), after(nvenc, '-cq'), after(nvenc, '-rc')]).toEqual([
      'h264_nvenc',
      '20',
      'vbr',
    ]);
    const openh264 = convertArguments(request({ encoder: 'libopenh264' }));
    expect(after(openh264, '-c:v')).toBe('libopenh264');
    // 1920 x 1080 x 30 fps x 0.08 bits.
    expect(after(openh264, '-b:v')).toBe(String(Math.round(1920 * 1080 * 30 * 0.08)));
    expect(openh264).not.toContain('-crf');
  });

  it('knows nothing of the picture of a file only ffmpeg reads, and lets ffmpeg size and time its frames', () => {
    const avi = facts({ kind: 'other', container: 'avi', video: null, sounds: [sound(0)] });
    const args = convertArguments(request({ facts: avi }));
    expect(after(args, '-vf')?.split(',format=')[0]).toBe(
      "scale=w='trunc(min(1,3840/max(iw,ih))*iw/2)*2':h='trunc(min(1,3840/max(iw,ih))*ih/2)*2'",
    );
    // A second after the key frame before, from wherever the first picture is.
    expect(after(args, '-force_key_frames')).toBe(
      'expr:if(isnan(prev_forced_t),1,gte(t-prev_forced_t,1))',
    );
    expect(args).not.toContain('-g');
    expect(args.flatMap((arg, index) => (arg === '-map' ? [args[index + 1]] : []))).toEqual([
      '0:v:0',
      '0:a:0',
    ]);
  });
});

describe('sound and picture conversion arguments', () => {
  it('turns a long WAV into an M4A with no picture', () => {
    const wav = facts({
      kind: 'audio',
      container: 'wav',
      video: null,
      sounds: [sound(0, { codec: 'pcm', codecName: 'PCM', channels: 1, sampleRate: 8000 })],
    });
    expect(convertedKind(wav)).toBe('m4a');
    const args = convertArguments(request({ facts: wav, input: 'in.wav', output: 'out.m4a' }));
    expect(args).toContain('-vn');
    expect(after(args, '-map')).toBe('0:a:0');
    expect(after(args, '-c:a')).toBe('aac');
    expect(args.at(-1)).toBe('out.m4a');
    expect(args).not.toContain('-c:v');
  });

  it('turns a HEIC photo into one PNG frame, scaled into the limits of pictures', () => {
    const photo = facts({
      kind: 'image',
      container: 'heif',
      video: null,
      sounds: [],
      image: {
        format: 'heif',
        width: 8064,
        height: 6048,
        frames: 1,
        sequence: false,
        colour: null,
      },
    });
    expect(convertedKind(photo)).toBe('png');
    const args = convertArguments(request({ facts: photo, input: 'in.heic', output: 'out.png' }));
    expect(after(args, '-frames:v')).toBe('1');
    expect(after(args, '-c:v')).toBe('png');
    // 8,064 x 6,048 is 48.8 million pixels: past the 40 million pixels of a picture.
    const fit = pictureFit(8064, 6048);
    expect(fit).toBeCloseTo(Math.sqrt(40_000_000 / (8064 * 6048)), 6);
    expect(filterOf(args)).toEqual([
      `scale=${Math.floor(8064 * fit)}:${Math.floor(6048 * fit)}:flags=lanczos`,
      'format=rgb24',
    ]);
    expect(pictureFit(4000, 3000)).toBe(1);
    expect(pictureFit(20000, 100)).toBeCloseTo(8192 / 20000, 6);
  });

  it('converts the colors of a wide-gamut picture to sRGB when the build can', () => {
    const p3 = facts({
      kind: 'image',
      container: 'heif',
      video: null,
      sounds: [],
      image: {
        format: 'heif',
        width: 4000,
        height: 3000,
        frames: 1,
        sequence: false,
        colour: { primaries: 12, transfer: 13, matrix: 0, fullRange: true },
      },
    });
    const args = convertArguments(request({ facts: p3 }));
    expect(filterOf(args).join(',')).toBe(
      'zscale=t=linear:npl=100,zscale=p=bt709,zscale=t=iec61966-2-1:m=bt709:r=full,format=rgb24',
    );
  });

  it('turns an animated picture into a video without sound', () => {
    const animated = facts({
      kind: 'image',
      container: 'avif',
      video: null,
      sounds: [],
      image: { format: 'avif', width: 100, height: 100, frames: 10, sequence: true, colour: null },
    });
    expect(convertedKind(animated)).toBe('mp4');
    expect(convertArguments(request({ facts: animated }))).toContain('-an');
  });
});

describe('the sound bitrate and the frame rate option', () => {
  it('gives a mono track half the bitrate of a stereo one, each by its own place in the output', () => {
    const mixedKinds = facts({ sounds: [sound(0), sound(1, { channels: 1 })] });
    const args = convertArguments(request({ facts: mixedKinds }));
    expect(after(args, '-b:a')).toBe('192k');
    expect(after(args, '-b:a:1')).toBe('96k');
    expect(args).not.toContain('-b:a:0');
    // One mono track chosen alone, and a mixed track, which is stereo.
    const one = convertArguments(
      request({
        facts: mixedKinds,
        options: { quality: 'balanced', size: 'full', sounds: { tracks: [1], mix: false } },
      }),
    );
    expect(after(one, '-b:a:0')).toBe('96k');
    const mixed = convertArguments(
      request({
        facts: mixedKinds,
        options: { quality: 'balanced', size: 'full', sounds: { tracks: [0, 1], mix: true } },
      }),
    );
    expect(mixed).not.toContain('-b:a:0');
    const wav = facts({
      kind: 'audio',
      container: 'wav',
      video: null,
      sounds: [sound(0, { codec: 'pcm', codecName: 'PCM', channels: 1, sampleRate: 8000 })],
    });
    expect(after(convertArguments(request({ facts: wav })), '-b:a:0')).toBe('96k');
  });

  it('says -vsync to an ffmpeg that is older than 5.1, which does not know -fps_mode', () => {
    expect(hasFpsMode('6.1.1')).toBe(true);
    expect(hasFpsMode('5.1')).toBe(true);
    expect(hasFpsMode('5.0.3')).toBe(false);
    expect(hasFpsMode('4.4.2')).toBe(false);
    expect(hasFpsMode('N-118000-g1234567')).toBe(true);
    expect(hasFpsMode(null)).toBe(true);
    const old = convertArguments(request({ version: '4.4.2' }));
    expect(after(old, '-vsync')).toBe('passthrough');
    expect(old).not.toContain('-fps_mode');
    expect(after(convertArguments(request()), '-fps_mode')).toBe('passthrough');
  });
});

describe('the sound a converted file holds', () => {
  const three = facts({ sounds: [sound(0), sound(1), sound(2)] });
  const held = (sounds: ConvertRequest['options']['sounds'], over: Partial<ConvertRequest> = {}) =>
    convertedSounds(
      request({
        facts: three,
        options: { quality: 'balanced', size: 'full', sounds },
        ...over,
      }),
    );

  it('numbers a kept subset from 0, in the order of the -map options', () => {
    expect(held({ tracks: [1, 2], mix: false })).toEqual({ tracks: [0, 1], mix: false });
    expect(held({ tracks: [2], mix: false })).toEqual({ tracks: [0], mix: false });
    const args = convertArguments(
      request({
        facts: three,
        options: { quality: 'balanced', size: 'full', sounds: { tracks: [1, 2], mix: false } },
      }),
    );
    expect(args.filter((arg) => /^0:a:/.test(arg))).toEqual(['0:a:1', '0:a:2']);
  });

  it('makes a mix one stream', () => {
    expect(held({ tracks: [0, 2], mix: true })).toEqual({ tracks: [0], mix: false });
  });

  it('follows the fallback of a build without amix: the tracks stay apart', () => {
    const noMix = { ...ALL_TOOLS, filters: { ...ALL_TOOLS.filters, amix: false } };
    expect(held({ tracks: [1, 2], mix: true }, { tools: noMix })).toEqual({
      tracks: [0, 1],
      mix: false,
    });
  });

  it('holds no sound when none were picked, and every track of a sound file converted with none picked', () => {
    expect(held({ tracks: [], mix: false })).toEqual({ tracks: [], mix: false });
    const wav = facts({
      kind: 'audio',
      container: 'wav',
      video: null,
      sounds: [sound(0), sound(1)],
    });
    expect(held({ tracks: [], mix: false }, { facts: wav })).toEqual({
      tracks: [0, 1],
      mix: false,
    });
  });
});

describe('the input of a conversion', () => {
  const wav = facts({
    kind: 'audio',
    container: 'wav',
    video: null,
    sounds: [sound(0, { codec: 'pcm', codecName: 'PCM' })],
  });
  const photo = facts({
    kind: 'image',
    container: 'heif',
    video: null,
    sounds: [],
    image: { format: 'heif', width: 800, height: 600, frames: 1, sequence: false, colour: null },
  });

  it.each([
    ['a video', request()],
    ['a sound', request({ facts: wav, input: 'in.wav', output: 'out.m4a' })],
    ['a picture', request({ facts: photo, input: 'in.heic', output: 'out.png' })],
  ])('is read through the file protocol only, for %s', (_name, converted) => {
    const args = convertArguments(converted);
    const inputs = args.flatMap((arg, at) => (arg === '-i' ? [at] : []));
    expect(inputs).toHaveLength(1);
    expect(args.slice(inputs[0]! - 2, inputs[0]! + 2)).toEqual([
      '-protocol_whitelist',
      'file',
      '-i',
      converted.input,
    ]);
  });
});

describe('the clock of a conversion', () => {
  /** AAC's delay in Matroska, before 0. */
  const EARLY = -0.021;
  const of = (
    container: string,
    kind: MediaFacts['kind'] = 'video',
    start: number | null = EARLY,
  ) => convertArguments(request({ facts: facts({ kind, container }), start }));
  const sound = (container: string, start: number | null = EARLY) =>
    convertArguments(
      request({
        facts: facts({ kind: 'audio', container, video: null }),
        output: 'out.m4a',
        start,
      }),
    );

  it.each(['mp4', 'm4v', 'mov', 'matroska', 'webm'])(
    'keeps the times of the original for a video in %s that starts before 0, which the application reads itself',
    (container) => {
      const args = of(container);
      expect(args.indexOf('-copyts')).toBeGreaterThan(-1);
      expect(args.indexOf('-copyts')).toBeLessThan(args.indexOf('-i'));
    },
  );

  it('keeps them for a sound alone in Matroska or MP4 that starts before 0', () => {
    expect(sound('mka')).toContain('-copyts');
    expect(sound('m4a')).toContain('-copyts');
  });

  it('takes a later start off at the output, after the encoders', () => {
    for (const args of [of('matroska', 'video', 599.979), sound('mka', 599.979)]) {
      expect(args).toContain('-copyts');
      expect(after(args, '-output_ts_offset')).toBe('-599.979');
      expect(args.indexOf('-output_ts_offset')).toBeGreaterThan(args.indexOf('-c:a'));
      expect(args.indexOf('-output_ts_offset')).toBeLessThan(args.indexOf(args.at(-1)!));
    }
    expect(of('matroska')).not.toContain('-output_ts_offset');
  });

  it('pads the tracks it mixes from the earliest time of a kept clock', () => {
    const [track] = facts().sounds;
    const tracks = [track!, { ...track!, index: 1 }];
    const mixed = (start: number | null, kind: MediaFacts['kind'] = 'video') =>
      after(
        convertArguments(
          request({
            facts: facts({
              kind,
              container: 'matroska',
              sounds: tracks,
              ...(kind === 'audio' ? { video: null } : {}),
            }),
            output: kind === 'audio' ? 'out.m4a' : 'out.mp4',
            options: { quality: 'balanced', size: 'full', sounds: { tracks: [0, 1], mix: true } },
            start,
          }),
        ),
        '-filter_complex',
      );
    const graph = (pad: string) =>
      `[0:a:0]aresample=48000${pad},aformat=channel_layouts=stereo[s0];` +
      `[0:a:1]aresample=48000${pad},aformat=channel_layouts=stereo[s1];` +
      '[s0][s1]amix=inputs=2:normalize=0[mixed]';
    expect(mixed(599.979)).toBe(graph(',aresample=first_pts=28798992'));
    expect(mixed(599.979, 'audio')).toBe(graph(',aresample=first_pts=28798992'));
    expect(mixed(EARLY)).toBe(graph(',aresample=first_pts=-1008'));
    expect(mixed(0)).toBe(graph(''));
    expect(mixed(null)).toBe(graph(''));
  });

  it('makes the copy as before when the original starts at 0 or ffmpeg cannot tell', () => {
    for (const start of [0, null]) {
      for (const args of [of('matroska', 'video', start), sound('mka', start)]) {
        expect(args).not.toContain('-copyts');
        expect(args).not.toContain('-output_ts_offset');
      }
    }
    expect(convertArguments(request({ facts: facts({ container: 'matroska' }) }))).not.toContain(
      '-copyts',
    );
  });

  it('starts a file only ffmpeg reads, and a plain sound file, at its first time', () => {
    for (const container of ['avi', 'mpegts', 'flv', 'asf'])
      expect(of(container, 'other')).not.toContain('-copyts');
    for (const container of ['wav', 'mp3', 'ogg', 'flac'])
      expect(sound(container)).not.toContain('-copyts');
  });
});

describe('the demuxer of a conversion', () => {
  const other = (container: string) =>
    request({ facts: facts({ kind: 'other', container, video: video() }) });

  it('is the one a file only ffmpeg recognised was recognised as', () => {
    const args = convertArguments(other('avi'));
    expect(args.slice(args.indexOf('-protocol_whitelist'), args.indexOf('-i') + 2)).toEqual([
      '-protocol_whitelist',
      'file',
      '-f',
      'avi',
      '-i',
      'in.mov',
    ]);
    expect(after(convertArguments(other('mpegps')), '-f')).toBe('mpeg');
  });

  it('is left to ffmpeg for the formats the application reads itself', () => {
    expect(convertArguments(request())).not.toContain('-f');
  });
});
