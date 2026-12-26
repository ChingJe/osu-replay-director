// End-to-end check of the audio capture of test builds: Ctrl+Alt+Shift+D writes the last stretch
// of what the preview and the player played, and what the page did, into one folder of the
// application's logs folder, and says where.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { invoke } from './launch.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';

/** The listening volume the test starts the app with, percent. */
const LISTEN = 37;

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  // The user's listening volume is set before the studio opens, so that the sound is made at it.
  ({ launched, page } = await launchWithLongMap(async ({ page: fresh }) => {
    await invoke(fresh, 'settings.writeMachine', { settings: { volume: { listen: LISTEN } } });
    await fresh.reload();
    await fresh.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
  }));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

interface CaptureEvents {
  clocks: Record<string, { currentTime: number; perf: number }>;
  taps: Record<
    string,
    { context: string; sampleRate: number; frames: number; startFrame: number; startTime: number }
  >;
  events: { source: string; label: string; perf: number; contextTimes: Record<string, number> }[];
}

function wavInfo(bytes: Buffer): { rate: number; channels: number; bits: number; frames: number } {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.toString('ascii', 8, 12)).toBe('WAVE');
  expect(bytes.readUInt16LE(20)).toBe(3);
  const channels = bytes.readUInt16LE(22);
  const bits = bytes.readUInt16LE(34);
  const dataBytes = bytes.readUInt32LE(40);
  expect(bytes.length).toBe(44 + dataBytes);
  return {
    rate: bytes.readUInt32LE(24),
    channels,
    bits,
    frames: dataBytes / (channels * (bits / 8)),
  };
}

/** The left channel of a WAV of the capture (32-bit float, stereo). */
async function floats(folder: string, name: string): Promise<{ left: Float32Array }> {
  const bytes = await readFile(path.join(folder, `${name}.wav`));
  const frames = wavInfo(bytes).frames;
  const left = new Float32Array(frames);
  for (let k = 0; k < frames; k++) left[k] = bytes.readFloatLE(44 + k * 8);
  return { left };
}

describe('the audio capture', () => {
  it('writes the taps, the events and the summary when Ctrl+Alt+Shift+D is pressed', async () => {
    expect(await page.inputValue('[data-studio="listen-volume"]')).toBe(String(LISTEN));
    await page.waitForFunction(() => window.__ordTestPreview !== undefined);
    await page.evaluate(() => window.__ordTestPreview!.play());
    const from = await page.evaluate(() => window.__ordTestPreview!.status().time);
    await page.waitForFunction(
      (until) => window.__ordTestPreview!.status().time >= until,
      from + 3500,
      {
        timeout: 60_000,
      },
    );
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await page.waitForFunction(() => !window.__ordTestPreview!.status().playing);

    await page.keyboard.press('Control+Alt+Shift+D');
    // Either message: a capture that fails says so at once, and the error goes away again.
    const toast = page.locator('.toast .msg', {
      hasText: /^(Audio capture saved to |The audio capture could not be saved: )/,
    });
    await toast.waitFor({ timeout: 60_000 });
    const said = (await toast.textContent())!;
    expect(said).toMatch(/^Audio capture saved to /);
    const folder = said.replace('Audio capture saved to ', '').trim();
    expect(path.basename(path.dirname(folder))).toBe('audio-captures');
    expect(path.basename(path.dirname(path.dirname(folder)))).toBe('logs');

    expect((await readdir(folder)).sort()).toEqual([
      'events.json',
      'player-master.wav',
      'preview-listening.wav',
      'preview-worklet.wav',
      'summary.txt',
    ]);
    const meta = JSON.parse(
      await readFile(path.join(folder, 'events.json'), 'utf8'),
    ) as CaptureEvents;

    for (const [name, tap] of Object.entries(meta.taps)) {
      const wav = wavInfo(await readFile(path.join(folder, `${name}.wav`)));
      expect(wav.channels).toBe(2);
      expect(wav.bits).toBe(32);
      expect(wav.rate).toBe(tap.sampleRate);
      expect(wav.frames).toBe(tap.frames);
      // Never more than the last 30 s.
      expect(wav.frames).toBeLessThanOrEqual(tap.sampleRate * 30);
    }
    // The preview runs at the mix's rate, and played for 3.5 s.
    expect(meta.taps['preview-worklet']!.sampleRate).toBe(48_000);
    expect(meta.taps['preview-worklet']!.frames).toBeGreaterThanOrEqual(48_000 * 3);
    expect(meta.taps['preview-listening']!.frames).toBeGreaterThanOrEqual(48_000 * 3);
    expect(meta.taps['player-master']!.frames).toBeGreaterThan(0);
    expect(meta.taps['preview-worklet']!.context).toBe('preview');
    expect(meta.taps['player-master']!.context).toBe('player');
    expect(Object.keys(meta.clocks).sort()).toEqual(['player', 'preview']);

    const labels = meta.events.map((event) => event.label);
    expect(labels).toContain('playing true');
    expect(labels).toContain('playing false');
    // The sound was made at the listening volume, and it was not set to anything else after.
    expect(labels).toContain('sound made, listening volume 0.3700');
    expect(labels.filter((label) => label.startsWith('listening volume'))).toEqual([
      'listening volume 0.3700',
    ]);
    expect(labels).toContain('capture written');
    for (const event of meta.events) expect(typeof event.perf).toBe('number');
    // An event of the page has the time of every audio context there is when it happens.
    const written = meta.events.find((event) => event.label === 'capture written')!;
    expect(Object.keys(written.contextTimes).sort()).toEqual(['player', 'preview']);

    // What reaches the speakers is the worklet's sound at the listening volume, from the first block.
    const worklet = await floats(folder, 'preview-worklet');
    const listening = await floats(folder, 'preview-listening');
    const peak = worklet.left.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
    expect(peak).toBeGreaterThan(0.001);
    const offset =
      meta.taps['preview-listening']!.startFrame - meta.taps['preview-worklet']!.startFrame;
    let compared = 0;
    for (let k = Math.max(0, -offset); k < listening.left.length; k++) {
      const from = worklet.left[k + offset];
      if (from === undefined) break;
      // Within the float32 rounding of the product.
      expect(Math.abs(listening.left[k]! - from * (LISTEN / 100))).toBeLessThan(1e-6);
      if (Math.abs(from) > 0.001) compared++;
    }
    expect(compared).toBeGreaterThan(1000);

    const summary = await readFile(path.join(folder, 'summary.txt'), 'utf8');
    for (const name of ['preview-worklet', 'preview-listening', 'player-master']) {
      expect(summary).toContain(`${name}: `);
    }
  }, 300_000);
});
