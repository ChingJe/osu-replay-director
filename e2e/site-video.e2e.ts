// Makes the home page video, its still picture and the sharing preview: one stretch of one replay,
// its next seconds in each built-in layout in turn, so that the video shows what the app writes.
// Runs only when ORD_SITE_SHOTS is set (`npm run site:shots -- video`).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { HERO_FILES, HERO_SECONDS_PER_LAYOUT, HERO_STARTS_AT } from '../site/.vitepress/hero.ts';
import { HERO_LAYOUTS } from '../site/.vitepress/hero-layouts.ts';
import { FFMPEG } from '../test-support/ffmpeg.ts';
import { exportEnd, probe, videoFile } from './export-run.ts';
import { importFiles, invoke, screenshotDir } from './launch.ts';
import { FRAME_MS, previewHash } from './preview-rig.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { writeResult } from './shots.ts';
import {
  applyLook,
  calm,
  checkReplays,
  enabled,
  framePng,
  launched,
  launchSiteApp,
  maps,
  momentMs,
  openSecondReplay,
  outDir,
  page,
  root,
  siteDir,
} from './site-app.ts';
import { ffmpeg } from './test-videos.ts';

/** Starts the app and opens the replay the video shows in the studio. */
async function openPlay(): Promise<void> {
  await launchSiteApp({ connected: true });
  const replays = maps.sets.flatMap((set) => set.replays);
  await checkReplays(replays);
  const result = await importFiles(page, [...maps.sets.map((set) => set.archive), ...replays]);
  expect(result.ok).toBe(true);
  await page.waitForSelector(`#beatmap-sets[data-count="${maps.sets.length}"]`, {
    timeout: 120_000,
  });
  await openSecondReplay();
}

/** Takes the playfield out of the picture, so that no hit object is behind the name. */
async function hidePlayfield(): Promise<void> {
  const { timeline } = (await savedProject(page)).project;
  const clips = timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'playfield')
    .map((clip) => clip.id);
  const change = { op: 'setEnabled', clips, enabled: false, alone: true } as const;
  await page.evaluate((known) => window.__ordTestEdit!(known), change);
}

/**
 * Puts the In and Out points at `from` and `to`, fails unless the saved project has them, and
 * returns where the play is at the In point (beatmap ms).
 */
async function markPart(from: number, to: number): Promise<number> {
  // The Out point first: the app refuses an In point that is not before the Out point it has, and
  // each part starts where the one before it ended.
  for (const [ms, key] of [
    [to, 'KeyO'],
    [from, 'KeyI'],
  ] as const) {
    // At the exact frame, which a click on the ruler cannot give.
    await previewHash(page, ms);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press(key);
  }
  const is = (mark: number | null, ms: number) => mark !== null && Math.abs(mark - ms) < 1;
  const { project } = await savedProjectWhen(
    page,
    (saved) => is(saved.project.inOut.in, from) && is(saved.project.inOut.out, to),
  );
  const playfield = project.timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'playfield')!;
  // No rate mods: a millisecond of the video is one of the play.
  return playfield.inPoint + from - playfield.start;
}

/** Exports what is between the In and Out points at 1920×1080, 30 frames a second, at its best. */
async function exportMarked(file: string): Promise<void> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
  for (const [name, value] of [
    ['export-resolution', '1920x1080'],
    ['export-fps', '30'],
    ['export-quality', 'archive'],
  ] as const) {
    await page.click(`[data-select="${name}"] .select__btn`);
    await page.click(`[data-select="${name}"] [role="option"][data-value="${value}"]`);
  }
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const queue = await invoke(page, 'export.queue', {});
  const item = await exportEnd(page, queue.items.at(-1)!.id);
  expect(item.state).toBe('done');
  await copyFile(videoFile(path.join(launched.tempDir, 'videos'), item), file);
  await calm();
}

/**
 * Joins the parts without loss, encodes the home page video from that once for each size and takes
 * its still picture.
 */
