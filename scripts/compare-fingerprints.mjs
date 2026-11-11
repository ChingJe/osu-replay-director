// Compares two folders of export fingerprints (see `keepFingerprint` in e2e/export-run.ts, written
// by the end-to-end tests when `ORD_FINGERPRINT_DIR` is set): the pictures an export drew and the
// sound it mixed, before they were encoded. Use it to show that a change leaves the output of
// the exports alone, or to put numbers on how far it moves some of the sound.
//
//   node scripts/compare-fingerprints.mjs <baseline folder> <new folder> [options]
//
// Options:
//   --limit <dBFS>        The largest difference of a sound that may differ (default -50), over the
//                         whole sound and in each block of a second of it.
//   --allow <regex>       A sound (`<export>:<stage>`) that may differ, within the limit and at
//                         lag 0. Repeatable. Other sounds must be identical.
//   --allow-lag <regex>   Like --allow, but the lag may be anything (a track that starts later).
//   --lag <regex> <n>     Like --allow, but the lag must be exactly n samples (the start of the
//                         container's track differs from the baseline's by that much). Repeatable.
//
// A fingerprint is `<name>.json`: `{ format, frames: string[], audio: { <stage>: { hash,
// sampleRate, channels, frames, file } } }`. `frames` has the hash of each drawn frame; `file`
// is a file of the stage's samples (planar 32-bit floats, little-endian, channel after channel)
// or null. The stages are `mix` (the finished mix) and `media:<hash>` (the sound a media file
// handed to the mixer).
//
// Frames and the sounds not allowed to differ must be identical. For a sound that is allowed to
// differ, the script gives the lag (in samples, found by cross-correlation of the loudest second
// of the baseline), the root mean square of the difference after aligning, in dBFS, over the whole
// sound and in its worst block of a second (so that a dropout or a stretch placed wrongly in a
// long sound is not averaged away), and both lengths. The channels must be the same, and the
// lengths may differ only by the lag. A `media:` sound of the new code holds only the windows
// the mix read (silence elsewhere): it is compared where it holds sound. A sound at another sample
// rate than the baseline's is resampled to it first (cubic, as the mixer does).
// The exit code is 1 when anything is outside what was allowed.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Reads the options and the two folders from `argv`. */
function parseArguments(argv) {
  const options = { limit: -50, allow: [], allowLag: [], exactLag: [], folders: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--limit') options.limit = Number(argv[++i]);
    else if (arg === '--allow') options.allow.push(new RegExp(argv[++i]));
    else if (arg === '--allow-lag') options.allowLag.push(new RegExp(argv[++i]));
    else if (arg === '--lag')
      options.exactLag.push({ match: new RegExp(argv[++i]), lag: Number(argv[++i]) });
    else options.folders.push(arg);
  }
  if (options.folders.length !== 2 || !Number.isFinite(options.limit)) {
    console.error('Usage: compare-fingerprints.mjs <baseline folder> <new folder> [--limit dBFS]');
    process.exit(2);
  }
  return options;
}

/** The planar channels of a stage's samples file; null when it has none. */
function readSamples(folder, entry) {
  if (!entry.file) return null;
  const file = path.join(folder, entry.file);
  if (!existsSync(file)) return null;
  const bytes = readFileSync(file);
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2);
  const length = Math.floor(floats.length / entry.channels);
  return Array.from({ length: entry.channels }, (_, c) =>
    floats.subarray(c * length, (c + 1) * length),
  );
}

