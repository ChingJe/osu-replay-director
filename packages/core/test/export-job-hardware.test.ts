/**
 * The built-in encoder's hardware choice was added after v0.1.0: jobs written before it have no
 * such field and read as Auto, and a layout preset saved before it reads as it was.
 */
import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import {
  builtInEncoder,
  checkExportJob,
  parseExportJob,
  WEBCODECS_HARDWARE,
} from '../src/index.ts';
import type { EncoderSettings, ExportJob } from '../src/index.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { TRACKS_CONTEXT } from './tracks-context.ts';

function withEncoder(encoder: unknown): ExportJob {
  const job = sampleExportJob();
  return { ...job, video: { ...job.video, encoder: encoder as EncoderSettings } };
}

describe('the built-in encoder’s hardware choice in a job', () => {
  it('offers Auto and Software only', () => {
    expect([...WEBCODECS_HARDWARE]).toEqual(['auto', 'software']);
  });

  it('reads a job saved without it (every version up to 0.2.2) as it is, with no field added', () => {
    const old = withEncoder({ kind: 'webcodecs', codec: 'h264' });
    expect(checkExportJob(old)).toBeNull();
    const parsed = parseExportJob(old);
    expect(parsed).toEqual({ job: old });
    expect('job' in parsed && parsed.job.video.encoder).not.toHaveProperty('hardware');
  });

  it('takes either choice with either codec', () => {
    for (const codec of ['h264', 'av1']) {
      for (const hardware of WEBCODECS_HARDWARE) {
        expect(checkExportJob(withEncoder({ kind: 'webcodecs', codec, hardware }))).toBeNull();
      }
    }
  });

  it('refuses another choice, and the field on an ffmpeg encoder', () => {
    expect(checkExportJob(withEncoder({ kind: 'webcodecs', codec: 'h264', hardware: 'gpu' }))).toBe(
      'video.encoder.hardware must be one of auto, software',
    );
    expect(
      checkExportJob(withEncoder({ kind: 'webcodecs', codec: 'h264', hardware: null })),
    ).toMatch(/^video\.encoder\.hardware must be/);
    expect(
      checkExportJob(
        withEncoder({
          kind: 'ffmpeg',
          encoder: 'libx264',
          audioBitrate: 256_000,
          hardware: 'auto',
        }),
      ),
    ).toMatch(/^video\.encoder must be an object with the fields/);
  });
});

describe('the hardware choice in a layout preset', () => {
  function presetWith(encoder: unknown) {
    const preset = sampleLayoutPreset();
    const exportSettings = preset.parts.export;
    if (!exportSettings) throw new Error('the sample has no export settings');
    preset.parts.export = {
      ...exportSettings,
      video: { ...exportSettings.video, encoder: encoder as EncoderSettings },
    };
    return preset;
  }

  it('reads a layout preset saved without it, and one with it', () => {
    expect(checkLayoutPreset(presetWith({ kind: 'webcodecs', codec: 'h264' }))).toBeNull();
    expect(
      checkLayoutPreset(presetWith({ kind: 'webcodecs', codec: 'h264', hardware: 'software' })),
    ).toBeNull();
    expect(
      checkLayoutPreset(presetWith({ kind: 'webcodecs', codec: 'h264', hardware: 'x' })),
    ).toMatch(/export\.video\.encoder\.hardware/);
  });

  it('tells a change of it as a change of the encoder', () => {
    const auto = presetWith({ kind: 'webcodecs', codec: 'h264' }).parts;
    const software = presetWith({ kind: 'webcodecs', codec: 'h264', hardware: 'software' }).parts;
    expect(layoutPresetChanges(auto, auto, TRACKS_CONTEXT)).toEqual([]);
    expect(layoutPresetChanges(auto, software, TRACKS_CONTEXT)).toEqual([
      {
        part: 'export',
        label: 'Encoder',
        from: 'built-in h264',
        to: 'built-in h264 (software only)',
      },
    ]);
  });
});

describe('builtInEncoder', () => {
  it('writes the hardware field only for Software only, so that Auto reads and saves as before', () => {
    expect(builtInEncoder('h264')).toEqual({ kind: 'webcodecs', codec: 'h264' });
    expect(builtInEncoder('av1', 'auto')).toEqual({ kind: 'webcodecs', codec: 'av1' });
    expect(builtInEncoder('av1', 'auto')).not.toHaveProperty('hardware');
    expect(builtInEncoder('h264', 'software')).toEqual({
      kind: 'webcodecs',
      codec: 'h264',
      hardware: 'software',
    });
  });
});
