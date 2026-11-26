// End-to-end check of the audio capture of test builds: Ctrl+Alt+Shift+D writes the last stretch
// of what the preview and the player played, and what the page did, into one folder of the
// application's logs folder, and says where.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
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

describe('the audio capture', () => {
  it('writes the taps, the events and the summary when Ctrl+Alt+Shift+D is pressed', async () => {
    const slider = '[data-studio="listen-volume"]';
    await page.evaluate((selector) => {
      const input = document.querySelector<HTMLInputElement>(selector)!;
      input.value = '37';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, slider);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await page.waitForTimeout(3500);
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await page.waitForTimeout(300);

    await page.keyboard.press('Control+Alt+Shift+D');
    const toast = page.locator('.toast .msg', { hasText: 'Audio capture saved to ' });
    await toast.waitFor({ timeout: 60_000 });
    const folder = (await toast.textContent())!.replace('Audio capture saved to ', '').trim();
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
    expect(labels.some((label) => /^listening volume 0\.\d+/.test(label))).toBe(true);
    expect(labels.some((label) => label.startsWith('sound made, listening volume'))).toBe(true);
    expect(labels).toContain('capture written');
    for (const event of meta.events) expect(typeof event.perf).toBe('number');
    // An event of the page has the time of every audio context there is when it happens.
    const written = meta.events.find((event) => event.label === 'capture written')!;
    expect(Object.keys(written.contextTimes).sort()).toEqual(['player', 'preview']);

    const summary = await readFile(path.join(folder, 'summary.txt'), 'utf8');
    for (const name of ['preview-worklet', 'preview-listening', 'player-master']) {
      expect(summary).toContain(`${name}: `);
    }
  }, 300_000);
});