/** `signal` at `to` Hz from `from` Hz: Catmull-Rom cubic, as the mixer interpolates. */
function resample(signal, from, to) {
  const length = Math.floor((signal.length * to) / from);
  const out = new Float32Array(length);
  const at = (i) => signal[Math.min(signal.length - 1, Math.max(0, i))];
  for (let n = 0; n < length; n++) {
    const position = (n * from) / to;
    const i = Math.floor(position);
    const t = position - i;
    const a = at(i - 1);
    const b = at(i);
    const c = at(i + 1);
    const d = at(i + 2);
    out[n] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}

/** In-place radix-2 FFT of `re` and `im` (length a power of two); `inverse` also divides. */
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / size;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < size / 2; k++) {
        const u = start + k;
        const v = u + size / 2;
        const tr = re[v] * cr - im[v] * ci;
        const ti = re[v] * ci + im[v] * cr;
        re[v] = re[u] - tr;
        im[v] = im[u] - ti;
        re[u] += tr;
        im[u] += ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/** The mean of the channels, as one signal. */
function mono(channels) {
  const out = new Float64Array(channels[0].length);
  for (const channel of channels) for (let i = 0; i < out.length; i++) out[i] += channel[i];
  for (let i = 0; i < out.length; i++) out[i] /= channels.length;
  return out;
}

/** The longest stretch of the baseline that is correlated: its loudest block, samples. */
const BLOCK = 1 << 18;
/** The lags looked for, samples either way. */
const MAX_LAG = 8192;

/**
 * How many samples `b` runs late against `a` (negative: early), by the cross-correlation of the
 * loudest block of `a` with `b` around it.
 */
function lagOf(a, b) {
  if (a.length === 0 || b.length === 0) return 0;
  let best = 0;
  let bestEnergy = -1;
  for (let at = 0; at < a.length; at += BLOCK >> 1) {
    let energy = 0;
    for (let i = at; i < Math.min(a.length, at + BLOCK); i++) energy += a[i] * a[i];
    if (energy > bestEnergy) {
      bestEnergy = energy;
      best = at;
    }
  }
  const size = 1 << Math.ceil(Math.log2(BLOCK + 2 * MAX_LAG + 1));
  const ar = new Float64Array(size);
  const ai = new Float64Array(size);
  const br = new Float64Array(size);
  const bi = new Float64Array(size);
  for (let i = 0; i < BLOCK && best + i < a.length; i++) ar[i] = a[best + i];
  const from = best - MAX_LAG;
  for (let i = 0; i < BLOCK + 2 * MAX_LAG; i++) {
    const at = from + i;
    if (at >= 0 && at < b.length) br[i] = b[at];
  }
  fft(ar, ai, false);
  fft(br, bi, false);
  // correlation[k] = sum a[n] * b[n + k], k from -MAX_LAG: b's block starts MAX_LAG early.
  for (let i = 0; i < size; i++) {
    const re = br[i] * ar[i] + bi[i] * ai[i];
    const im = bi[i] * ar[i] - br[i] * ai[i];
    br[i] = re;
    bi[i] = im;
  }
  fft(br, bi, true);
  let peak = -Infinity;
  let lag = 0;
  for (let k = -MAX_LAG; k <= MAX_LAG; k++) {
    const value = br[k + MAX_LAG];
    if (value > peak) {
      peak = value;
      lag = k;
    }
  }
  return lag;
}

/**
 * The difference of two sounds (channels of samples): the lag of `b` against `a`, the root mean
 * square of their difference once aligned (all channels, the samples both have) and in the worst
 * block of `block` samples, in dBFS, and the lengths. With `onlyHeld`, only blocks in which `b`
 * has sound are compared (a sound that holds the windows read and silence elsewhere).
 */
export function difference(a, b, { block = 48000, onlyHeld = false } = {}) {
  const channels = Math.min(a.length, b.length);
  const lag = lagOf(mono(a), mono(b));
  const sums = new Map();
  for (let c = 0; c < channels; c++) {
    for (let n = Math.max(0, -lag); n < a[c].length && n + lag < b[c].length; n++) {
      const at = Math.floor(n / block);
      const entry = sums.get(at) ?? { sum: 0, count: 0, held: false };
      const d = a[c][n] - b[c][n + lag];
      entry.sum += d * d;
      entry.count++;
      if (b[c][n + lag] !== 0) entry.held = true;
      sums.set(at, entry);
    }
  }
  const db = (sum, count) => {
    const rms = count === 0 ? Infinity : Math.sqrt(sum / count);
    return rms === 0 ? -Infinity : 20 * Math.log10(rms);
  };
  let total = 0;
  let count = 0;
  let worst = { db: -Infinity, at: 0 };
  for (const [at, entry] of sums) {
    if (onlyHeld && !entry.held) continue;
    total += entry.sum;
    count += entry.count;
    const here = db(entry.sum, entry.count);
    if (here > worst.db) worst = { db: here, at: at * block };
  }
  return {
    lag,
    db: db(total, count),
    worstBlockDb: worst.db,
    worstBlockAt: worst.at,
    lengths: [a[0].length, b[0].length],
  };
}

/**
 * Whether the sound `b` may differ from `a` (channels of samples at one rate) as `rules` allow:
 * `allowed` (it may differ at all), `anyLag` or `exactLag` (the lag, samples, it may have; else
 * none), `limit` (dBFS, for the whole and for each block of `sampleRate` samples), `onlyHeld`.
 * The channels must be as many, and the lengths differ by no more than the lag (and two samples).
 */
export function judgeSound(a, b, rules) {
  const measured = difference(a, b, { block: rules.sampleRate, onlyHeld: rules.onlyHeld });
  const problems = [];
  if (!rules.allowed) problems.push('not allowed to differ');
  if (a.length !== b.length) problems.push(`${a.length} channels against ${b.length}`);
  if (rules.exactLag !== null) {
    if (measured.lag !== rules.exactLag) problems.push(`the lag must be ${rules.exactLag}`);
  } else if (measured.lag !== 0 && !rules.anyLag) problems.push('the lag must be 0');
  const [was, now] = measured.lengths;
  if (Math.abs(was - now) > Math.abs(measured.lag) + 2) {
    problems.push('the lengths differ by more than the lag');
  }
  if (measured.db > rules.limit) problems.push(`over ${rules.limit} dBFS`);
  if (measured.worstBlockDb > rules.limit) {
    problems.push(`a second of it is over ${rules.limit} dBFS`);
  }
  return { ...measured, problems };
}

/** The fingerprints of a folder, by name. */
function readFolder(folder) {
  const found = new Map();
  for (const name of readdirSync(folder).filter((file) => file.endsWith('.json'))) {
    const parsed = JSON.parse(readFileSync(path.join(folder, name), 'utf8'));
    if (parsed.format === 'osu-replay-director/fingerprint') found.set(name.slice(0, -5), parsed);
  }
  return found;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const [baselineFolder, newFolder] = options.folders;
  const baseline = readFolder(baselineFolder);
  const fresh = readFolder(newFolder);
  let failures = 0;
  const fail = (line) => {
    failures++;
    console.log(`FAIL  ${line}`);
  };
  const rows = [];

  for (const [name, before] of baseline) {
    const after = fresh.get(name);
    if (after === undefined) {
      fail(`${name}: not in the new folder`);
      continue;
    }
    const same =
      before.frames.length === after.frames.length &&
      before.frames.every((h, i) => h === after.frames[i]);
    if (same) rows.push(`ok    ${name}: ${before.frames.length} frames identical`);
    else {
      const differing = before.frames.filter((h, i) => h !== after.frames[i]).length;
      fail(
        `${name}: frames differ (${differing} of ${before.frames.length}, ${after.frames.length} in the new one)`,
      );
    }
    // A media sound is named by the hash of its file; a file a test makes with ffmpeg differs from
    // run to run in its metadata alone. The sounds left over on both sides are paired in order.
    const leftover = Object.keys(after.audio).filter(
      (stage) => stage.startsWith('media:') && before.audio[stage] === undefined,
    );
    for (const [stage, was] of Object.entries(before.audio)) {
      const label = `${name}:${stage}`;
      let now = after.audio[stage];
      if (now === undefined && stage.startsWith('media:') && leftover.length > 0) {
        const paired = leftover.shift();
        now = after.audio[paired];
        rows.push(`note  ${label}: compared with ${paired} (the file was made again)`);
      }
      if (now === undefined) {
        fail(`${label}: the new fingerprint has no such sound`);
        continue;
      }
      if (was.hash === now.hash) {
        rows.push(
          `ok    ${label}: sound identical (${was.frames} samples at ${was.sampleRate} Hz)`,
        );
        continue;
      }
      const a = readSamples(baselineFolder, was);
      const b = readSamples(newFolder, now);
      if (a === null || b === null) {
        fail(`${label}: sound differs (hash), and the samples were not kept to measure it`);
        continue;
      }
      const exact = options.exactLag.find((rule) => rule.match.test(label));
      const resampled = now.sampleRate !== was.sampleRate;
      const judged = judgeSound(
        a,
        resampled ? b.map((c) => resample(c, now.sampleRate, was.sampleRate)) : b,
        {
          allowed:
            options.allow.some((r) => r.test(label)) ||
            options.allowLag.some((r) => r.test(label)) ||
            exact !== undefined,
          anyLag: options.allowLag.some((r) => r.test(label)),
          exactLag: exact === undefined ? null : exact.lag,
          limit: options.limit,
          sampleRate: was.sampleRate,
          onlyHeld: stage.startsWith('media:'),
        },
      );
      const line =
        `${label}: lag ${judged.lag} samples, difference ${judged.db.toFixed(1)} dBFS ` +
        `(worst second ${judged.worstBlockDb.toFixed(1)} dBFS at sample ${judged.worstBlockAt}), ` +
        `${judged.lengths[0]} vs ${judged.lengths[1]} samples` +
        (resampled ? `, ${now.sampleRate} Hz resampled to ${was.sampleRate} Hz` : '');
      if (judged.problems.length === 0) rows.push(`ok    ${line} (allowed)`);
      else fail(`${line} (${judged.problems.join('; ')})`);
    }
  }
  for (const name of fresh.keys())
    if (!baseline.has(name)) rows.push(`new   ${name}: not in the baseline`);
  for (const row of rows) console.log(row);
  console.log(`${baseline.size} exports compared, ${failures} outside what was allowed.`);
  process.exit(failures === 0 ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  main();
