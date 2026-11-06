// Screenshots of the scenes (player card, beatmap card, results, the two failure cards) and of
// the failure effects, drawn with made-up data (`test-support/scene-data.ts`) on a page of their
// own (`packages/web/test/scene-harness/`), built with Vite and opened in Electron. Every template is drawn with
// and without the osu! API and for a passed and a failed play; the pictures are kept in
// `test-results/e2e/scenes/` to be looked at. The checks
// here are what can be told without looking: a scene is the same picture every time it is
// drawn at the same instant, and leaving out the online data changes the picture.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import type { ElectronApplication, Page } from 'playwright';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FailureShot, SceneShot } from '../packages/web/test/scene-harness/main.ts';
import { assertSafeDisplay, displaySwitches, x11Environment } from '../test-support/e2e-display.ts';
import { screenshotDir } from './launch.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessDir = path.join(root, 'packages', 'web', 'test', 'scene-harness');
const outDir = path.join(screenshotDir, 'scenes');

/** The main process of the harness: one window showing the built page. */
/**
 * Chromium flags: WebGL through SwiftShader, so that the scenes draw with the WebGL renderer (and
 * its filters) on machines without a GPU, as in CI under `xvfb-run`.
 */
const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

const MAIN_SCRIPT = `
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 640, height: 400 });
  window.loadFile(process.env.ORD_SCENE_HARNESS);
});
app.on('window-all-closed', () => app.quit());
`;

let tempDir: string;
let app: ElectronApplication;
let page: Page;
const pageErrors: string[] = [];

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-scenes-'));
  const pageDir = path.join(tempDir, 'page');
  await build({
    configFile: false,
    root: harnessDir,
    base: './',
    logLevel: 'warn',
    build: { outDir: pageDir, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  });
  const mainScript = path.join(tempDir, 'main.cjs');
  await writeFile(mainScript, MAIN_SCRIPT);
  const desktopDir = path.join(root, 'packages', 'desktop');
  const executablePath = createRequire(path.join(desktopDir, 'package.json'))('electron') as string;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value;
  env.ORD_SCENE_HARNESS = path.join(pageDir, 'index.html');
  assertSafeDisplay();
  app = await electron.launch({
    executablePath,
    args: [...displaySwitches(), ...GPU_ARGS, mainScript],
    env: x11Environment(env),
    cwd: root,
  });
  page = await app.firstWindow();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });
  await page.waitForFunction(() => window.__sceneHarness !== undefined);
  await mkdir(outDir, { recursive: true });
});

