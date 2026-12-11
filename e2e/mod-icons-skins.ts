// The two skins the mod icon end-to-end tests choose between, made at test time: one has the icon
// of HD (drawn with transparent edges), the other has no mod icon at all.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { encodePng } from '../packages/builtin-skin/src/png.ts';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

export const ICON_SKIN = 'Icon Skin';
export const PLAIN_SKIN = 'Plain Skin';

/** An icon of `width`×`height` pixels with a transparent margin of 10 pixels all around. */
export function iconPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 10; y < height - 10; y++) {
    for (let x = 10; x < width - 10; x++) pixels.set([...rgb, 255], (y * width + x) * 4);
  }
  return encodePng(width, height, pixels);
}

/** Writes the two skins as `.osk` files and imports them through the library's import button; waits until both are listed. */
export async function importIconSkins(launched: LaunchedApp): Promise<void> {
  const { page } = launched;
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const archives: [string, { name: string; data: Buffer }[]][] = [
    [
      ICON_SKIN,
      [{ name: 'selection-mod-hidden.png', data: Buffer.from(iconPng(88, 64, [250, 190, 40])) }],
    ],
    [PLAIN_SKIN, [{ name: 'cursor.png', data: Buffer.from(iconPng(40, 40, [90, 90, 90])) }]],
  ];
  const files: string[] = [];
  for (const [name, entries] of archives) {
    const file = path.join(picked, `${name}.osk`);
    await writeFile(
      file,
      makeZip([{ name: 'skin.ini', data: `[General]\nName: ${name}\nAuthor: e2e\n` }, ...entries]),
    );
    files.push(file);
  }
  await answerImportDialog(launched.app, files);
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForFunction(
    async (names) => {
      const result = await window.ord?.invoke('library.listSkins', {});
      return (
        result?.ok === true && names.every((name) => result.value.some((s) => s.name === name))
      );
    },
    [ICON_SKIN, PLAIN_SKIN],
  );
}
