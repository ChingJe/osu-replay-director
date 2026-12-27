// Takes the pictures of the manual site. Every `<Shot name>` and `<HomePicture picture>` of the
// pages under `site/` has one step here that drives the app to what the text describes and saves
// `site/public/screenshots/<name>.png`; a name without a step, or a step without a name, fails.
// Also makes the home page video, its still picture and the sharing preview.
// Runs only when ORD_SITE_SHOTS is set (`npm run site:shots`).
//
// The pictures are public, so nothing of this computer may be in them, and of players only the one
// who agreed to it: the app starts on temporary data folders with no osu! installation. Every
// picture that shows a beatmap shows the real ranked sets of Featured Artists that the site maps
// manifest names (`test-support/site-maps.ts`); the run fails when the manifest or a file of it is
// missing, it never falls back to made-up beatmaps. The replays are that player's own, and so are
// the name, the picture and the profile. The osu! API and the update check are the application's
// only connections of its own; both are answered by fakes in the main process, so no request
// leaves the machine and no real key is typed. The other players of the leaderboard are made up.
import { copyFile, mkdir, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElectronApplication, Locator, Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseBeatmap, processBeatmap, readOsrHeader } from '../packages/core/src/index.ts';
import type {
  OsuBeatmap,
  OsuLeaderboard,
  OsuUser,
  ThemeItemId,
} from '../packages/core/src/index.ts';
import type { TimelineEdit } from '../packages/core/src/edit/ops/timeline-edit.ts';
import { API_SAMPLE } from '../packages/web/src/ui/api-sample.ts';
import { HERO_SECONDS_PER_LAYOUT, HERO_STARTS_AT } from '../site/.vitepress/hero.ts';
import { HERO_LAYOUTS } from '../site/.vitepress/hero-layouts.ts';
import { md5Hex } from '../test-support/hashes.ts';
import {
  SITE_LEADERBOARD_NAMES,
  siteBeatmap,
  siteLeaderboard,
} from '../test-support/site-leaderboard.ts';
import { checkSiteMapArchives, readArchiveFile, readSiteMaps } from '../test-support/site-maps.ts';
import type { SiteMapChoice, SiteMaps } from '../test-support/site-maps.ts';
import { fakeImageHost } from './fake-online.ts';
import { exportEnd, videoFile } from './export-run.ts';
import { answerImportDialog, importFiles, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { closeOpenDialogs, PANEL, putRowOnTimeline } from './media-panel.ts';
import { clickTimeline, pausePlayback, playbackSnapshot, waitForPlayback } from './player.ts';
import { previewHash, waitForPreview } from './preview-rig.ts';
import { waitForInspector } from './inspector.ts';
import { leaveToLibrary } from './screen-report.ts';
import { savedClipIdsOfType, savedElementClips, selectClip } from './studio-elements.ts';
import { setOutlineOpen, setShadowOpen, setThemeOpen } from './theme-section.ts';
import { markAt, rulerBox } from './timeline-parts.ts';
import { ffmpeg } from './test-videos.ts';
import { calendarNow } from './timing.ts';
import { writeResult } from './shots.ts';
import { setStylesOpen } from './style-menu.ts';

const enabled = process.env.ORD_SITE_SHOTS !== undefined && process.env.ORD_SITE_SHOTS !== '';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const outDir = path.join(siteDir, 'public', 'screenshots');

/** The window every picture is taken in (CSS pixels; the pictures are at 1×). */
const WINDOW = { width: 1600, height: 1000 };

/** The names of the `<Shot>` tags of the pages of the site. */
async function shotNames(): Promise<string[]> {
  const names: string[] = [];
  const files = await readdir(siteDir, { recursive: true, encoding: 'utf8' });
  for (const file of files) {
    const parts = file.split(path.sep);
    if (!file.endsWith('.md') || ['.vitepress', 'node_modules', 'public'].includes(parts[0]!))
      continue;
    const text = await readFile(path.join(siteDir, file), 'utf8');
    for (const [tag, element] of text.matchAll(/<(Shot|HomePicture)\b[^>]*>/g)) {
      const attribute = element === 'Shot' ? /\sname\s*=\s*"([^"]*)"/ : /\spicture\s*=\s*"([^"]*)"/;
      const name = attribute.exec(tag)?.[1];
      if (name === undefined) continue;
      // The name becomes a file name under `site/public/screenshots`: never a path.
      if (path.basename(name) !== name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        throw new Error(`The picture "${name}" of ${file} is not a plain file name`);
      }
      names.push(name);
    }
  }
  return [...new Set(names)];
}

/** Where the picture of the player is, on the image host. */
const PLAYER_PICTURE = 'https://a.ppy.sh/0?1.jpeg';

/** The website's profile of the player: the numbers the app itself shows as its sample. */
const PLAYER: OsuUser = {
  ...API_SAMPLE.player.online!,
  // An export refuses the sample's id 0.
  userId: 4_200_000_001,
  avatarUrl: PLAYER_PICTURE,
};

/** Refuses a replay of anyone but the player who agreed to be shown. */
async function checkReplays(files: readonly string[]): Promise<void> {
  for (const file of files) {
    const { playerName } = readOsrHeader(await readFile(file));
    if (playerName !== PLAYER.username) {
      throw new Error(`${path.basename(file)} was played by someone the pictures may not show`);
    }
  }
}

/** The website's record and leaderboard of the played difficulty, made up around its real facts. */
async function playedOnline(sets: SiteMaps): Promise<FakeOnline> {
  const { set, difficulty } = sets.play;
  const bytes = await readArchiveFile(set.archive, difficulty.file);
  const beatmap = processBeatmap(parseBeatmap(bytes.toString('utf8'), 'stable'));
  const facts = {
    md5: md5Hex(bytes),
    version: difficulty.name,
    title: set.title,
    artist: set.artist,
    creator: set.creator,
    objects: beatmap.hitObjects.length,
    maxCombo: beatmap.maxCombo,
    stars: difficulty.stars,
  };
  const now = calendarNow();
  return {
    beatmap: siteBeatmap(facts),
    leaderboard: siteLeaderboard(facts, now),
    player: PLAYER,
    now,
  };
}

/** What the fake website knows: the played beatmap and its leaderboard (see `site-leaderboard.ts`). */
interface FakeOnline {
  beatmap: OsuBeatmap;
  leaderboard: OsuLeaderboard;
  player: OsuUser;
  /** When everything was fetched and the connection checked, by the calendar. */
  now: number;
}

/**
 * Answers every `osuApi.*` channel, and the `updates.*` channels, in the main process: a made-up
 * API client that is never connected to a real account and knows one player, one beatmap and its
 * leaderboard (no other beatmap, score or player exists for it), and an update check that finds
 * nothing. Through these channels no request goes to osu! or GitHub.
 */
async function fakeApi(app: ElectronApplication, online: FakeOnline): Promise<void> {
  await app.evaluate(({ ipcMain }, known) => {
    type Handler = (event: unknown, ...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const original = handlers.get('ord:invoke')!;
    let clientId: number | null = null;
    const status = () => ({
      state: clientId === null ? 'notConfigured' : 'connected',
      clientId,
      requestsLastMinute: clientId === null ? 0 : 3,
      requestsPerMinute: 30,
      keychain: 'the system keychain',
      checkedAt: clientId === null ? null : known.now,
    });
    /** The leaderboard rows with exactly the mods asked for, at most `limit`. */
    const leaderboardFor = (request: { beatmapId: number; mods: string[]; limit: number }) => {
      if (request.beatmapId !== known.leaderboard.beatmapId) return null;
      const wanted = [...request.mods].sort().join();
      const scores = known.leaderboard.scores
        .filter(
          (score) =>
            request.mods.length === 0 ||
            score.mods
              .map((mod) => mod.acronym)
              .sort()
              .join() === wanted,
        )
        .slice(0, request.limit);
      return { ...known.leaderboard, mods: request.mods, scores };
    };
    const answered = (value: unknown) => ({
      ok: true,
      value: { value, fetchedAt: known.now, expired: null },
    });
    handlers.set('ord:invoke', async (event, channel, request) => {
      switch (String(channel)) {
        // The update check is answered with "no update" and never asks GitHub: no banner shows.
        case 'updates.status':
        case 'updates.check':
        case 'updates.dismiss': {
          const real = (await original(event, 'updates.status', {})) as {
            ok: boolean;
            value?: Record<string, unknown>;
          };
          return real.ok
            ? { ok: true, value: { ...real.value, available: null, failed: false } }
            : real;
        }
        case 'osuApi.status':
        case 'osuApi.test':
          return { ok: true, value: status() };
        case 'osuApi.connect':
          clientId = (request as { clientId: number }).clientId;
          return { ok: true, value: status() };
        case 'osuApi.disconnect':
          clientId = null;
          return { ok: true, value: status() };
        case 'osuApi.beatmap':
          return answered(
            (request as { md5: string }).md5 === known.beatmap.md5 ? known.beatmap : null,
          );
        case 'osuApi.cachedBeatmap':
          return {
            ok: true,
            value: (request as { md5: string }).md5 === known.beatmap.md5 ? known.beatmap : null,
          };
        case 'osuApi.cachedLeaderboard':
          return {
            ok: true,
            value: leaderboardFor(request as { beatmapId: number; mods: string[]; limit: number }),
          };
        case 'osuApi.leaderboard': {
          const board = leaderboardFor(
            request as { beatmapId: number; mods: string[]; limit: number },
          );
          return board === null
            ? { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } }
            : answered(board);
        }
        case 'osuApi.user':
          return (request as { username?: string }).username === known.player.username
            ? answered(known.player)
            : { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } };
        // Downloaded as usual, from the fake image host.
        case 'osuApi.pictures':
          return original(event, channel, request);
        default:
          // Every other data channel is refused; none reaches the real handler.
          if (String(channel).startsWith('osuApi.')) {
            return { ok: false, error: { code: 'NOT_FOUND', message: 'Nothing found.' } };
          }
          return original(event, channel, request);
      }
    });
  }, online);
}

