// The studio of a synthetic map played by Auto, for the end-to-end checks of the thumbnail
// workspace: a short map with a title, an artist and a difficulty name the thumbnail's data
// shows.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';

function thumbnailMapFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 12_000; time += 400) {
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Thumbnail Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Short',
      BeatmapID: '777',
      BeatmapSetID: '4242',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

/** The picture of the tile of the style in use as a PNG; null while it is not drawn yet. */
export async function styleTile(page: Page): Promise<string | null> {
  return page
    .locator('[data-thumb="styles"] [aria-pressed="true"] canvas')
    .evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(canvas.width / 2, 2, 1, 1);
      return data[3] === 0 ? null : canvas.toDataURL('image/png');
    });
}

/**
 * Imports the map, plays it with Auto (with the mods `autoMods`, by their acronyms) and opens the
 * studio on it.
 */
export async function openThumbnailStudio(
  launched: LaunchedApp,
  autoMods: readonly string[] = [],
): Promise<void> {
  const { page } = launched;
  await page.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Thumbnail Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      {
        name: 'Synthetic Artist - Thumbnail Song (Test Mapper) [Short].osu',
        data: thumbnailMapFile(),
      },
      { name: 'click.wav', data: clickTrackWav(16_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  if (autoMods.length > 0) {
    await page.click('[data-subtab="auto"]');
    for (const mod of autoMods) await page.click(`[data-auto-mod="${mod}"]`);
  }
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}
