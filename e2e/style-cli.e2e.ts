// End-to-end check of the commands on a folder of styles (`--style-check`, `--style-preview` and
// `--style-new`) while the application is open on the same folders. They must run as commands of
// their own: the library, the settings and the running application stay as they were, a sound
// folder ends with 0, a bad one lists every problem and ends with 1, the texts of the problems
// are the ones the application's own install gives, and the pictures `--style-preview` writes are
// the pixels the renderer of the studio draws from the same data.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '@ord/core';
import { readLayoutFile } from '@ord/core/style-folders';
import { lookPreviewStyles, previewCases } from '@ord/core/style-commands';
import type { FolderStyle } from '@ord/core/style-folders';
import { checkStyleTarget } from '@ord/server';
import { previewPlan } from '../packages/desktop/src/cli/style-preview-job.ts';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { stylePackZip } from '../test-support/style-packs.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { answerImportDialog, appEnvironment, appLaunch, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

/**
 * WebGL through SwiftShader, as the page of the look checks is opened, so that the picture of a
 * command and the picture of that page are drawn by the same rasteriser.
 */
const SOFTWARE_GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/** How long a command may run, ms (a preview starts a window and draws). */
const COMMAND_MS = 240_000;

let launched: LaunchedApp;
let work: string;

/**
 * Runs the application's own executable with `args`, on the folders of the running one. The start
 * lines are in the log file only: a run's console output holds nothing of them.
 */
async function run(
  args: string[],
  change: (env: Record<string, string>) => void = () => {},
): Promise<{ code: number | null; out: string; err: string }> {
  const result = await spawnRun(args, change);
  expect(result.out).not.toContain('Startup +');
  expect(result.err).not.toContain('Startup +');
  return result;
}