async function makeHero(parts: readonly string[], folder: string): Promise<void> {
  // Each part is written again on its own: a filter over all of them at once holds the decoded
  // frames of every part in memory. All of them then have the same settings and join by copying.
  const lossless = parts.map((file, at) => {
    const copy = path.join(folder, `lossless-${at}.mp4`);
    ffmpeg(['-i', file, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-qp', '0', copy]);
    return copy;
  });
  const list = path.join(folder, 'parts.txt');
  writeFileSync(list, lossless.map((file) => `file '${path.basename(file)}'\n`).join(''));
  const joined = path.join(folder, 'joined.mkv');
  ffmpeg(['-f', 'concat', '-i', list, '-c', 'copy', joined]);
  // Kept with the results of the run: what another choice of encoding is tried on.
  await mkdir(screenshotDir, { recursive: true });
  await copyFile(joined, path.join(screenshotDir, 'site-hero-joined.mkv'));
  const small = 'scale=1280:720:flags=lanczos';
  for (const [name, crf, scale] of [
    [HERO_FILES.video, '23', []],
    [HERO_FILES.smallVideo, '25', ['-vf', small]],
  ] as const) {
    const encode = ['-c:v', 'libx264', '-preset', 'veryslow', '-crf', crf, '-g', '84'];
    const file = path.join(outDir, name);
    const web = ['-pix_fmt', 'yuv420p', '-movflags', '+faststart', file];
    // Longer than `ffmpeg` waits: the slowest preset takes its time over 1080p.
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', joined, ...scale, ...encode, ...web], {
      timeout: 600_000,
      windowsHide: true,
    });
  }
  // The frame the video starts at, so that the still picture gives way to it without a jump. The
  // exports are BT.709, which has to be said when the colours are turned into those of a picture.
  const layout = HERO_LAYOUTS.findIndex(({ name }) => name === HERO_STARTS_AT);
  const first = Math.round(layout * HERO_SECONDS_PER_LAYOUT * 30);
  const frame = `select=eq(n\\,${first}),scale=in_color_matrix=bt709:in_range=tv,format=bgra`;
  for (const [name, size] of [
    [HERO_FILES.still, ''],
    [HERO_FILES.smallStill, `,${small}`],
  ] as const) {
    const picture = [
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-quality',
      '92',
      path.join(outDir, name),
    ];
    ffmpeg(['-i', joined, '-vf', `${frame}${size}`, ...picture]);
  }
}

/** The picture shown where a link to the site is shared: a frame, the logo and the name. */
async function savePreview(): Promise<void> {
  const frame = (await readFile(await framePng())).toString('base64');
  const logo = (await readFile(path.join(root, 'packages/desktop/assets/icon.svg'))).toString(
    'base64',
  );
  await page.evaluate(
    async (pictures) => {
      // Styled through the DOM: the page's policy refuses style attributes written as HTML.
      const make = (tag: string, style: string, parts: (Node | string)[] = []): HTMLElement => {
        const element = document.createElement(tag);
        element.style.cssText = style;
        element.append(...parts);
        return element;
      };
      const image = (source: string, style: string): HTMLElement => {
        const element = make('img', style);
        (element as HTMLImageElement).src = source;
        return element;
      };
      const cover = make(
        'div',
        "position:fixed;left:0;top:0;z-index:99999;width:1280px;height:640px;overflow:hidden;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:'Saira Semi Condensed',sans-serif",
        [
          image(
            `data:image/png;base64,${pictures.frame}`,
            'position:absolute;inset:0;width:1280px;height:640px;object-fit:cover;object-position:top;filter:brightness(0.35)',
          ),
          make('div', 'position:relative;display:flex;align-items:center;gap:24px', [
            image(`data:image/svg+xml;base64,${pictures.logo}`, 'width:96px;height:96px'),
            make('span', 'font-size:64px;font-weight:700;text-transform:uppercase', [
              'osu-replay-director',
            ]),
          ]),
          make('p', 'position:relative;margin:28px 0 0;font-size:34px;font-weight:600', [
            'A video studio for osu! replays',
          ]),
        ],
      );
      cover.id = 'site-preview';
      document.body.append(cover);
      await Promise.all([...cover.querySelectorAll('img')].map((img) => img.decode()));
      await document.fonts.ready;
    },
    { frame, logo },
  );
  await page.screenshot({
    path: path.join(siteDir, 'public', 'social-preview.png'),
    clip: { x: 0, y: 0, width: 1280, height: 640 },
  });
  await page.evaluate(() => document.getElementById('site-preview')?.remove());
}

describe.skipIf(!enabled)('the video of the manual site', () => {
  let folder = '';

  afterAll(async () => {
    await launched?.close();
    if (folder !== '') await rm(folder, { recursive: true, force: true });
  });

  it('makes the home page video, its still picture and the sharing preview', async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'ord-site-video-'));
    await openPlay();
    const parts: string[] = [];
    const length = HERO_SECONDS_PER_LAYOUT * 1000;
    // On a frame of the studio, so that every part ends on the frame the next one starts on.
    const from =
      Math.round((momentMs() - (HERO_LAYOUTS.length * length) / 4) / FRAME_MS) * FRAME_MS;
    const played: number[] = [];
    for (const [at, layout] of HERO_LAYOUTS.entries()) {
      await applyLook(layout.id.slice('builtin:'.length));
      const start = from + at * length;
      played.push(await markPart(start, start + length));
      // Each part carries on the play where the one before it stopped, whatever its layout.
      expect(played[at]! - played[0]!).toBeCloseTo(at * length, 0);
      const part = path.join(folder, `part-${at}.mp4`);
      await exportMarked(part);
      expect(probe(part).video!.frames).toBe(HERO_SECONDS_PER_LAYOUT * 30);
      parts.push(part);
    }
    await writeResult(
      'site-video-parts.txt',
      HERO_LAYOUTS.map(
        ({ name }, at) =>
          `${name}: video ${Math.round(from + at * length)}-${Math.round(from + (at + 1) * length)} ms, play ${Math.round(played[at]!)}-${Math.round(played[at]! + length)} ms`,
      ).join('\n'),
    );
    await makeHero(parts, folder);
    await applyLook('arc');
    await hidePlayfield();
    await previewHash(page, from + 8000);
    await savePreview();
  }, 900_000);
});
