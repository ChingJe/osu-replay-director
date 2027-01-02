/** The pictures of the Horns style side by side with their names, for the manual site. */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';

/** By where they are drawn, from the back to the front. */
const GROUPS = {
  'Behind the face': (name: string) => name === 'rim' || name.startsWith('back-'),
  Body: (name: string) => name.startsWith('body-'),
  Face: (name: string) => /^(eye-white|iris-.*|face|lashes|shut)$/.test(name),
  'In front of the face': (name: string) => name.startsWith('front-'),
};

/** The pictures the page tells the reader to draw. */
const TO_DRAW = [
  'back-hair',
  'body-fixed',
  'eye-white',
  'iris-fixed',
  'face',
  'lashes',
  'shut',
  'front-hair',
];

export const SHEET = '#character-sheet';

/** Covers the page with the sheet of the pictures in `folder`. */
export async function showCharacterSheet(page: Page, folder: string): Promise<void> {
  const names = (await readdir(folder)).map((file) => path.basename(file, '.png')).sort();
  const pictures = await Promise.all(
    names.map(async (name) => ({
      name,
      data: await readFile(path.join(folder, `${name}.png`), 'base64'),
    })),
  );
  const groups = Object.entries(GROUPS).map(([title, has]) => ({
    title,
    pictures: pictures
      .filter(({ name }) => has(name))
      .map((picture) => ({ ...picture, draw: TO_DRAW.includes(picture.name) })),
  }));
  const placed = groups.flatMap((group) => group.pictures);
  if (placed.length !== pictures.length) throw new Error('A picture belongs to no group');
  if (placed.filter(({ draw }) => draw).length !== TO_DRAW.length) {
    throw new Error('A picture to draw is not in the folder');
  }
  await page.evaluate(
    async ({ id, groups }) => {
      const sheet = document.createElement('div');
      sheet.id = id;
      sheet.style.cssText =
        'position:fixed;left:0;top:0;z-index:99999;width:808px;box-sizing:border-box;padding:14px 16px 16px;background:#5f6675;color:#fff;font:600 13px sans-serif';
      for (const { title, pictures } of groups) {
        const heading = document.createElement('div');
        heading.textContent = title;
        heading.style.cssText = 'margin:6px 0 6px';
        const row = document.createElement('div');
        row.style.cssText = 'display:grid;grid-template-columns:repeat(7,104px);gap:8px';
        for (const { name, data, draw } of pictures) {
          const cell = document.createElement('div');
          cell.style.cssText = `box-sizing:border-box;height:128px;border-radius:6px;overflow:hidden;background:#4a505d;border:2px solid ${draw ? '#ffc53d' : 'transparent'}`;
          const view = document.createElement('div');
          view.style.cssText = 'position:relative;height:104px;overflow:hidden';
          const img = new Image();
          img.src = `data:image/png;base64,${data}`;
          // The part of the picture that any of them paints on.
          img.style.cssText = 'position:absolute;width:132px;max-width:none;left:-15px;top:-9px';
          const label = document.createElement('div');
          label.textContent = name;
          label.style.cssText = 'font:500 10.5px/20px sans-serif;text-align:center';
          view.append(img);
          cell.append(view, label);
          row.append(cell);
        }
        sheet.append(heading, row);
      }
      document.body.append(sheet);
      await Promise.all([...sheet.querySelectorAll('img')].map((img) => img.decode()));
    },
    { id: SHEET.slice(1), groups },
  );
}

export async function hideCharacterSheet(page: Page): Promise<void> {
  await page.evaluate((sheet) => document.querySelector(sheet)?.remove(), SHEET);
}