function spawnRun(
  args: string[],
  change: (env: Record<string, string>) => void = () => {},
): Promise<{ code: number | null; out: string; err: string }> {
  const env = appEnvironment(launched.tempDir, {});
  change(env);
  return new Promise((resolve, reject) => {
    const child = spawn(
      appLaunch.executablePath,
      [...displaySwitches(), ...AUDIO_SWITCHES, ...SOFTWARE_GL, appLaunch.appDir, ...args],
      {
        cwd: appLaunch.cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (err += text));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${args.join(' ')} was still running after ${COMMAND_MS} ms`));
    }, COMMAND_MS);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

/** The lines of `text` that are the command's own (Chromium logs its GPU messages to the same stream). */
function ownLines(text: string): string[] {
  return text.split('\n').filter((line) => line !== '' && !/^\[\d+:\d+\/[\d.]+:/.test(line));
}

/** What the library, the cache and the settings files hold: every file with its bytes' hash. */
async function snapshot(): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  const visit = async (folder: string, deep: boolean): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (deep) await visit(file, true);
      } else if (entry.isFile()) {
        const info = await stat(file);
        const hash = createHash('sha256')
          .update(await readFile(file))
          .digest('hex');
        found[path.relative(launched.tempDir, file)] = `${hash} ${info.size}`;
      }
    }
  };
  await visit(path.join(launched.tempDir, 'library'), true);
  await visit(path.join(launched.tempDir, 'cache'), true);
  // The settings are the files at the top of the user data folder (Chromium's own live below).
  await visit(path.join(launched.tempDir, 'user-data'), false);
  return found;
}

/** The files of the application that changes by itself while it runs (its own logs and caches). */
const OWN_CHANGES = /(^|[\\/])(logs?|Preferences|Local State|Cookies|Network)([\\/.]|$)/;

function settled(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([name]) => !OWN_CHANGES.test(name)));
}

beforeAll(async () => {
  launched = await launchApp();
  await launched.page.waitForSelector('#beatmap-sets', { timeout: 60_000 });
  work = path.join(launched.tempDir, 'work');
  await mkdir(work, { recursive: true });
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('the style commands beside the open application', () => {
  it('check a folder, make one and draw one without touching the application', async () => {
    const before = settled(await snapshot());
    const windows = (): Promise<number> =>
      launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    expect(await windows()).toBe(1);

    const look = path.join(work, 'look');
    const made = await run(['--style-new', look, '--from', 'arc']);
    expect(ownLines(made.err)).toEqual([]);
    expect(made.code).toBe(0);

    const sound = await run(['--style-check', look]);
    expect(sound.code).toBe(0);
    expect(sound.out).toContain('is sound');

    const pictures = path.join(work, 'pictures');
    const drawn = await run(['--style-preview', look, '--out', pictures, '--only', 'combo']);
    expect(ownLines(drawn.err)).toEqual([]);
    expect(drawn.code).toBe(0);
    const names = await readdir(path.join(pictures, 'styles-combo'));
    expect(names).toEqual(expect.arrayContaining(['start.png', 'ordinary.png', 'long-names.png']));

    // Still the one window, still answering, and nothing it keeps was changed.
    expect(await windows()).toBe(1);
    expect(await launched.page.evaluate(() => document.title)).not.toBe('');
    expect(settled(await snapshot())).toEqual(before);
  }, 600_000);

  it('lists every problem of a bad folder in the words of the application', async () => {
    const look = path.join(work, 'look');
    const bad = path.join(work, 'bad');
    const manifest = JSON.parse(
      await readFile(path.join(look, 'styles', 'combo', 'style.json'), 'utf8'),
    );
    // Three faults in one style, a file that has no place, and a layout that names a style it lacks.
    manifest.name = '';
    manifest.box = { ...manifest.box, width: -5 };
    manifest.type = 'nonsense';
    await mkdir(path.join(bad, 'styles', 'combo'), { recursive: true });
    await writeFile(
      path.join(bad, 'styles', 'combo', 'style.json'),
      JSON.stringify(manifest, null, 2),
    );
    await writeFile(path.join(bad, 'styles', 'combo', 'notes.txt'), 'x');
    const layout = JSON.parse(await readFile(path.join(look, 'layout.json'), 'utf8'));
    layout.elements.score = { style: 'folder' };
    await writeFile(path.join(bad, 'layout.json'), JSON.stringify(layout, null, 2));

    const checked = await run(['--style-check', bad, '--json']);
    expect(checked.code).toBe(1);
    const report = JSON.parse(checked.out.trim()) as {
      ok: boolean;
      problems: { file: string; path: string | null; message: string; text: string }[];
    };
    expect(report.ok).toBe(false);
    const files = new Set(report.problems.map((problem) => problem.file));
    expect(files).toContain('styles/combo/style.json');
    expect(files).toContain('styles/combo/notes.txt');
    expect(files).toContain('layout.json');

    // What the application says of the same style.json in a `.ordstyle` file.
    const archive = path.join(launched.tempDir, 'bad.ordstyle');
    await writeFile(archive, stylePackZip(manifest));
    await answerImportDialog(launched.app, [archive]);
    const token = await invoke(launched.page, 'stylePacks.pickFile', {});
    const preview = await invoke(launched.page, 'stylePacks.previewInstall', { token: token! });
    expect(preview.ok).toBe(false);
    if (preview.ok) return;
    const ours = report.problems
      .filter((problem) => problem.file === 'styles/combo/style.json')
      .map((problem) => problem.text.replace(/^styles\/combo\/style\.json: /, ''));
    expect(preview.omitted).toBe(0);
    expect(ours.sort()).toEqual([...preview.errors].sort());
  }, 300_000);

  it('prints its usage and ends with 0 on --help', async () => {
    const help = await run(['--help']);
    expect(help.code).toBe(0);
    expect(help.out).toContain('Usage: osu-replay-director');
  }, 120_000);

  it('refuses a missing folder and wrong arguments with 2', async () => {
    expect((await run(['--style-check', path.join(work, 'nothing-here')])).code).toBe(2);
    expect((await run(['--style-check'])).code).toBe(2);
    expect((await run(['--style-preview', path.join(work, 'look'), '--bogus'])).code).toBe(2);
  }, 120_000);

  it('makes no log folder for --help or a wrong argument', async () => {
    const home = path.join(work, 'fresh-home');
    await mkdir(home, { recursive: true });
    // Every place Electron and the application find the user's folders in, on any platform.
    const inFreshHome = (env: Record<string, string>): void => {
      for (const name of [
        'HOME',
        'USERPROFILE',
        'APPDATA',
        'LOCALAPPDATA',
        'XDG_CONFIG_HOME',
        'XDG_CACHE_HOME',
        'XDG_DATA_HOME',
      ]) {
        env[name] = home;
      }
      env.ORD_USER_DATA_DIR = path.join(home, 'user-data');
    };
    expect((await run(['--help'], inFreshHome)).code).toBe(0);
    expect((await run(['--export', '--bogus'], inFreshHome)).code).toBe(2);
    const made = await readdir(home, { recursive: true });
    expect(made.filter((name) => /(^|[\\/])logs$|\.log$/.test(name))).toEqual([]);
  }, 120_000);
});

describe('the picture --style-preview writes', () => {
  let harness: HarnessPage;
  beforeAll(async () => {
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
  }, 300_000);
  afterAll(async () => {
    await harness?.close();
  });

  /** The bytes of a PNG data URL. */
  const bytes = (url: string): Buffer => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

  /**
   * Draws each of `wanted` (a style key and a state) of the folder `look` in the harness of the
   * look checks, with the built-in pack the folder's file was made from, and compares it with the
   * picture `--style-preview` wrote under `pictures`. Returns the folder's check, for the whole
   * picture.
   */
  async function sameAsStudio(
    look: string,
    pictures: string,
    wanted: readonly (readonly [key: string, states: readonly string[] | null])[] | 'every style',
    states: readonly string[] | null = null,
  ): Promise<{
    check: Awaited<ReturnType<typeof checkStyleTarget>>;
    /** The styles of which at least one picture was compared. */
    compared: ReadonlySet<string>;
  }> {
    const check = await checkStyleTarget(look, true);
    const compared = new Set<string>();
    const folder = check.folder!;
    const styles = new Map<string, FolderStyle>(
      [...folder.packs].map(([name, { pack }]) => [
        name,
        { manifest: pack.manifest, needs: pack.needs, sha256: '0'.repeat(64) },
      ]),
    );
    const parsed = readLayoutFile(
      JSON.parse(await readFile(path.join(look, 'layout.json'), 'utf8')),
    );
    const inputs = lookPreviewStyles(parsed.layout!, styles);
    const list =
      wanted === 'every style' ? inputs.map((style) => [style.key, states] as const) : wanted;
    for (const [key, only] of list) {
      const input = inputs.find((style) => style.key === key)!;
      // The folder's file is the built-in pack under another id (and a `$schema` line).
      const { $schema: _schema, ...held } = input.manifest as typeof input.manifest & {
        $schema?: string;
      };
      const builtin = BUILTIN_PACKS.find((pack) =>
        isDeepStrictEqual(
          JSON.parse(JSON.stringify({ ...pack.manifest, id: input.manifest.id })),
          held,
        ),
      );
      expect(builtin, `the folder holds the built-in style of ${key}`).toBeDefined();
      const cases = previewCases(input.manifest, input.theme, input.options);
      for (const entry of cases.filter((one) => only === null || only.includes(one.state))) {
        const request = { ...entry.request, pack: builtin!.manifest.id };
        const moments = await harness.page.evaluate(
          ([asked, options]) => window.__lookChecks!.run(asked, options),
          [request, { pictures: true }] as const,
        );
        const picture = await readFile(
          path.join(pictures, key.replace('/', '-'), `${entry.state}.png`),
        );
        // A card is written once for each of its moments; the one named like the state is the picture.
        const studio = moments.find(
          (moment) => moment.name === 'still' || moment.name === entry.state,
        )!;
        expect(picture.equals(bytes(studio.png!)), `${key} ${entry.state}`).toBe(true);
        compared.add(key);
      }
    }
    return { check, compared };
  }

  /** The whole picture of `look`, placed as the studio places the elements. */
  async function wholeLikeTheStudio(
    check: Awaited<ReturnType<typeof checkStyleTarget>>,
    pictures: string,
  ): Promise<void> {
    const plan = previewPlan(check.folder!, null);
    const whole = await harness.page.evaluate(
      ({ drawn: styles, placed }) => window.__lookChecks!.whole(styles, placed),
      {
        drawn: plan.job.styles.map((style) => ({ ...style, sha256: null })),
        placed: plan.job.whole,
      } as never,
    );
    expect((await readFile(path.join(pictures, 'whole.png'))).equals(bytes(whole))).toBe(true);
  }

  it('is the picture the studio renderer draws from the same data, bit for bit', async () => {
    const look = path.join(work, 'look');
    const all = path.join(work, 'all');
    const drawn = await run(['--style-preview', look, '--out', all]);
    expect(drawn.code).toBe(0);
    // One element, one card and the thumbnail: the same data drawn by the harness of the look
    // checks with the built-in pack the folder's file was made from.
    const { check } = await sameAsStudio(look, all, [
      ['styles/combo', ['ordinary']],
      ['styles/leaderboard', ['ordinary']],
      ['cards/playerCard', ['ordinary']],
      ['cards/results', ['long-names']],
      ['thumbnail', ['ordinary']],
    ]);
    await wholeLikeTheStudio(check, all);
  }, 600_000);

  it.each(['riso', 'visor', 'facet'])(
    'is the built-in picture for every style of a folder made from the %s look',
    async (name) => {
      const folder = path.join(work, name);
      const made = await run(['--style-new', folder, '--from', name]);
      expect(ownLines(made.err)).toEqual([]);
      expect(made.code).toBe(0);
      const sound = await run(['--style-check', folder]);
      expect(sound.code).toBe(0);
      expect(sound.out).toContain('is sound');

      const pictures = path.join(work, `${name}-pictures`);
      const drawn = await run(['--style-preview', folder, '--out', pictures]);
      expect(drawn.code).toBe(0);
      // Every style the folder draws (its elements, the three cards and the thumbnail), in the
      // state with ordinary data and in the one with long names, where the style has them.
      const { check, compared } = await sameAsStudio(folder, pictures, 'every style', [
        'ordinary',
        'long-names',
      ]);
      // The 12 elements of the layout preset, 3 cards and the thumbnail.
      expect((await readdir(path.join(folder, 'styles'))).length).toBeGreaterThanOrEqual(12);
      expect(compared.size).toBeGreaterThanOrEqual(12 + 3 + 1);
      await wholeLikeTheStudio(check, pictures);
    },
    900_000,
  );
});

describe('packing and the display', () => {
  it('packs a style and a look into the files the application installs', async () => {
    const one = path.join(work, 'one');
    expect((await run(['--style-new', one, '--from', 'builtin:combo.arc'])).code).toBe(0);
    const file = path.join(work, 'one.ordstyle');
    const packed = await run(['--style-pack', one]);
    expect(packed.code).toBe(0);
    // The application itself takes the file.
    await answerImportDialog(launched.app, [file]);
    const token = await invoke(launched.page, 'stylePacks.pickFile', {});
    const preview = await invoke(launched.page, 'stylePacks.previewInstall', { token: token! });
    expect(preview.ok).toBe(true);
    // The file it made is replaced; a file it did not make is not.
    expect((await run(['--style-pack', one])).code).toBe(0);
    const foreign = path.join(work, 'foreign.ordstyle');
    await writeFile(foreign, 'not mine');
    const refused = await run(['--style-pack', one, '--out', foreign]);
    expect(refused.code).toBe(2);
    expect(await readFile(foreign, 'utf8')).toBe('not mine');

    const look = path.join(work, 'look');
    expect((await run(['--style-pack', look])).code).toBe(0);
    expect((await run(['--style-check', path.join(work, 'look.ordlayout')])).code).toBe(0);
    expect(
      (
        await run([
          '--style-preview',
          path.join(work, 'look.ordlayout'),
          '--only',
          'combo',
          '--out',
          path.join(work, 'from-layout'),
        ])
      ).code,
    ).toBe(0);
  }, 600_000);

  it('writes nothing for a folder with problems', async () => {
    const bad = path.join(work, 'bad');
    const packed = await run(['--style-pack', bad]);
    expect(packed.code).toBe(1);
    await expect(stat(path.join(work, 'bad.ordlayout'))).rejects.toThrow();
  }, 120_000);

  it.skipIf(process.platform !== 'linux')(
    'needs no display to check with the headless switch, and says what to do without it',
    async () => {
      const noDisplay = (env: Record<string, string>): void => {
        delete env.DISPLAY;
        delete env.WAYLAND_DISPLAY;
      };
      const look = path.join(work, 'look');
      const checked = await run(['--ozone-platform=headless', '--style-check', look], noDisplay);
      expect(checked.code).toBe(0);
      expect(checked.out).toContain('is sound');
      // Without the switch Chromium would end the process with 1: the command says so with 2.
      const plain = await run(['--style-check', look], noDisplay);
      expect(plain.code).toBe(2);
      expect(plain.err).toContain('--ozone-platform=headless');
      const drawn = await run(['--style-preview', look], noDisplay);
      expect(drawn.code).toBe(2);
      expect(drawn.err).toContain('xvfb-run');
    },
    180_000,
  );
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true }).catch(() => {});
});
