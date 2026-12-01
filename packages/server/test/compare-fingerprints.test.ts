/**
 * The script that compares the fingerprints of two runs of the exports (`scripts/compare-fingerprints.mjs`):
 * it must fail on a sound that is cut short, has a dropout in the middle of a long stretch that
 * is otherwise equal, has another number of channels, or a lag other than the one allowed.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../scripts/compare-fingerprints.mjs', import.meta.url));
const RATE = 48_000;

/** White noise of `seconds` seconds, deterministic. */
function noise(seconds: number, seed: number): Float32Array {
  const out = new Float32Array(seconds * RATE);
  let state = seed;
  for (let i = 0; i < out.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = ((state / 4294967296) * 2 - 1) * 0.3;
  }
  return out;
}

let root: string;
let count = 0;

beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'ord-compare-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A folder of one fingerprint with the sound `stage`: its channels. */
function folder(stage: string, channels: Float32Array[]): string {
  const dir = path.join(root, String(count++));
  mkdirSync(dir);
  const bytes = Buffer.concat(
    channels.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
  );
  writeFileSync(path.join(dir, 'a.f32'), bytes);
  writeFileSync(
    path.join(dir, 'a.json'),
    JSON.stringify({
      format: 'osu-replay-director/fingerprint',
      frames: ['f'],
      audio: {
        [stage]: {
          hash: createHash('sha256').update(bytes).digest('hex'),
          sampleRate: RATE,
          channels: channels.length,
          frames: channels[0]!.length,
          file: 'a.f32',
        },
      },
    }),
  );
  return dir;
}

function compare(baseline: string, fresh: string, ...options: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, baseline, fresh, ...options], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return { code: result.status, output: result.stdout };
}

describe('compare-fingerprints', () => {
  const sound = noise(10, 1);

  it('passes sounds that are the same, and a difference far below the limit that is allowed', () => {
    const same = compare(folder('mix', [sound]), folder('mix', [sound.slice()]));
    expect(same.code).toBe(0);
    const quiet = sound.map((x, i) => x + (i % 2 === 0 ? 1e-5 : -1e-5));
    const close = compare(folder('mix', [sound]), folder('mix', [quiet]), '--allow', 'mix');
    expect(close.code, close.output).toBe(0);
    // Not allowed to differ at all.
    expect(compare(folder('mix', [sound]), folder('mix', [quiet])).code).toBe(1);
  });

  it('fails a sound that is cut short or has silence added, though what is left is equal', () => {
    const base = folder('mix', [sound]);
    const short = compare(
      base,
      folder('mix', [sound.slice(0, sound.length - 20_000)]),
      '--allow',
      'mix',
    );
    expect(short.code, short.output).toBe(1);
    expect(short.output).toMatch(/lengths differ/);
    const longer = new Float32Array(sound.length + 48_000);
    longer.set(sound);
    expect(compare(base, folder('mix', [longer]), '--allow', 'mix').code).toBe(1);
  });

  it('fails a dropout in a long sound that the whole difference would average away', () => {
    const hole = sound.slice();
    hole.fill(0, 300_000, 301_000);
    const run = compare(
      folder('mix', [sound]),
      folder('mix', [hole]),
      '--allow',
      'mix',
      '--limit',
      '-35',
    );
    expect(run.code, run.output).toBe(1);
    expect(run.output).toMatch(/a second of it is over/);
  });

  it('pairs the media sounds whose files were made again, and still compares them', () => {
    const base = folder('media:aaa', [sound]);
    expect(compare(base, folder('media:bbb', [sound.slice()])).code).toBe(0);
    const hole = sound.slice();
    hole.fill(0, 100_000, 101_000);
    expect(compare(base, folder('media:bbb', [hole])).code).toBe(1);
  });

  it('fails another number of channels', () => {
    const run = compare(folder('mix', [sound, sound]), folder('mix', [sound]), '--allow', 'mix');
    expect(run.code, run.output).toBe(1);
  });

  it('takes the lag it was told and no other', () => {
    const late = new Float32Array(sound.length);
    late.set(sound.subarray(0, sound.length - 100), 100);
    const base = folder('mix', [sound]);
    const fresh = folder('mix', [late]);
    // The tail lost to the shift is 100 samples of the end: the difference over the lag is small, but not 0.
    expect(compare(base, fresh, '--allow', 'mix').code).toBe(1);
    expect(compare(base, fresh, '--lag', 'mix', '50').code).toBe(1);
    expect(compare(base, fresh, '--lag', 'mix', '100', '--limit', '-30').code).toBe(0);
    expect(compare(base, fresh, '--allow-lag', 'mix', '--limit', '-30').code).toBe(0);
  });

  it('compares a sound that holds only what was read where it holds sound', () => {
    const held = new Float32Array(sound.length);
    // Seconds 2 and 3 only.
    held.set(sound.subarray(2 * RATE, 4 * RATE), 2 * RATE);
    const run = compare(folder('media:x', [sound]), folder('media:x', [held]), '--allow', 'media:');
    expect(run.code, run.output).toBe(0);
    // The same difference in a stage that is not a media sound is a failure.
    expect(compare(folder('mix', [sound]), folder('mix', [held]), '--allow', 'mix').code).toBe(1);
  });
});
