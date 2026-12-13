import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOOT_BACKGROUND_FILE,
  DEFAULT_BOOT_BACKGROUND,
  DEFAULT_BOOT_TEXT,
  createBootBackground,
} from '../src/files/boot-background.ts';

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-boot-background-test-'));
  file = path.join(folder, BOOT_BACKGROUND_FILE);
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('createBootBackground', () => {
  it('gives the default colour when there is no file yet', async () => {
    expect((await createBootBackground(file)).current()).toBe(DEFAULT_BOOT_BACKGROUND);
  });

  it('gives the default colour for a file that is not JSON or not of the expected form', async () => {
    for (const content of [
      '',
      '{ not json',
      'null',
      '[]',
      '{}',
      '{"color":5}',
      '{"color":"red"}',
      '{"color":"#12345"}',
      '{"color":"#1234567"}',
      '{"color":"#12345g"}',
      '{"color":"#123456;}"}',
    ]) {
      await writeFile(file, content);
      expect((await createBootBackground(file)).current(), content).toBe(DEFAULT_BOOT_BACKGROUND);
    }
  });

  it('gives the colour of a valid file, in lower case', async () => {
    await writeFile(file, '{"color":"#0D1016"}\n');
    expect((await createBootBackground(file)).current()).toBe('#0d1016');
  });

  it('gives the colour of the text too, and the default text for a file that has none', async () => {
    await writeFile(file, '{"color":"#0D1016"}\n');
    expect((await createBootBackground(file)).currentText()).toBe(DEFAULT_BOOT_TEXT);
    await writeFile(file, '{"color":"#efeff1","text":"#5A5A63"}\n');
    const light = await createBootBackground(file);
    expect([light.current(), light.currentText()]).toEqual(['#efeff1', '#5a5a63']);
    // A text that is not a colour is the default, the background is kept.
    await writeFile(file, '{"color":"#efeff1","text":"grey"}\n');
    const odd = await createBootBackground(file);
    expect([odd.current(), odd.currentText()]).toEqual(['#efeff1', DEFAULT_BOOT_TEXT]);
  });

  it('keeps the text colour with the background, leaving it out of the file while it is the default', async () => {
    const background = await createBootBackground(file);
    await background.remember('#EFEFF1', '#5A5A63');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#efeff1', text: '#5a5a63' });
    expect(background.currentText()).toBe('#5a5a63');
    // Without a text the default one is meant (a dark page keeps the loading page's own grey).
    await background.remember('#0c0c0e');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#0c0c0e' });
    expect(background.currentText()).toBe(DEFAULT_BOOT_TEXT);
    await background.remember('#0c0c0e', DEFAULT_BOOT_TEXT);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#0c0c0e' });
    await expect(background.remember('#0c0c0e', 'red')).rejects.toThrow('#rrggbb');
  });

  const looks = {
    dark: { color: '#0c0c0e' },
    light: { color: '#efeff1', text: '#5a5a63' },
  };

  it('under System shows the look of the system setting at the time the window is made', async () => {
    let dark = false;
    const first = await createBootBackground(file, () => dark);
    // The page was light, under System, when it last ran.
    await first.remember('#efeff1', '#5a5a63', looks);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      color: '#efeff1',
      text: '#5a5a63',
      system: looks,
    });
    // The next start: the system turned dark meanwhile, so the dark look is the one shown.
    dark = true;
    const next = await createBootBackground(file, () => dark);
    expect([next.current(), next.currentText()]).toEqual(['#0c0c0e', DEFAULT_BOOT_TEXT]);
    dark = false;
    expect([next.current(), next.currentText()]).toEqual(['#efeff1', '#5a5a63']);
  });

  it('keeps the shown look at the top of the file, where an older version reads it', async () => {
    const background = await createBootBackground(file, () => true);
    await background.remember('#0c0c0e', undefined, looks);
    const body = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    expect(body.color).toBe('#0c0c0e');
    expect(body.text).toBeUndefined();
    // A fixed mode afterwards drops the pair: the shown look is then the only one.
    await background.remember('#efeff1', '#5a5a63');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#efeff1', text: '#5a5a63' });
    expect(background.current()).toBe('#efeff1');
  });

  it('reads the files of before the System looks, and ignores a pair that is not whole', async () => {
    await writeFile(file, '{"color":"#efeff1","text":"#5a5a63"}\n');
    const old = await createBootBackground(file, () => true);
    expect([old.current(), old.currentText()]).toEqual(['#efeff1', '#5a5a63']);
    await writeFile(
      file,
      '{"color":"#efeff1","system":{"dark":{"color":"#0c0c0e"},"light":{"color":"nope"}}}\n',
    );
    const odd = await createBootBackground(file, () => true);
    expect(odd.current()).toBe('#efeff1');
  });

  it('refuses a pair with a colour that is not #rrggbb', async () => {
    const background = await createBootBackground(file);
    await expect(
      background.remember('#0c0c0e', undefined, { dark: { color: 'red' }, light: looks.light }),
    ).rejects.toThrow('#rrggbb');
  });

  it('gives the default colour when the path is a folder, not a file', async () => {
    await mkdir(file);
    expect((await createBootBackground(file)).current()).toBe(DEFAULT_BOOT_BACKGROUND);
  });

  it('keeps a colour for the next start, and uses it from then on', async () => {
    const background = await createBootBackground(file);
    await background.remember('#0C0C0E');
    expect(background.current()).toBe('#0c0c0e');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#0c0c0e' });
    expect((await createBootBackground(file)).current()).toBe('#0c0c0e');
  });

  it('makes the folder of the file when it is missing', async () => {
    const nested = path.join(folder, 'not', 'there', BOOT_BACKGROUND_FILE);
    await (await createBootBackground(nested)).remember('#17181c');
    expect((await createBootBackground(nested)).current()).toBe('#17181c');
  });

  it('does not write again for the colour it already has', async () => {
    await writeFile(file, '{"color":"#0d1016"}\n');
    const background = await createBootBackground(file);
    // Were it written, the file would hold this instead.
    await writeFile(file, '{"color":"#000000"}\n');
    await background.remember('#0D1016');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#000000' });
  });

  it('keeps using the colour it had when a write fails, and writes again when asked once more', async () => {
    const background = await createBootBackground(file);
    // A folder where the file belongs: the file cannot be written there.
    await mkdir(file);
    await expect(background.remember('#0d1016')).rejects.toThrow();
    expect(background.current()).toBe(DEFAULT_BOOT_BACKGROUND);
    await rm(file, { recursive: true });
    await background.remember('#0d1016');
    expect(background.current()).toBe('#0d1016');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#0d1016' });
  });

  it('refuses what is not a #rrggbb colour and keeps the one it has', async () => {
    const background = await createBootBackground(file);
    for (const bad of ['', 'red', '#fff', '#12345g', 'url(x)']) {
      await expect(background.remember(bad)).rejects.toThrow('#rrggbb');
    }
    expect(background.current()).toBe(DEFAULT_BOOT_BACKGROUND);
  });

  it('ends with the colour asked for last when it is asked back to the one already written', async () => {
    const background = await createBootBackground(file);
    await background.remember('#0000ff');
    // Red is still being written when blue is asked for again: the file must end blue.
    const red = background.remember('#ff0000');
    const blue = background.remember('#0000ff');
    await Promise.all([red, blue]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#0000ff' });
    expect(background.current()).toBe('#0000ff');
  });

  it('ends with the last colour when several are kept at once', async () => {
    const background = await createBootBackground(file);
    await Promise.all([
      background.remember('#111111'),
      background.remember('#222222'),
      background.remember('#333333'),
    ]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ color: '#333333' });
  });
});