let launched: LaunchedApp;
let page: Page;
let maps: SiteMaps;
/** Where the horizontal version stood when the vertical one was opened, video ms. */
let horizontalAtMs = 0;
const shown = new Set<string>();

/** A rectangle of the page, in CSS pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest box that holds every one of `boxes`. */
function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

/** Where the elements `targets` are on the page, as one box. */
async function boxOf(...targets: Locator[]): Promise<Box> {
  return union(await Promise.all(targets.map(async (target) => (await target.boundingBox())!)));
}

/**
 * Saves a picture of the page as `name`: the whole window, or `clip` (an element, or a box of
 * the page) with a margin.
 */
async function save(
  name: string,
  clip?: { target: Locator | Box; margin?: number } | undefined,
): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `${name}.png`);
  if (clip === undefined) {
    // Without the footer of the library screen, which names the folder of this computer's library.
    const version = page.locator('span[data-field="version"]');
    const footer = (await version.isVisible()) ? await version.locator('..').boundingBox() : null;
    await page.screenshot({
      path: file,
      clip: { x: 0, y: 0, width: WINDOW.width, height: footer?.y ?? WINDOW.height },
    });
  } else {
    const box = 'boundingBox' in clip.target ? (await clip.target.boundingBox())! : clip.target;
    const margin = clip.margin ?? 12;
    const x = Math.max(0, Math.floor(box.x - margin));
    const y = Math.max(0, Math.floor(box.y - margin));
    await page.screenshot({
      path: file,
      clip: {
        x,
        y,
        width: Math.min(WINDOW.width - x, Math.ceil(box.width + 2 * margin)),
        height: Math.min(WINDOW.height - y, Math.ceil(box.height + 2 * margin)),
      },
    });
  }
  shown.add(name);
}

/** Lets the pointer rest where it cannot light anything up, and the page settle. */
async function settle(selectors: readonly string[]): Promise<void> {
  await page.mouse.move(WINDOW.width - 2, WINDOW.height - 2);
  await waitForStableLayout(page, selectors);
}

/**
 * Waits until the studio is calm: no toast, no tip left from a click (the button that was
 * pressed keeps the focus, and with it its tip), and no save under way.
 */
async function calm(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForSelector('.toast', { state: 'detached', timeout: 20_000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Saving…'), undefined, {
    timeout: 20_000,
  });
}

