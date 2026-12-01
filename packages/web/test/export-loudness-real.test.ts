/**
 * The export's loudness measurement and normalisation on real songs, against ffmpeg's `ebur128`
 * filter (an independent BS.1770 implementation): each song is decoded once by ffmpeg to 48 kHz
 * stereo float, and both measure the same samples. Normalised to a target, a song must then
 * measure the target, or less when the gain is held back so the sample peak stays at -1 dBFS.
 *
 * The songs are local data (`audio/loudness.manifest.json`, in the stable Songs folder).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import {
  estimateLoudnessAsync,
  finishMix,
  measureLoudness,
  normalizationGain,
} from '../src/export/audio/loudness.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';

const RATE = 48_000;
/** How far apart the two measurements may be, LU. */
const TOLERANCE_LU = 0.2;
/** The ceiling the gain respects, dBFS (the default of `normalizationGain`). */
const CEILING_DBFS = -1;

/** `file` decoded by ffmpeg to interleaved 48 kHz stereo float. */
function decode(file: string): Float32Array {
  const run = spawnSync(
    FFMPEG,
    ['-v', 'error', '-i', file, '-vn', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 30, windowsHide: true },
  );
  if (run.status !== 0) throw new Error(`ffmpeg could not decode ${file}: ${run.stderr}`);
  const bytes = run.stdout as Buffer;
  // Copied into a buffer of its own: a Float32Array needs 4-byte alignment.
  return new Float32Array(new Uint8Array(bytes).buffer, 0, bytes.length / 4);
}

function planar(interleaved: Float32Array, gain = 1): Pcm {
  const frames = interleaved.length / 2;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = interleaved[2 * i]! * gain;
    right[i] = interleaved[2 * i + 1]! * gain;
  }
  return { sampleRate: RATE, channels: [left, right] };
}

function interleave(pcm: Pcm): Float32Array {
  const [left, right] = pcm.channels as [Float32Array, Float32Array];
  const out = new Float32Array(left.length * 2);
  for (let i = 0; i < left.length; i++) {
    out[2 * i] = left[i]!;
    out[2 * i + 1] = right[i]!;
  }
  return out;
}

/** ffmpeg's integrated loudness (LUFS) and sample peak (dBFS) of raw 48 kHz stereo float. */
function ebur128(raw: string): { lufs: number; peakDbfs: number } {
  const run = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-f',
      'f32le',
      '-ar',
      String(RATE),
      '-ac',
      '2',
      '-i',
      raw,
      '-af',
      'ebur128=metadata=1:peak=sample,ametadata=print:file=-',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true },
  );
  if (run.status !== 0) throw new Error(`ffmpeg ebur128 failed: ${run.stderr}`);
  const lines = run.stdout.trim().split('\n');
  const last = (key: string): number =>
    Number(lines.findLast((line) => line.startsWith(`${key}=`))?.split('=')[1]);
  // The sample peaks are the running maxima, linear.
  const peak = Math.max(last('lavfi.r128.sample_peaks_ch0'), last('lavfi.r128.sample_peaks_ch1'));
  return { lufs: last('lavfi.r128.I'), peakDbfs: 20 * Math.log10(peak) };
}

