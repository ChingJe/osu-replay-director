// What `--style-preview` lists of the texts in an untouched built-in look or style must be nothing:
// an author must be able to tell the findings of their own work from noise. Every built-in style is
// drawn in every state the command draws it in, by the page of the look checks (the real renderer
// and fonts), and every built-in look is made and drawn by the command itself.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, CLASSIC_THEME, defaultOptions, packStyleDefinition } from '@ord/core';
import { CHECKED_LOOKS } from '../packages/core/test/card-fixtures.ts';
import { previewCases, previewFindings, shrinkFloors } from '@ord/core/style-commands';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { lookOfPack } from '../test-support/look-of-pack.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import {
  KNOWN_LOOK_FINDINGS,
  KNOWN_STYLE_FINDINGS,
  printedFindings,
  withoutNumbers,
} from './known-findings.ts';
import { appEnvironment, appLaunch } from './launch.ts';

let work: string;
beforeAll(async () => {
  work = await mkdtemp(path.join(os.tmpdir(), 'ord-findings-'));
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe('the findings of the built-in styles', () => {
  let harness: HarnessPage;
  beforeAll(async () => {
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
  }, 300_000);
  afterAll(async () => {
    await harness?.close();
  });

  it('are the known ones, for every built-in style in every state it is drawn in', async () => {
    const found: string[] = [];
    for (const { manifest, needs } of BUILTIN_PACKS) {
      const options = defaultOptions(packStyleDefinition(manifest, needs, '0'.repeat(64)).options);
      // A style made for a look is drawn in that look's theme, any other in the classic one.
      const own = CHECKED_LOOKS.find((look) => look.tokens.id === lookOfPack(manifest.id));
      for (const entry of previewCases(manifest, own?.theme ?? CLASSIC_THEME, options)) {
        const moments = await harness.page.evaluate(
          ([asked, drawOptions]) => window.__lookChecks!.run(asked, drawOptions),
          [entry.request, { pictures: false }] as const,
        );
        for (const moment of moments) {
          for (const finding of previewFindings(
            moment.report,
            entry.moving,
            shrinkFloors(manifest),
          )) {
            found.push(`${manifest.id}, ${entry.state}: ${finding.rule}: ${finding.text}`);
          }
        }
      }
    }
    expect(withoutNumbers(found)).toEqual(withoutNumbers(KNOWN_STYLE_FINDINGS));
  }, 900_000);
});

describe('the findings of the built-in looks', () => {
  /** Runs the application's executable with `args`. */
  function run(args: string[]): Promise<{ code: number | null; out: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        appLaunch.executablePath,
        [
          ...displaySwitches(),
          ...AUDIO_SWITCHES,
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          appLaunch.appDir,
          ...args,
        ],
        {
          cwd: appLaunch.cwd,
          env: appEnvironment(work, {}),
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        },
      );
      let out = '';
      child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
      const timer = setTimeout(() => child.kill(), 240_000);
      child.once('error', reject);
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve({ code, out });
      });
    });
  }

  // The look with none: the one with findings of its own is made and drawn in `style-cli.e2e.ts`, the
  // conversion of every look to a folder is run by `cli-style.test.ts`, and every built-in style is
  // checked in the test above.
  it('are none for showcase when it is made and drawn untouched', async () => {
    const folder = path.join(work, 'showcase');
    expect((await run(['--style-new', folder, '--from', 'showcase'])).code).toBe(0);
    const drawn = await run([
      '--style-preview',
      folder,
      '--out',
      path.join(work, 'showcase-pics'),
      '--json',
    ]);
    expect(drawn.code).toBe(0);
    expect(withoutNumbers(printedFindings(drawn.out))).toEqual(
      withoutNumbers(KNOWN_LOOK_FINDINGS.showcase!),
    );
  }, 400_000);
});
