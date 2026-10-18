import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { BLANK_IMAGES, EXCLUDED_ELEMENTS, SILENT_SOUNDS, SKIN_IMAGES, SKIN_SOUNDS } from '../src/elements.ts';
import { SKINS_DIR } from '../src/manifest.ts';
import { decodePng } from '../src/png.ts';
import { PALETTES, STYLE_NAMES, STYLES } from '../src/styles.ts';

/** A small independent `skin.ini` reader: sections of `Key: value` lines. */
function parseIni(text: string): Map<string, Map<string, string>> {
  const sections = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('//')) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      current = new Map();
      sections.set(header[1]!, current);
      continue;
    }
    const pair = /^([^:]+):\s*(.*)$/.exec(line);
    if (!pair || !current) throw new Error(`Unparsable line: ${line}`);
    expect(current.has(pair[1]!.trim()), `duplicate key ${pair[1]}`).toBe(false);
    current.set(pair[1]!.trim(), pair[2]!.trim());
  }
  return sections;
}

interface Wav {
  channels: number;
  sampleRate: number;
  bits: number;
  samples: Int16Array;
}

function parseWav(bytes: Buffer): Wav {
  const text = (offset: number): string => bytes.toString('ascii', offset, offset + 4);
  expect(text(0)).toBe('RIFF');
  expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
  expect(text(8)).toBe('WAVE');
  expect(text(12)).toBe('fmt ');
  expect(bytes.readUInt32LE(16)).toBe(16);
  expect(bytes.readUInt16LE(20)).toBe(1); // PCM
  const channels = bytes.readUInt16LE(22);
  const sampleRate = bytes.readUInt32LE(24);
  const bits = bytes.readUInt16LE(34);
  expect(bytes.readUInt32LE(28)).toBe((sampleRate * channels * bits) / 8);
  expect(bytes.readUInt16LE(32)).toBe((channels * bits) / 8);
  expect(text(36)).toBe('data');
  const size = bytes.readUInt32LE(40);
  expect(size).toBe(bytes.length - 44);
  const samples = new Int16Array(size / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(44 + i * 2);
  return { channels, sampleRate, bits, samples };
}

const peak = (samples: Int16Array): number => samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe.each(STYLE_NAMES)('the %s skin folder', (style) => {
  const dir = path.join(SKINS_DIR, style);
  const files = readdirSync(dir);
  const lower = new Set(files.map((f) => f.toLowerCase()));

  test('has every required image, as a sane PNG', () => {
    for (const name of SKIN_IMAGES) {
      const file = files.find((f) => f === `${name}@2x.png` || f === `${name}.png`);
      expect(file, name).toBeDefined();
      const png = decodePng(new Uint8Array(readFileSync(path.join(dir, file!))));
      if (BLANK_IMAGES.includes(name)) {
        expect([png.width, png.height], name).toEqual([1, 1]);
        expect(png.rgba[3], name).toBe(0);
        continue;
      }
      expect(file, name).toBe(`${name}@2x.png`);
      // @2x images have even sizes so that their centre is well defined at 1x.
      expect(png.width % 2, `${name} width`).toBe(0);
      expect(png.height % 2, `${name} height`).toBe(0);
      expect(png.width, name).toBeGreaterThanOrEqual(8);
      expect(png.height, name).toBeGreaterThanOrEqual(8);
      expect(png.width, name).toBeLessThanOrEqual(2048);
      expect(png.height, name).toBeLessThanOrEqual(2048);
      let opaque = 0;
      for (let i = 3; i < png.rgba.length; i += 4) if (png.rgba[i]! > 0) opaque++;
      // hitcircleoverlay of the neon style is intentionally empty.
      if (!(style === 'neon' && name === 'hitcircleoverlay')) expect(opaque, `${name} has visible pixels`).toBeGreaterThan(0);
    }
  });

  test('has every sound, as a valid 16-bit mono WAV', () => {
    for (const name of SKIN_SOUNDS) {
      const file = `${name}.wav`;
      expect(files, name).toContain(file);
      const wav = parseWav(readFileSync(path.join(dir, file)));
      expect([wav.channels, wav.sampleRate, wav.bits], name).toEqual([1, 44100, 16]);
      expect(wav.samples.length, name).toBeGreaterThan(0);
      const p = peak(wav.samples);
      if (SILENT_SOUNDS.includes(name)) expect(p, `${name} is silent`).toBe(0);
      else {
        expect(p, `${name} is audible`).toBeGreaterThan(100);
        expect(p, `${name} does not clip`).toBeLessThan(32767);
      }
    }
  });

  test('contains nothing else, and none of the excluded elements', () => {
    const expected = new Set([
      ...SKIN_IMAGES.map((n) => (BLANK_IMAGES.includes(n) ? `${n}.png` : `${n}@2x.png`)),
      ...SKIN_SOUNDS.map((n) => `${n}.wav`),
      'skin.ini',
    ]);
    expect(new Set(files)).toEqual(expected);
    for (const name of EXCLUDED_ELEMENTS) {
      expect(lower.has(`${name}.png`) || lower.has(`${name}@2x.png`), name).toBe(false);
    }
  });

  test('has a skin.ini that parses and matches the style', () => {
    const text = readFileSync(path.join(dir, 'skin.ini'), 'utf8');
    const ini = parseIni(text);
    const general = ini.get('General')!;
    const colours = ini.get('Colours')!;
    const fonts = ini.get('Fonts')!;
    expect(general.get('Name')).toBe(STYLES[style].title);
    expect(general.get('Author')).toBe('osu-replay-director');
    expect(general.get('Version')).toBe('2.7');
    const rgb = /^\d{1,3},\d{1,3},\d{1,3}$/;
    PALETTES[STYLES[style].palette].colours.forEach((hex, i) => {
      const n = parseInt(hex.slice(1), 16);
      expect(colours.get(`Combo${i + 1}`)).toBe(`${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`);
    });
    for (const [key, value] of colours) {
      expect(value, key).toMatch(rgb);
      for (const part of value.split(',')) expect(Number(part)).toBeLessThanOrEqual(255);
    }
    expect(fonts.get('HitCirclePrefix')).toBe('default');
    expect(fonts.get('ScorePrefix')).toBe('score');
    expect(fonts.get('ComboPrefix')).toBe('score');
    for (const key of ['HitCircleOverlap', 'ScoreOverlap', 'ComboOverlap']) {
      expect(fonts.get(key), key).toMatch(/^-?\d+$/);
    }
    // The font prefixes must resolve to files of this skin.
    expect(lower.has(`${fonts.get('HitCirclePrefix')}-0@2x.png`)).toBe(true);
    expect(lower.has(`${fonts.get('ScorePrefix')}-0@2x.png`)).toBe(true);
  });
});

test('every style shares the same sound files', () => {
  for (const name of SKIN_SOUNDS) {
    const reference = readFileSync(path.join(SKINS_DIR, STYLE_NAMES[0]!, `${name}.wav`));
    for (const style of STYLE_NAMES.slice(1)) {
      expect(readFileSync(path.join(SKINS_DIR, style, `${name}.wav`)).equals(reference), `${style}/${name}`).toBe(true);
    }
  }
});
