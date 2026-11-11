// Screenshots of the scenes (player card, beatmap card, results, failed and passed) and of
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
import {
  assertSafeDisplay,
  displaySwitches,
  GPU_REQUEST,
  x11Environment,
} from '../test-support/e2e-display.ts';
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
    // The pixel comparisons here are tuned on SwiftShader, so ORD_E2E_GPU does not apply.
    args: [...displaySwitches({ ...process.env, [GPU_REQUEST]: '0' }), ...GPU_ARGS, mainScript],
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

const TEMPLATES: { name: string; kind: SceneShot['kind'] }[] = [
  { name: 'player-card', kind: 'playerCard' },
  { name: 'beatmap-card', kind: 'beatmapCard' },
  { name: 'results', kind: 'results' },
];

/** Where the strain graph of a failed play's results is drawn, and where the play failed on it (70 %). */
interface Curve {
  /** Just inside the left and right ends of the curve's bottom line, and the middle of the marker's. */
  left: [number, number];
  right: [number, number];
  marker: [number, number];
  /** Whether a passed play has the graph there, too (drawn as any other). */
  passedToo: boolean;
}
/** The results: the curve on its tile (x 126–734, bottom y 766). */
const CLASSIC_CURVE: Curve = {
  left: [400, 764],
  right: [700, 764],
  marker: [552, 740],
  passedToo: false,
};
/** The showcase results: the graph of the left column (x 76–416, bottom y 380). */
const SHOWCASE_CURVE: Curve = {
  left: [200, 378],
  right: [390, 378],
  marker: [314, 300],
  passedToo: true,
};

/**
 * The strain graph of a failed play is drawn in the failure colour before the point where the play
 * failed, dimmed after it, with a white line on the point; a passed play's is in the accent colour
 * and has no line.
 */
async function expectFailPoint(
  label: string,
  failed: string,
  passed: string,
  curve: Curve,
): Promise<void> {
  const sample = (picture: string): Promise<number[][]> => {
    const points: [number, number][] = [curve.left, curve.right, curve.marker];
    return page.evaluate(([shot, at]) => window.__sceneHarness!.sample(shot, at), [
      picture,
      points,
    ] as [string, [number, number][]]);
  };
  const [left, right, marker] = (await sample(failed)) as [number[], number[], number[]];
  const detail = JSON.stringify({ left, right, marker });
  // Red: well above its green and blue. Dim: nearly grey. White: every channel high.
  expect(left[0]! - Math.max(left[1]!, left[2]!), `${label} played part ${detail}`).toBeGreaterThan(
    30,
  );
  expect(Math.max(...right) - Math.min(...right), `${label} rest ${detail}`).toBeLessThan(30);
  expect(Math.min(...marker), `${label} marker ${detail}`).toBeGreaterThan(200);
  if (!curve.passedToo) return;
  const [ahead, , line] = (await sample(passed)) as [number[], number[], number[]];
  expect(ahead[2]! - ahead[0]!, `${label} passed ${JSON.stringify(ahead)}`).toBeGreaterThan(20);
  expect(Math.min(...line), `${label} passed line`).toBeLessThan(200);
}

describe('scenes', () => {
  it('draws every template with and without the API, passed and failed', async () => {
    for (const template of TEMPLATES) {
      const pictures = new Map<string, string>();
      for (const online of [true, false]) {
        for (const failed of [false, true]) {
          const name = `${template.name}-${online ? 'api' : 'no-api'}-${failed ? 'failed' : 'passed'}`;
          const picture = await scene(settled(template.kind, { online, failed }));
          await save(name, picture);
          pictures.set(name, picture);
        }
      }
      // Without the API something is left out.
      const api = pictures.get(`${template.name}-api-passed`);
      const noApi = pictures.get(`${template.name}-no-api-passed`);
      expect(api, template.name).not.toBe(noApi);
    }
    expect(pageErrors).toEqual([]);
  });

  it('draws a failed play’s results with the strain and where it failed, or a bar without the strain', async () => {
    for (const styleId of [undefined, 'builtin:results.showcase']) {
      const label = styleId === undefined ? 'results' : 'results-showcase';
      const options = {
        online: true,
        failed: true,
        ...(styleId === undefined ? {} : { styleId, preset: 'builtin:showcase' }),
      };
      const withStrains = await scene(settled('results', options));
      const without = await scene(settled('results', { ...options, noStrains: true }));
      const passed = await scene(settled('results', { ...options, failed: false }));
      await save(`${label}-failed-strain`, withStrains);
      await save(`${label}-failed-bar`, without);
      // The curve and the bar are different pictures, and neither is the passed play's pp.
      expect((await compare(withStrains, without)).pixels, label).toBeGreaterThan(1000);
      expect((await compare(withStrains, passed)).pixels, label).toBeGreaterThan(1000);
      expect((await compare(without, passed)).pixels, label).toBeGreaterThan(1000);
      await expectFailPoint(
        label,
        withStrains,
        passed,
        styleId === undefined ? CLASSIC_CURVE : SHOWCASE_CURVE,
      );
    }
    expect(pageErrors).toEqual([]);
  });

  it('draws the flat scene styles in the showcase theme, with and without the API', async () => {
    const styles = [
      'builtin:playerCard.compact',
      'builtin:beatmapCard.compact',
      'builtin:results.showcase',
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
          if (kind !== 'results' && failed) continue;
          const shot = settled(kind, { online, failed, styleId, preset: 'builtin:showcase' });
          const picture = await scene(shot);
          const label = `${name}-${online ? 'api' : 'no-api'}-${failed ? 'failed' : 'passed'}`;
          await save(label, picture);
          pictures.set(label, picture);
        }
      }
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
        const picture = await failure({ style, progress, effectMs: 1500, ...FULL_HD });
        await save(`effect-${style}-${Math.round(progress * 100)}`, picture);
        pictures.push(picture);
      }
      // Each step changes the picture; the freeze effect is still once the stamp has landed.
      const moving = style === 'freeze' ? pictures.slice(0, 3) : pictures;
      expect(new Set(moving).size, style).toBe(moving.length);
      if (style === 'freeze') expect(pictures[3]).toBe(pictures[2]);
    }
    expect(pageErrors).toEqual([]);
  });
});
