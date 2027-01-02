// Reads what the audio capture of test builds writes (Ctrl+Alt+Shift+D, `audio-capture.ts`).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { expect } from 'vitest';

/** Has the page write the last stretch of what it played; resolves to the folder. */
export async function captureAudio(page: Page): Promise<string> {
  await page.keyboard.press('Control+Alt+Shift+D');
  // Either message: a capture that fails says so at once, and the error goes away again.
  const toast = page.locator('.toast .msg', {
    hasText: /^(Audio capture saved to |The audio capture could not be saved: )/,
  });
  await toast.waitFor({ timeout: 60_000 });
  const said = (await toast.textContent())!;
  expect(said).toMatch(/^Audio capture saved to /);
  return said.replace('Audio capture saved to ', '').trim();
}

export interface CaptureEvents {
  clocks: Record<string, { currentTime: number; perf: number }>;
  taps: Record<
    string,
    { context: string; sampleRate: number; frames: number; startFrame: number; startTime: number }
  >;
  events: { source: string; label: string; perf: number; contextTimes: Record<string, number> }[];
}

export function wavInfo(bytes: Buffer): {
  rate: number;
  channels: number;
  bits: number;
  frames: number;
} {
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
export async function floats(folder: string, name: string): Promise<{ left: Float32Array }> {
  const bytes = await readFile(path.join(folder, `${name}.wav`));
  const frames = wavInfo(bytes).frames;
  const left = new Float32Array(frames);
  for (let k = 0; k < frames; k++) left[k] = bytes.readFloatLE(44 + k * 8);
  return { left };
}

export const captureEvents = async (folder: string): Promise<CaptureEvents> =>
  JSON.parse(await readFile(path.join(folder, 'events.json'), 'utf8')) as CaptureEvents;