describeWithLocalData(
  'loudness of real songs against ffmpeg ebur128',
  [LOCAL_FILES.loudnessManifest, LOCAL_FILES.stableInstall],
  () => {
    describeWithFfmpeg('with ffmpeg', () => {
      let dir: string;
      let songs: string[];

      beforeAll(() => {
        dir = mkdtempSync(path.join(os.tmpdir(), 'ord-loudness-'));
        const manifest = JSON.parse(
          readFileSync(localPath(LOCAL_FILES.loudnessManifest), 'utf8'),
        ) as { songs: { audioPath: string }[] };
        const folder = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
        songs = manifest.songs.map((song) => path.join(folder, ...song.audioPath.split('/')));
      });

      afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
      });

      it(
        'finishes a song to the same samples with the measure kept as with the mix measured again',
        { timeout: 300_000 },
        () => {
          for (const song of songs) {
            const label = path.basename(path.dirname(song));
            const interleaved = decode(song);
            for (const target of [-14, -9]) {
              const master = { normalize: true, targetLufs: target };
              const measured = planar(interleaved);
              const reused = planar(interleaved);
              finishMix(measured, master);
              // What the preview keeps in the project file (JSON: silence is null) and the export reads back.
              const kept = JSON.parse(JSON.stringify(measureLoudness(reused))) as {
                integratedLufs: number | null;
                samplePeak: number;
              };
              finishMix(reused, master, {
                integratedLufs: kept.integratedLufs ?? Number.NEGATIVE_INFINITY,
                samplePeak: kept.samplePeak,
              });
              expect(
                Buffer.compare(
                  Buffer.from(reused.channels[0]!.buffer),
                  Buffer.from(measured.channels[0]!.buffer),
                ),
                `${label} left at ${target}`,
              ).toBe(0);
              expect(
                Buffer.compare(
                  Buffer.from(reused.channels[1]!.buffer),
                  Buffer.from(measured.channels[1]!.buffer),
                ),
                `${label} right at ${target}`,
              ).toBe(0);
            }
          }
        },
      );

      it(
        'guesses the loudness of a song from its first two minutes within a few LU of the whole song',
        { timeout: 300_000 },
        async () => {
          let worst = 0;
          for (const song of songs) {
            const pcm = planar(decode(song));
            const whole = measureLoudness(pcm);
            const guess = await estimateLoudnessAsync(pcm, async () => {});
            worst = Math.max(worst, Math.abs(guess.integratedLufs - whole.integratedLufs));
            expect(
              Math.abs(guess.integratedLufs - whole.integratedLufs),
              path.basename(path.dirname(song)),
            ).toBeLessThan(4);
          }
          console.info(
            `The song's first two minutes read within ${worst.toFixed(2)} LU of the whole song`,
          );
        },
      );

      it('measures and normalises as ebur128 does', { timeout: 300_000 }, () => {
        expect(songs.length).toBeGreaterThanOrEqual(3);
        let measureDifference = 0;
        let targetDifference = 0;
        let limited = 0;
        for (const [index, song] of songs.entries()) {
          const label = path.basename(path.dirname(song));
          const interleaved = decode(song);
          const raw = path.join(dir, `${index}.f32`);
          writeFileSync(raw, interleaved);
          const ours = measureLoudness(planar(interleaved));
          const theirs = ebur128(raw);
          measureDifference = Math.max(
            measureDifference,
            Math.abs(ours.integratedLufs - theirs.lufs),
          );
          expect(Math.abs(ours.integratedLufs - theirs.lufs), label).toBeLessThanOrEqual(
            TOLERANCE_LU,
          );
          expect(20 * Math.log10(ours.samplePeak), label).toBeCloseTo(theirs.peakDbfs, 2);

          // The default target, and the loudest the settings allow (which more songs cannot
          // reach without passing the ceiling).
          for (const target of [-14, -9]) {
            const gain = normalizationGain(ours, target);
            const normalisedRaw = path.join(dir, `${index}-${-target}.f32`);
            writeFileSync(normalisedRaw, interleave(planar(interleaved, gain)));
            const after = ebur128(normalisedRaw);
            const at = `${label} to ${target} LUFS`;
            expect(after.peakDbfs, at).toBeLessThanOrEqual(CEILING_DBFS + 0.01);
            const full = 10 ** ((target - ours.integratedLufs) / 20);
            if (gain < full * (1 - 1e-9)) {
              // Held back by the ceiling: the peak is at it, the loudness under the target.
              limited++;
              expect(after.peakDbfs, at).toBeCloseTo(CEILING_DBFS, 2);
              expect(after.lufs, at).toBeLessThan(target);
            } else {
              targetDifference = Math.max(targetDifference, Math.abs(after.lufs - target));
              expect(Math.abs(after.lufs - target), at).toBeLessThanOrEqual(TOLERANCE_LU);
            }
          }
        }
        console.info(
          `${songs.length} songs: measured within ${measureDifference.toFixed(3)} LU of ebur128, ` +
            `normalised within ${targetDifference.toFixed(3)} LU of the target ` +
            `(${limited} of ${songs.length * 2} held back by the peak ceiling)`,
        );
      });
    });
  },
);