afterAll(async () => {
  await app?.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

async function save(name: string, dataUrl: string): Promise<void> {
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  await writeFile(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}

function scene(shot: SceneShot): Promise<string> {
  return page.evaluate((s) => window.__sceneHarness!.scene(s), shot);
}

function compare(
  a: string,
  b: string,
): Promise<{ pixels: number; most: number; where: [number, number][] }> {
  return page.evaluate(([x, y]) => window.__sceneHarness!.compare(x!, y!), [a, b]);
}

function failure(shot: FailureShot): Promise<string> {
  return page.evaluate((s) => window.__sceneHarness!.failure(s), shot);
}

const FULL_HD = { width: 1920, height: 1080 };

/** A shot of a template once everything has appeared (the ideal length, before the fade-out). */
function settled(
  kind: SceneShot['kind'],
  options: Partial<SceneShot> & Pick<SceneShot, 'online' | 'failed'>,
): SceneShot {
  return {
    kind,
    align: 'center',
    sceneTime: 7000,
    duration: 9000,
    background: true,
    ...FULL_HD,
    ...options,
  };
}

const TEMPLATES: {
  name: string;
  kind: SceneShot['kind'];
  failureStyle?: SceneShot['failureStyle'];
}[] = [
  { name: 'player-card', kind: 'playerCard' },
  { name: 'beatmap-card', kind: 'beatmapCard' },
  { name: 'results', kind: 'results' },
  { name: 'fail-card-classic', kind: 'failCard', failureStyle: 'classic' },
  { name: 'fail-card-freeze', kind: 'failCard', failureStyle: 'freeze' },
];

describe('scenes', () => {
  it('draws every template with and without the API, passed and failed', async () => {
    for (const template of TEMPLATES) {
      const pictures = new Map<string, string>();
      for (const online of [true, false]) {
        for (const failed of [false, true]) {
          // The failure cards are only shown for failed plays.
          if (template.kind === 'failCard' && !failed) continue;
          const name = `${template.name}-${online ? 'api' : 'no-api'}-${failed ? 'failed' : 'passed'}`;
          const picture = await scene(
            settled(template.kind, {
              online,
              failed,
              ...(template.failureStyle ? { failureStyle: template.failureStyle } : {}),
            }),
          );
          await save(name, picture);
          pictures.set(name, picture);
        }
      }
      const failedOrPassed = template.kind === 'failCard' ? 'failed' : 'passed';
      // Without the API something is left out (the beatmap card and the failure cards show
      // nothing online in this design, the others do).
      const api = pictures.get(`${template.name}-api-${failedOrPassed}`);
      const noApi = pictures.get(`${template.name}-no-api-${failedOrPassed}`);
      if (['playerCard', 'beatmapCard', 'results'].includes(template.kind))
        expect(api, template.name).not.toBe(noApi);
    }
    expect(pageErrors).toEqual([]);
  });

  it('draws the flat scene styles in the showcase theme, with and without the API', async () => {
    const styles = [
      'builtin:playerCard.compact',
      'builtin:beatmapCard.compact',
      'builtin:results.showcase',
      'builtin:failCard.compact',
    ];
    for (const styleId of styles) {
      const kind = styleId.slice(
        styleId.indexOf(':') + 1,
        styleId.indexOf('.'),
      ) as SceneShot['kind'];
      const name = styleId.slice(styleId.indexOf(':') + 1).replace('.', '-');
      const pictures = new Map<string, string>();
      for (const online of [true, false]) {
        for (const failed of [false, true]) {
          if (kind === 'failCard' && !failed) continue;
          if (kind !== 'results' && kind !== 'failCard' && failed) continue;
          const shot = settled(kind, { online, failed, styleId, preset: 'builtin:showcase' });
          const picture = await scene(shot);
          const label = `${name}-${online ? 'api' : 'no-api'}-${failed ? 'failed' : 'passed'}`;
          await save(label, picture);
          pictures.set(label, picture);
        }
      }
      if (kind !== 'failCard')
        expect(pictures.get(`${name}-api-passed`), name).not.toBe(
          pictures.get(`${name}-no-api-passed`),
        );
    }
    // The results with every switch off: only the grade and the figures.
    const minimal = settled('results', {
      online: true,
      failed: false,
      styleId: 'builtin:results.showcase',
      options: { strain: false, ranking: false, corners: false, ppSource: false },
      preset: 'builtin:showcase',
    });
    const full = settled('results', {
      online: true,
      failed: false,
      styleId: 'builtin:results.showcase',
      preset: 'builtin:showcase',
    });
    const [left, all] = [await scene(minimal), await scene(full)];
    await save('results-showcase-switches-off', left);
    expect((await compare(left, all)).pixels).toBeGreaterThan(10_000);
    // A switch of a card leaves its part out, and the card closes up.
    const without = await scene(
      settled('playerCard', {
        online: true,
        failed: false,
        styleId: 'builtin:playerCard.compact',
        options: { stats: false, playCount: true },
        preset: 'builtin:showcase',
      }),
    );
    await save('playerCard-compact-graph-no-stats', without);
    expect(pageErrors).toEqual([]);
  });

  it('draws the intro cards on the left with the left layout', async () => {
    for (const kind of ['playerCard', 'beatmapCard'] as const) {
      for (const online of [true, false]) {
        const name = `${kind === 'playerCard' ? 'player-card' : 'beatmap-card'}-left-${online ? 'api' : 'no-api'}`;
        await save(
          name,
          await scene(settled(kind, { online, failed: false, align: 'left', accent: '#ff7ab8' })),
        );
      }
    }
    expect(pageErrors).toEqual([]);
  });

  it('is the same picture every time at the same instant', async () => {
    const shot = settled('results', {
      online: true,
      failed: false,
      sceneTime: 2600,
      duration: 9000,
    });
    const first = await scene(shot);
    const second = await scene(shot);

    // The scene is a function of its time: two drawings of it are the same picture, pixel for
    // pixel (the text canvases are drawn in software, as the video draws them; on a canvas the
    // GPU accelerates, a large letter's edges differ by a level in a few pixels, and how many
    // depends on what was drawn before).
    const same = await compare(first, second);
    expect(same.pixels, JSON.stringify(same.where)).toBe(0);
    expect(same.most).toBe(0);
    const later = await compare(first, await scene({ ...shot, sceneTime: 3000 }));
    expect(later.pixels).toBeGreaterThan(1000);
  });

  it('shows the scene appearing and a short scene compressed', async () => {
    for (const sceneTime of [250, 600, 1200, 2400]) {
      await save(
        `results-at-${sceneTime}`,
        await scene(settled('results', { online: true, failed: false, sceneTime })),
      );
    }
    // A 2 s results scene shows everything by its end, like a long one.
    await save(
      'results-short-2000',
      await scene(
        settled('results', { online: true, failed: false, sceneTime: 1580, duration: 2000 }),
      ),
    );
    await save(
      'player-card-720p',
      await scene(settled('playerCard', { online: true, failed: false, width: 1280, height: 720 })),
    );
    await save(
      'player-card-no-background',
      await scene(settled('playerCard', { online: false, failed: false, background: false })),
    );
    expect(pageErrors).toEqual([]);
  });

  it('draws the failure effects over the gameplay', async () => {
    for (const style of ['classic', 'freeze'] as const) {
      const pictures: string[] = [];
      for (const progress of [0, 0.15, 0.5, 1]) {
        const picture = await failure({
          style,
          progress,
          effectMs: 1500,
          showCard: true,
          ...FULL_HD,
        });
        await save(`effect-${style}-${Math.round(progress * 100)}`, picture);
        pictures.push(picture);
      }
      // Each step changes the picture; the freeze effect is still once the stamp has landed.
      const moving = style === 'freeze' ? pictures.slice(0, 3) : pictures;
      expect(new Set(moving).size, style).toBe(moving.length);
      if (style === 'freeze') expect(pictures[3]).toBe(pictures[2]);
    }
    // Without a failure card to follow, the freeze stamp lands in the middle instead.
    const alone = await failure({
      style: 'freeze',
      progress: 1,
      effectMs: 1500,
      showCard: false,
      ...FULL_HD,
    });
    await save('effect-freeze-100-no-card', alone);
    // A card without a stamp (the compact one) follows: the stamp lands in the middle too.
    const compact = await failure({
      style: 'freeze',
      progress: 1,
      effectMs: 1500,
      showCard: true,
      cardStyle: 'builtin:failCard.compact',
      ...FULL_HD,
    });
    expect((await compare(alone, compact)).pixels).toBe(0);
    const withCard = await failure({
      style: 'freeze',
      progress: 1,
      effectMs: 1500,
      showCard: true,
      ...FULL_HD,
    });
    expect((await compare(alone, withCard)).pixels).toBeGreaterThan(1000);
    expect(pageErrors).toEqual([]);
  });
});