/** Waits for `locator` to match, then fails with a clear message unless it matches one element. */
async function exactlyOne(locator: Locator, what: string): Promise<void> {
  await locator.first().waitFor();
  const count = await locator.count();
  if (count !== 1) throw new Error(`Expected one ${what} in the library, found ${count}`);
}

/**
 * Selects `set` in the library and then `difficulty` of it. The list only holds the rows in view,
 * so the search narrows it to the set first, and is cleared again afterwards.
 */
async function selectInLibrary(choice: SiteMapChoice): Promise<void> {
  await page.fill('#library-search', choice.set.title);
  const row = page.locator('#beatmap-sets .library-set').filter({
    has: page.locator('.library-set__title').getByText(choice.set.title, { exact: true }),
  });
  await exactlyOne(row, `set row "${choice.set.title}"`);
  await row.click();
  const difficulty = page.locator('#detail [data-md5]').filter({
    has: page.locator('.difficulty-row__name').getByText(choice.difficulty.name, { exact: true }),
  });
  await exactlyOne(difficulty, `difficulty row "${choice.difficulty.name}"`);
  await difficulty.click();
  await page.fill('#library-search', '');
  await page.waitForSelector(`#beatmap-sets[data-count="${maps.sets.length}"]`);
  // Back in the full list, scrolled to the selected set (a row that is out of view is not drawn).
  const reached = await page.evaluate(async () => {
    const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
    const frames = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    for (let top = 0; top < list.scrollHeight; top += list.clientHeight / 2) {
      list.scrollTop = top;
      await frames();
      const row = list.querySelector('[data-set-id][aria-selected="true"]');
      if (row !== null) {
        row.scrollIntoView({ block: 'center' });
        return true;
      }
    }
    return false;
  });
  expect(reached).toBe(true);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function openShape(shape: 'horizontal' | 'vertical'): Promise<void> {
  const side = `[data-studio="shape"] [data-shape="${shape}"]`;
  await page.click(side);
  await page.waitForSelector(`${side}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready);
}

async function applyVertical(look: string): Promise<void> {
  const row = `[data-layout-preset="builtin:${look}-vertical"]`;
  await page.click(row);
  await page.waitForSelector(`${row}[aria-pressed="true"]`);
  await calm();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** Opens a category of the settings. */
async function openSettings(category: string): Promise<void> {
  await page.click('#settings-button');
  await page.click(`[data-category="${category}"]`);
}

/** A moment with a full screen of elements, video ms. */
const momentMs = () => maps.playMomentMs - 20_000;

/** The row of a replay of `title` in the Replays tab. */
const replayRow = (title: string): Locator =>
  page.locator('#replay-table [data-replay]', { hasText: title }).first();

async function studioIsReady(): Promise<void> {
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready, 120_000);
}

/** Opens in the studio the replay of the played difficulty that the player screen did not. */
async function openSecondReplay(): Promise<void> {
  await page.click('[data-tab="beatmaps"]');
  await selectInLibrary(maps.play);
  await page.click('#detail [data-replay] >> nth=1 >> [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await pausePlayback(page);
  await page.keyboard.press('KeyE');
  await studioIsReady();
}

/** Applies a built-in layout to the horizontal version. */
async function applyLook(look: string): Promise<void> {
  const row = `[data-layout-preset="builtin:${look}"]`;
  await page.click('[data-tab="layouts"]');
  await page.click(row);
  await page.waitForSelector(`${row}[aria-pressed="true"]`);
  await calm();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

async function edit(change: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((asked) => window.__ordTestEdit!(asked), change);
  expect(refused).toBeNull();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** Where the element of a clip is in the frame on show, in the pixels of a 1920 wide frame. */
async function elementBox(id: string): Promise<Box> {
  const box = (await page.evaluate(() => window.__ordTestPreview!.rects()))[id];
  if (box === undefined) throw new Error('The element is not in the frame on show');
  return box;
}

/** The frame on show as a PNG file. */
async function framePng(): Promise<string> {
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  const file = path.join(launched.tempDir, 'frame.png');
  await writeFile(file, Buffer.from(url!.split(',')[1]!, 'base64'));
  return file;
}

/** Saves a part of the frame on show, given on a 1920 wide frame, as the picture `name`. */
async function saveFrame(name: string, part: Box, width?: number): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const frame = await framePng();
  const drawn = (await page.evaluate(() => window.__ordTestPreview!.status().size))!.width;
  const k = drawn / 1920;
  const x = Math.max(0, Math.round(part.x * k));
  const y = Math.max(0, Math.round(part.y * k));
  const crop = `crop=min(${Math.round(part.width * k)}\\,iw-${x}):min(${Math.round(part.height * k)}\\,ih-${y}):${x}:${y}`;
  const scale = width === undefined ? '' : `,scale=${width}:-2:flags=lanczos`;
  ffmpeg(['-i', frame, '-vf', `${crop}${scale}`, path.join(outDir, `${name}.png`)]);
  shown.add(name);
}

/** A picture of the inspector from the heading that folds `fold` down, `height` pixels of it. */
async function saveFromHeading(name: string, fold: string, height: number): Promise<void> {
  const inspector = page.locator('[data-studio="inspector"]');
  const heading = inspector.locator(`[data-studio="${fold}"]`);
  await heading.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await calm();
  await settle(['[data-studio="inspector"]']);
  const panel = (await inspector.boundingBox())!;
  const top = (await heading.boundingBox())!.y - 6;
  await save(name, {
    target: { ...panel, y: top, height: Math.min(height, panel.y + panel.height - top) },
    margin: 0,
  });
}

/** A picture of the inspector's section headed `title`, down to the next heading. */
async function saveSection(name: string, title: string): Promise<void> {
  const inspector = page.locator('[data-studio="inspector"]');
  const heading = inspector.locator('.studio-sec', { hasText: title }).first();
  await heading.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await settle(['[data-studio="inspector"]']);
  const box = await heading.evaluate((start) => {
    let end: Element = start;
    while (end.nextElementSibling?.matches(':not(.studio-sec)') === true) {
      end = end.nextElementSibling;
    }
    const panel = start.closest('[data-studio="inspector"]')!.getBoundingClientRect();
    const { top } = start.getBoundingClientRect();
    const bottom = Math.min(end.getBoundingClientRect().bottom + 8, panel.bottom);
    return { x: panel.x, y: top, width: panel.width, height: bottom - top };
  });
  await save(name, { target: box, margin: 0 });
}

/** The part of the video the card `name` of the Cards track covers, ms. */
async function cardRange(name: string): Promise<{ from: number; to: number }> {
  const clips = page.locator('[data-lane="cards"] [data-clip]');
  for (let at = 0; at < (await clips.count()); at++) {
    await clips.nth(at).click();
    await waitForInspector(page);
    const inspector = page.locator('[data-studio="inspector"]');
    if ((await inspector.locator('.studio-insp__name').first().innerText()) !== name) continue;
    const times = /(\d+):(\d\d(?:\.\d+)?)\s*–\s*(\d+):(\d\d(?:\.\d+)?)/.exec(
      await inspector.innerText(),
    );
    if (times === null) break;
    const ms = (minutes: string, seconds: string) =>
      (Number(minutes) * 60 + Number(seconds)) * 1000;
    return { from: ms(times[1]!, times[2]!), to: ms(times[3]!, times[4]!) };
  }
  throw new Error(`No range of the card "${name}" in the inspector`);
}

/** Exports the video from `from` to `to` ms at 1920×1080 and 30 frames a second. */
async function exportPart(from: number, to: number): Promise<string> {
  for (const [ms, key] of [
    [from, 'KeyI'],
    [to, 'KeyO'],
  ] as const) {
    // At the exact frame, which a click on the ruler cannot give.
    await previewHash(page, ms);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press(key);
  }
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
  await page.click('[data-select="export-resolution"] .select__btn');
  await page.click('[data-select="export-resolution"] [role="option"][data-value="1920x1080"]');
  await page.click('[data-select="export-fps"] .select__btn');
  await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const queue = await invoke(page, 'export.queue', {});
  const item = await exportEnd(page, queue.items.at(-1)!.id);
  expect(item.state).toBe('done');
  const file = path.join(launched.tempDir, `part-${Math.round(from)}.mp4`);
  await copyFile(videoFile(path.join(launched.tempDir, 'videos'), item), file);
  await calm();
  return file;
}

/** Joins one part of each layout into the home page video, and takes its still picture. */
function makeHero(parts: readonly string[]): void {
  const frames = Math.round(HERO_SECONDS_PER_LAYOUT * 30);
  const trimmed = parts.map(
    (_, at) =>
      `[${at}:v]trim=end_frame=${frames},setpts=PTS-STARTPTS,scale=1280:720:flags=lanczos[v${at}];`,
  );
  const joined = `${parts.map((_, at) => `[v${at}]`).join('')}concat=n=${parts.length}:v=1[out]`;
  ffmpeg([
    ...parts.flatMap((file) => ['-i', file]),
    '-filter_complex',
    `${trimmed.join('')}${joined}`,
    '-map',
    '[out]',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '27',
    '-g',
    '84',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    path.join(outDir, 'hero.mp4'),
  ]);
  const still = HERO_LAYOUTS.findIndex((layout) => layout.name === HERO_STARTS_AT);
  ffmpeg([
    '-i',
    parts[still]!,
    '-frames:v',
    '1',
    '-vf',
    'scale=1280:720:flags=lanczos',
    '-c:v',
    'libwebp',
    '-quality',
    '82',
    path.join(outDir, 'hero.webp'),
  ]);
}

/** The picture shown where a link to the site is shared: a frame, the logo and the name. */
async function savePreview(): Promise<void> {
  const frame = (await readFile(await framePng())).toString('base64');
  const logo = (await readFile(path.join(root, 'packages/desktop/assets/icon.svg'))).toString(
    'base64',
  );
  await page.evaluate(
    async (pictures) => {
      const cover = document.createElement('div');
      cover.id = 'site-preview';
      cover.style.cssText =
        "position:fixed;left:0;top:0;z-index:99999;width:1280px;height:640px;overflow:hidden;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:'Saira Semi Condensed',sans-serif";
      cover.innerHTML = `<img src="data:image/png;base64,${pictures.frame}" style="position:absolute;inset:0;width:1280px;height:640px;object-fit:cover;filter:brightness(0.35)"><div style="position:relative;display:flex;align-items:center;gap:24px"><img src="data:image/svg+xml;base64,${pictures.logo}" style="width:96px;height:96px"><span style="font-size:64px;font-weight:700;text-transform:uppercase">osu-replay-director</span></div><p style="position:relative;margin:28px 0 0;font-size:34px;font-weight:600">A video studio for osu! replays</p>`;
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

describe.skipIf(!enabled)('the pictures of the manual site', () => {
  const steps: Record<string, () => Promise<void>> = {};

  beforeAll(async () => {
    // Before the app starts: without the real sets there is nothing to take pictures of.
    maps = readSiteMaps();
    await checkSiteMapArchives(maps);
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize(WINDOW);
    await fakeApi(launched.app, await playedOnline(maps));
    await fakeImageHost(launched, { [PLAYER_PICTURE]: await readFile(maps.playerPicture) });
  }, 300_000);

  afterEach(async () => {
    await page.mouse.up().catch(() => undefined);
    // A step that failed must not leave a dialog or the settings over the next one.
    await closeOpenDialogs(page).catch(() => undefined);
    if (await page.isVisible('.settings').catch(() => false)) await page.keyboard.press('Escape');
  });

  afterAll(async () => {
    await launched?.close();
  });

  it('has a step for every picture of the pages and a page for every step', async () => {
    const names = (await shotNames()).sort();
    expect(Object.keys(steps).sort()).toEqual(names);
  });

  // Page order of the app: the welcome (nothing imported yet), the settings, the library, the
  // player, then the studio (one play), the dialog and the thumbnail.
  steps['getting-started-welcome'] = async () => {
    await page.waitForSelector('#onboarding');
    await settle(['#onboarding']);
    await save('getting-started-welcome');
  };

  steps['getting-started-api'] = async () => {
    // Before: the wizard's first step; after: the connected state, one above the other in one picture.
    await openSettings('api');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    // The animation stands still, on its second step.
    await page.click('[data-action="key-steps-play"][aria-label="Pause"]');
    await page.click('[data-key-step="2"]');
    const part = async (height: number) => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const row = page.locator('[data-setting="api"]');
      await row.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      await settle(['.settings']);
      const box = (await row.boundingBox())!;
      const clip = { x: box.x, y: box.y, width: Math.round(box.width), height };
      const png = (await page.screenshot({ clip })).toString('base64');
      return { png, width: clip.width, height };
    };
    const before = await part(460);
    await page.click('[data-action="api-next"]');
    await page.fill('#api-client-id', '12345');
    await page.fill('#api-secret', 'x'.repeat(40));
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="3"]');
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-api="wizard"] [data-note="success"]');
    await page.click('[data-action="api-finish"]');
    await page.waitForSelector('[data-api="connected"]');
    const after = await part(240);
    const images = [
      ['Before connecting', before],
      ['After connecting', after],
    ] as const;
    await page.evaluate((pictures) => {
      const cover = document.createElement('div');
      cover.id = 'site-shots-cover';
      cover.style.cssText =
        'position:fixed;left:0;top:0;z-index:99999;display:flex;flex-direction:column;gap:20px;padding:20px;background:#17181c;color:#cfd2da;font:600 13px sans-serif';
      for (const [label, { png, width, height }] of pictures) {
        const column = document.createElement('div');
        const caption = document.createElement('div');
        caption.textContent = label;
        caption.style.cssText = 'margin-bottom:8px';
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        img.style.cssText = `display:block;width:${width}px;height:${height}px;border:1px solid #333`;
        column.append(caption, img);
        cover.append(column);
      }
      document.body.append(cover);
    }, images);
    await page.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll<HTMLImageElement>('#site-shots-cover img')].map((img) =>
          img.decode(),
        ),
      );
    });
    await save('getting-started-api', { target: page.locator('#site-shots-cover'), margin: 0 });
    await page.evaluate(() => document.getElementById('site-shots-cover')?.remove());
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  };

  steps['settings-window'] = async () => {
    // The Playback category: it names no folder or account of this computer.
    await openSettings('playback');
    await page.waitForSelector('.settings');
    await settle(['.settings']);
    await save('settings-window');
    await page.fill('[data-setting-slider="background-dim"]', '90');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  };

  steps['library-overview'] = async () => {
    const replays = maps.sets.flatMap((set) => set.replays);
    await checkReplays(replays);
    const result = await importFiles(page, [...maps.sets.map((set) => set.archive), ...replays]);
    expect(result.ok).toBe(true);
    await page.waitForSelector(`#beatmap-sets[data-count="${maps.sets.length}"]`, {
      timeout: 120_000,
    });
    // The list's header shows a progress while the star ratings of the new sets are computed.
    await page.waitForFunction(() => !document.body.innerText.includes('Computing '), undefined, {
      timeout: 120_000,
    });
    await selectInLibrary(maps.detail);
    await page.waitForSelector('#detail [data-replay]');
    await settle(['#beatmap-sets', '#detail']);
    await save('library-overview');
  };

  steps['first-video-choose-replay'] = async () => {
    await selectInLibrary(maps.play);
    await page.waitForSelector('#detail [data-replay]');
    await settle(['#detail']);
    const detail = (await page.locator('#detail').boundingBox())!;
    const art = (await page.locator('#detail .detail__head').boundingBox())!;
    const top = art.y + art.height;
    await save('first-video-choose-replay', {
      target: { x: detail.x, y: top, width: detail.width, height: 500 },
      margin: 0,
    });
  };

  steps['library-replays'] = async () => {
    await page.click('[data-tab="replays"]');
    await replayRow(maps.play.set.title).click();
    await settle(['#replay-table', '#replay-panel']);
    await save('library-replays');
    await page.click('[data-tab="beatmaps"]');
  };

  steps['playback-overview'] = async () => {
    await selectInLibrary(maps.play);
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    const paused = await pausePlayback(page);
    // A click lands on a pixel of the bar, so it goes just before the moment and the rest is
    // stepped by frames.
    await clickTimeline(page, maps.playMomentMs - 200, paused.range);
    for (let i = 0; i < 40; i++) {
      if ((await playbackSnapshot(page))!.time >= maps.playMomentMs) break;
      await page.keyboard.press('Period');
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await waitForPlayback(
      page,
      ({ widgets }) =>
        widgets?.leaderboard?.rows.some((row) => SITE_LEADERBOARD_NAMES.includes(row.username)) ===
        true,
    );
    await settle(['.playback-stage canvas']);
    await save('playback-overview');
  };

  steps['first-video-edit-button'] = async () => {
    // The bottom-right end of the player's controls, with the button that opens the studio.
    const button = (await page.locator('[data-player="studio"]').boundingBox())!;
    await settle(['[data-player="studio"]']);
    const left = button.x - 30;
    await save('first-video-edit-button', {
      target: { x: left, y: button.y, width: WINDOW.width - left, height: button.height },
      margin: 10,
    });
  };

  steps['studio-overview'] = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
    // The picture of the Showcase layout preset: more elements than the default has.
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await calm();
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-overview');
  };

  steps['studio-vertical'] = async () => {
    horizontalAtMs = await page.evaluate(() => window.__ordTestPreview!.time());
    await openShape('vertical');
    await page.click('[data-tab="layouts"]');
    await applyVertical('arc');
    const momentMs = 60 * 1000;
    await previewHash(page, momentMs);
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-vertical');
  };

  steps['layout-presets-vertical'] = async () => {
    const momentMs = 20 * 1000;
    const frames: string[] = [];
    for (const look of ['arc', 'hairline', 'facet']) {
      await applyVertical(look);
      await previewHash(page, momentMs);
      const url = await page.evaluate(() => window.__ordTestPreview!.png());
      const file = path.join(launched.tempDir, `vertical-${look}.png`);
      await writeFile(file, Buffer.from(url!.split(',')[1]!, 'base64'));
      frames.push(file);
    }
    const small = 'scale=540:960:flags=lanczos,format=rgba';
    const gap = 'pad=570:960:0:0:color=black@0';
    ffmpeg([
      ...frames.flatMap((file) => ['-i', file]),
      '-filter_complex',
      `[0]${small},${gap}[a];[1]${small},${gap}[b];[2]${small}[c];[a][b][c]hstack=3`,
      path.join(outDir, 'layout-presets-vertical.png'),
    ]);
    shown.add('layout-presets-vertical');
    // The next steps go on in the horizontal version, where it was left.
    await openShape('horizontal');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await previewHash(page, horizontalAtMs);
  };

  steps['studio-select-element'] = async () => {
    // The strain graph of the Showcase layout, at the left of the picture.
    const box = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.098, box.y + box.height * 0.267);
    await page.waitForSelector('[data-studio="selection"]:not([hidden])');
    await waitForInspector(page);
    // The inspector's heading names the clip that the click selected.
    expect(
      await page.locator('[data-studio="inspector"] .studio-insp__name').first().innerText(),
    ).toBe('Strain graph');
    await calm();
    await settle(['.playback-stage .preview-canvas']);
    await save('studio-select-element');
  };

  steps['studio-timeline'] = async () => {
    await page.keyboard.press('Control+Shift+KeyA');
    // Opens the groups of tracks, one at a time: the timeline draws its rows again as one opens.
    for (let tries = 0; tries < 4; tries++) {
      const pressed = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>(
          '[data-act="collapse"][aria-label^="Expand"]',
        );
        button?.click();
        return button !== null;
      });
      if (!pressed) break;
      await waitForStableLayout(page, ['[data-studio="timeline"]']);
    }
    await settle(['[data-studio="timeline"]']);
    await save('studio-timeline', { target: page.locator('[data-studio="timeline"]'), margin: 0 });
  };

  steps['style-packs-picker'] = async () => {
    // The player card at the start of the video: a card shows a picture of each style.
    const card = page.locator('[data-lane="cards"] [data-kind="scene"]').first();
    await card.click();
    await waitForInspector(page);
    await setStylesOpen(page, true);
    await settle(['[data-studio="style-picker"]']);
    await save('style-packs-picker', {
      target: page.locator('[data-studio="inspector"]'),
      margin: 0,
    });
  };

  steps['export-dialog'] = async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await settle(['dialog[data-dialog="export"]']);
    await save('export-dialog', {
      target: page.locator('dialog[data-dialog="export"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  };

  steps['thumbnail-editor'] = async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    // The button that is now where the click was opens its tooltip, over the switches.
    await page.waitForSelector('.tooltip.is-open');
    await page.mouse.move(WINDOW.width / 2, WINDOW.height - 10);
    await page.waitForSelector('.tooltip.is-open', { state: 'detached' });
    await settle(['[data-thumb="canvas"]']);
    await save('thumbnail-editor');
  };

  // The task pages: back in the video workspace, with the Showcase layout preset on the project.
  steps['first-video-layouts'] = async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('[data-studio="timeline"]');
    await page.click('[data-tab="layouts"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"]');
    await calm();
    await settle(['.studio-lib']);
    await save('first-video-layouts', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['first-video-in-out'] = async () => {
    await markAt(page, 6000, 'KeyI');
    await markAt(page, 24_000, 'KeyO');
    await page.waitForFunction(() =>
      document.querySelector('[data-studio="io-controls"]')?.textContent?.includes('OUT'),
    );
    await calm();
    await settle(['[data-studio="io-controls"]', '[data-studio="timeline"]']);
    const ruler = await rulerBox(page);
    await save('first-video-in-out', {
      target: union([(await page.locator('[data-studio="io-controls"]').boundingBox())!, ruler]),
      margin: 6,
    });
  };

  steps['first-video-export-end'] = async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await settle(['dialog[data-dialog="export"]']);
    const dialog = (await page.locator('dialog[data-dialog="export"]').boundingBox())!;
    const range = (await page.locator('[data-segmented="export-range"]').boundingBox())!;
    const top = range.y - 12;
    await save('first-video-export-end', {
      target: { ...dialog, y: top, height: dialog.y + dialog.height - top },
      margin: 0,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.click('button[aria-label="Clear In and Out"]');
  };

  const saveDialog = 'dialog[data-dialog="layout-preset-save"]';
  steps['layout-presets-save'] = async () => {
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${saveDialog}[open]`);
    await page.fill('[data-field="layout-preset-name"]', 'My channel look');
    await page.click(`${saveDialog} summary`);
    await settle([saveDialog]);
    await save('layout-presets-save', { target: page.locator(saveDialog), margin: 16 });
    await page.click(`${saveDialog} [data-action="confirm"]`);
    await page.waitForSelector(saveDialog, { state: 'detached' });
    await page.waitForSelector('[data-layout-preset^="layoutPreset:"][aria-pressed="true"]');
    await calm();
  };

  steps['layout-presets-tab'] = async () => {
    await settle(['.studio-lib']);
    await save('layout-presets-tab', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['layout-presets-modified'] = async () => {
    // Turning the pp counter off is a change since the layout preset was saved.
    const [pp] = await savedClipIdsOfType(page, 'pp');
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: false, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]');
    await calm();
    await page.evaluate(() => {
      document.querySelector('[data-studio="library"]')!.scrollTop = 0;
    });
    await settle(['.studio-lib']);
    await save('layout-presets-modified', { target: page.locator('.studio-lib'), margin: 0 });
    // Back to the layout preset, so that the pictures after this one show it unchanged.
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: true, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    await calm();
  };

  steps['timeline-razor'] = async () => {
    await page.click('[data-studio="razor-tool"]');
    await page.waitForSelector('[data-studio="razor-tool"][aria-pressed="true"]');
    await settle(['[data-studio="timeline"]']);
    await save('timeline-razor', {
      target: await boxOf(page.locator('.studio-tl__tools'), page.locator('[data-lane="cards"]')),
      margin: 6,
    });
    await page.click('[data-studio="select-tool"]');
  };

  steps['timeline-clip-menu'] = async () => {
    const clip = page.locator('.tl-clip[data-kind="playfield"]').first();
    await clip.click({ button: 'right' });
    await page.waitForSelector('[role="menu"] [data-item="ripple"]');
    await settle(['[role="menu"]']);
    // Without the last 20 pixels of the time line: its status line still names the last edit.
    const shown = await boxOf(
      page.locator('[data-studio="timeline"]'),
      page.locator('[role="menu"]'),
    );
    await save('timeline-clip-menu', {
      target: { ...shown, height: shown.height - 20 },
      margin: 0,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  steps['timeline-transitions'] = async () => {
    await page.click('button[data-tab="transitions"]');
    const row = page.locator('[data-transition-row="crossDissolve"]');
    await row.waitFor();
    // The time line scrolled to its top, where the Cards lane is.
    await page.evaluate(() => {
      document.querySelector('[data-studio="timeline-scroll"]')!.scrollTop = 0;
    });
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    const from = (await row.boundingBox())!;
    const lane = (await page.locator('.tl-lane[data-lane="cards"]').boundingBox())!;
    const scroll = (await page.locator('[data-studio="timeline-scroll"]').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(scroll.x + scroll.width / 2, lane.y + lane.height / 2, { steps: 12 });
    await page.waitForSelector('.tl-zone');
    // Onto the first place it can go.
    const zone = (await page.locator('.tl-zone').first().boundingBox())!;
    await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForSelector('.tl-transition');
    await calm();
    await settle(['[data-studio="timeline"]']);
    await save('timeline-transitions');
  };

  // The made-up video of the Media pictures: a test pattern with two sound tracks.
  const recording = (): string => path.join(launched.tempDir, 'screen-recording.mp4');

  steps['media-import-panel'] = async () => {
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=10:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=660:sample_rate=48000:duration=4',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map',
      '2:a',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-metadata:s:a:0',
      'title=Desktop sound',
      '-metadata:s:a:1',
      'title=Microphone',
      recording(),
    ]);
    // A file written a moment ago counts as still being recorded, which blocks linking it.
    const past = new Date(calendarNow() - 3_600_000);
    await utimes(recording(), past, past);
    await page.click('[data-tab="media"]');
    await answerImportDialog(launched.app, [recording()]);
    await page.click('[data-media-add="file"]');
    await page.waitForSelector(`${PANEL} [data-action="confirm"]`);
    // The path of this computer's temporary folder is replaced by one that names nothing real.
    await page.evaluate(() => {
      const path = document.querySelector('.ip-head__path');
      if (path !== null) path.textContent = '/home/demo/Videos/screen-recording.mp4';
    });
    await settle([PANEL]);
    await save('media-import-panel', { target: page.locator(PANEL), margin: 16 });
    await page.click(`${PANEL} [data-action="confirm"]:not([disabled])`);
    await page.waitForSelector(PANEL, { state: 'detached' });
    await page.waitForSelector('[data-media]');
  };

  steps['media-tab'] = async () => {
    await calm();
    await settle(['.studio-lib']);
    await save('media-tab', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['media-row-menu'] = async () => {
    const row = page.locator('[data-media]', { hasText: 'screen-recording' }).first();
    await row.hover();
    await row.locator('[data-media-menu]').click();
    await page.waitForSelector('[role="menu"]');
    await save('media-row-menu', {
      target: await boxOf(row, page.locator('[role="menu"]')),
      margin: 10,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  /** The video clip just placed: the selected clip of an element, whatever track it is on. */
  const placed = (): Locator => page.locator('.tl-clip[data-kind="element"][aria-selected="true"]');

  steps['media-on-timeline'] = async () => {
    // Close the groups of tracks, so that the new clip and its sound show together.
    for (let tries = 0; tries < 4; tries++) {
      const pressed = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>(
          '[data-act="collapse"][aria-label^="Collapse"]',
        );
        button?.click();
        return button !== null;
      });
      if (!pressed) break;
      await waitForStableLayout(page, ['[data-studio="timeline"]']);
    }
    // Lower tracks, so that the video's sound tracks fit under it.
    await page.click('button[aria-label="More tools"]');
    await page.click('[role="menu"] [data-item="track-height"]');
    const ruler = await rulerBox(page);
    await page.mouse.click(ruler.x + 2, ruler.y + ruler.height / 2);
    await putRowOnTimeline(page, 'screen-recording');
    await placed().first().waitFor();
    await calm();
    await page.evaluate(() => {
      document.querySelector('[data-studio="timeline-scroll"]')!.scrollTop = 0;
    });
    await settle(['[data-studio="timeline"]']);
    await save('media-on-timeline', {
      target: page.locator('[data-studio="timeline"]'),
      margin: 0,
    });
  };

  steps['timeline-speed'] = async () => {
    await placed().first().click({ button: 'right' });
    await page.click('[role="menu"] [data-item="speed"]');
    await page.waitForSelector('dialog[data-dialog="clip-speed"][open]');
    // Half as fast: the duration follows the speed.
    await page.fill('dialog[data-dialog="clip-speed"] [data-field="Speed"]', '50');
    await page.keyboard.press('Tab');
    await settle(['dialog[data-dialog="clip-speed"]']);
    await save('timeline-speed', {
      target: page.locator('dialog[data-dialog="clip-speed"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
  };

  // The Elements, Leaderboards, Cards, Skin and Projects pages: a new project of the other replay
  // of the same difficulty, so that nothing the steps above put on the time line shows.
  steps['elements-tab'] = async () => {
    await leaveToLibrary(page);
    await openSecondReplay();
    await applyLook('arc');
    await previewHash(page, momentMs());
    await page.click('[data-tab="elements"]');
    await calm();
    await settle(['.studio-lib']);
    const panel = (await page.locator('.studio-lib').boundingBox())!;
    await save('elements-tab', { target: { ...panel, height: 290 }, margin: 0 });
  };

  steps['elements-selected'] = async () => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    await selectClip(page, combo!);
    await calm();
    await settle(['[data-studio="inspector"]']);
    const library = (await page.locator('.studio-lib').boundingBox())!;
    const inspector = (await page.locator('[data-studio="inspector"]').boundingBox())!;
    const transport = (await page.locator('[data-studio="io-controls"]').boundingBox())!;
    const x = library.x + library.width;
    await save('elements-selected', {
      target: { x, y: inspector.y, width: WINDOW.width - x, height: transport.y - 8 - inspector.y },
      margin: 0,
    });
  };

  steps['elements-style-list'] = async () => {
    await setStylesOpen(page, true);
    await saveFromHeading('elements-style-list', 'fold-style', 314);
    await setStylesOpen(page, false);
  };

  steps['elements-theme'] = async () => {
    await setThemeOpen(page, true);
    await saveFromHeading('elements-theme', 'fold-theme', 546);
    await setThemeOpen(page, false);
  };

  const themeItem = async (clips: readonly string[], item: ThemeItemId, value: string | number) => {
    await edit({ op: 'setThemeItem', clips: [...clips], item, value });
  };

  for (const look of ['arc', 'block', 'riso', 'visor']) {
    steps[`elements-board-${look}`] = async () => {
      await applyLook(look);
      await previewHash(page, momentMs());
      const [board] = await savedClipIdsOfType(page, 'leaderboard');
      await saveFrame(`elements-board-${look}`, await elementBox(board!));
    };
  }

  /** The bar at the top of the picture, where the Arc layout's accent colour shows. */
  const TOP_BAR = { x: 430, y: 0, width: 1060, height: 112 };

  steps['elements-accent-before'] = async () => {
    await applyLook('arc');
    await previewHash(page, momentMs());
    await saveFrame('elements-accent-before', TOP_BAR);
  };

  steps['elements-accent-after'] = async () => {
    const clips = (await savedElementClips(page)).map((clip) => clip.id);
    await themeItem(clips, 'accent', '#ff8a3d');
    await previewHash(page, momentMs());
    await saveFrame('elements-accent-after', TOP_BAR);
  };

  /** A box around the combo, wide enough for its outline and shadow. */
  const comboFrame = async (name: string) => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    const box = await elementBox(combo!);
    const x = Math.round(box.x + box.width / 2 - 125);
    const y = Math.round(box.y + box.height / 2 - 42);
    await saveFrame(name, { x, y, width: 250, height: 84 });
  };

  steps['elements-text-plain'] = async () => {
    await applyLook('hairline');
    await previewHash(page, momentMs());
    await comboFrame('elements-text-plain');
  };

  steps['elements-text-outline'] = async () => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    await themeItem([combo!], 'textOutline', 0.08);
    await themeItem([combo!], 'textOutlineColour', '#4e5ce0');
    await setOutlineOpen(page, false);
    await comboFrame('elements-text-outline');
  };

  steps['elements-text-shadow'] = async () => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    await themeItem([combo!], 'textOutline', 0);
    await themeItem([combo!], 'textShadow', 1);
    await themeItem([combo!], 'shadowColour', '#4e5ce0');
    await themeItem([combo!], 'shadowDistance', 0.08);
    await themeItem([combo!], 'shadowBlur', 0);
    await setShadowOpen(page, false);
    await comboFrame('elements-text-shadow');
  };

  steps['leaderboards-data'] = async () => {
    await applyLook('arc');
    await previewHash(page, momentMs());
    const [board] = await savedClipIdsOfType(page, 'leaderboard');
    await selectClip(page, board!);
    await calm();
    await saveSection('leaderboards-data', 'Data');
  };

  steps['leaderboards-rows'] = async () => {
    const rows =
      '[data-studio="inspector"] [data-studio="rows-list"] [data-row]:not([data-row="live"])';
    await page.locator(`${rows} .studio-rows__name`).nth(1).click();
    await calm();
    await saveSection('leaderboards-rows', 'Rows');
  };

  for (const [name, card, at] of [
    ['cards-player', 'Player card', 0.5],
    ['cards-beatmap', 'Beatmap card', 0.5],
    // Late, when the score has counted up.
    ['cards-results', 'Results', 0.85],
  ] as const) {
    steps[name] = async () => {
      const { from, to } = await cardRange(card);
      await previewHash(page, from + (to - from) * at);
      await saveFrame(name, { x: 0, y: 0, width: 1920, height: 1080 }, 1280);
    };
  }

  steps['skin-section'] = async () => {
    await previewHash(page, momentMs());
    await page.locator('.tl-clip[data-kind="playfield"]').first().click();
    await waitForInspector(page);
    await calm();
    await saveSection('skin-section', 'Skin & gameplay');
  };

  steps['projects-versions'] = async () => {
    await openShape('vertical');
    await page.click('[data-tab="layouts"]');
    await applyVertical('arc');
    await openShape('horizontal');
    await calm();
    await page.click('[data-studio="project-name"]');
    await page.waitForSelector('[role="menu"]');
    await page.mouse.move(WINDOW.width - 2, WINDOW.height - 2);
    const shown = await boxOf(
      page.locator('[data-studio="project-name"]'),
      page.locator('[data-studio="shape"]'),
      page.locator('[role="menu"]'),
    );
    await save('projects-versions', { target: shown, margin: 10 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  steps['library-projects'] = async () => {
    await leaveToLibrary(page);
    const others = maps.sets.filter((set) => set !== maps.play.set && set.replays.length > 0);
    for (const [at, set] of others.slice(0, 4).entries()) {
      await page.click('[data-tab="replays"]');
      await replayRow(set.title).click();
      await page.click('#replay-panel [data-action="open-replay-in-studio"]');
      await studioIsReady();
      await applyLook(['hairline', 'block', 'visor', 'riso'][at]!);
      if (at === 2) await openShape('vertical');
      await calm();
      await leaveToLibrary(page);
    }
    await page.click('[data-tab="projects"]');
    await page.waitForSelector('#project-list [data-play]');
    await settle(['#project-list']);
    await save('library-projects');
  };

  // The steps run in the order they are written above: each leaves the app where the next begins.
  for (const name of Object.keys(steps)) {
    it(`takes ${name}`, async () => {
      try {
        await steps[name]!();
      } catch (error) {
        // What the page looked like when the step failed, to see why.
        await page
          .screenshot()
          .then((png) => writeResult(`site-shots-${name}-failed.png`, png))
          .catch(() => undefined);
        throw error;
      }
      expect(shown.has(name)).toBe(true);
    });
  }

  it('makes the home page video, its still picture and the sharing preview', async () => {
    await openSecondReplay();
    const from = momentMs() - (HERO_LAYOUTS.length * HERO_SECONDS_PER_LAYOUT * 1000) / 4;
    const segments: string[] = [];
    for (const [at, layout] of HERO_LAYOUTS.entries()) {
      await applyLook(layout.id.slice('builtin:'.length));
      const start = from + at * HERO_SECONDS_PER_LAYOUT * 1000;
      segments.push(await exportPart(start, start + HERO_SECONDS_PER_LAYOUT * 1000));
    }
    makeHero(segments);
    await applyLook('arc');
    await previewHash(page, from + 8000);
    await savePreview();
  }, 900_000);
});
