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
import {
  builtinLookNames,
  previewCases,
  previewFindings,
  shrinkFloors,
} from '@ord/core/style-commands';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { appEnvironment, appLaunch } from './launch.ts';

/**
 * A finding without its numbers: the style, the state, the rule and the names of the nodes. The
 * measures differ by tenths of a pixel from one system's fonts to the next, so they are not
 * compared.
 */
const withoutNumbers = (findings: readonly string[]): string[] =>
  findings.map((finding) => finding.replace(/-?\d+\.\d+/g, '#'));

/**
 * What the rule finds in the built-in styles as they are today: real flaws of the styles (a text
 * that overlaps another, or reaches out of its plate or box by a pixel or more), kept here as data
 * so that a new one shows and a fixed one is taken off the list. The command lists them all.
 */
const KNOWN_STYLE_FINDINGS: string[] = [
  'builtin:combo.classic, start: same-row: value and suffix: "0" and "x" overlap by 2.4 across',
  'builtin:combo.classic, combo-break: same-row: value and suffix: "0" and "x" overlap by 2.4 across',
  'builtin:combo.classic, big-numbers: outside-pack: suffix: "x" [206.3, 40.4] to [228.3, 84.4] sticks out of 220x86 by 8.3',
  'builtin:combo.small, big-numbers: outside-pack: label-text: "Combo" [116.4, 12.2] to [162.7, 28.2] sticks out of 160x34 by 2.7',
  'builtin:pp.classic, ordinary: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, combo-break: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, low-health: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, long-names: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, big-numbers: outside-pack: fc: "FC 1,300" [122.4, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, cjk-names: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:leaderboard.classic, long-names: outside-pack: name: "WWWWWWWWWWWWW…" [52.0, 142.0] to [294.4, 162.0] sticks out of 280x216 by 14.4',
  'builtin:leaderboard.classic, long-names: outside-backing: name: "WWWWWWWWWWWWW…" [52.0, 142.0] to [294.4, 162.0] sticks out of its backing live-fill by 14.4',
  'builtin:leaderboard.classic, long-names: same-row: name and value: "WWWWWWWWWWWWW…" and "9,996,999" overlap by 75.2 across',
  'builtin:leaderboard.classic, big-numbers: outside-pack: name: "WWWWWWWWWWWWW…" [52.0, 142.0] to [294.4, 162.0] sticks out of 280x216 by 14.4',
  'builtin:leaderboard.classic, big-numbers: outside-backing: name: "WWWWWWWWWWWWW…" [52.0, 142.0] to [294.4, 162.0] sticks out of its backing live-fill by 14.4',
  'builtin:leaderboard.classic, big-numbers: same-row: name and value: "WWWWWWWWWWWWW…" and "2,147,480,647" overlap by 102.2 across',
  'builtin:leaderboard.compact, long-names: same-row: name and value: "WWWWWWWWWWWWW…" and "9,996,999" overlap by 88.8 across',
  'builtin:leaderboard.compact, big-numbers: same-row: name and value: "WWWWWWWWWWWWW…" and "2,147,480,647" overlap by 119.8 across',
  'builtin:leaderboard.avatar, long-names: outside-pack: name: "WWWWWWWWWWWWW…" [96.0, 179.0] to [365.1, 205.0] sticks out of 340x440 by 25.1',
  'builtin:leaderboard.avatar, long-names: outside-backing: name: "WWWWWWWWWWWWW…" [96.0, 179.0] to [365.1, 205.0] sticks out of its backing lift by 29.1',
  'builtin:leaderboard.avatar, long-names: outside-pack: grade: "S" [373.1, 183.0] to [383.5, 203.0] sticks out of 340x440 by 43.5',
  'builtin:leaderboard.avatar, long-names: same-row: name and value: "WWWWWWWWWWWWW…" and "9,996,999" overlap by 98.0 across',
  'builtin:leaderboard.avatar, big-numbers: outside-pack: name: "WWWWWWWWWWWWW…" [96.0, 179.0] to [365.1, 205.0] sticks out of 340x440 by 25.1',
  'builtin:leaderboard.avatar, big-numbers: outside-backing: name: "WWWWWWWWWWWWW…" [96.0, 179.0] to [365.1, 205.0] sticks out of its backing lift by 29.1',
  'builtin:leaderboard.avatar, big-numbers: outside-pack: grade: "S" [373.1, 183.0] to [383.5, 203.0] sticks out of 340x440 by 43.5',
  'builtin:leaderboard.avatar, big-numbers: same-row: name and value: "WWWWWWWWWWWWW…" and "2,147,480,647" overlap by 132.0 across',
  'builtin:leaderboard.avatar, cjk-names: same-row: grade and value: "S" and "9,000,000" overlap by 10.4 across',
  'builtin:leaderboard.card, long-names: same-row: name and value: "WWWWWWWWWWWWW…" and "9,996,999" overlap by 132.4 across',
  'builtin:leaderboard.card, big-numbers: same-row: name and value: "WWWWWWWWWWWWW…" and "2,147,480,647" overlap by 176.5 across',
  'builtin:playerInfo.classic, long-names: outside-pack: name: "WWWWWWWWWWWWWWW" [76.0, 8.0] to [450.4, 38.0] sticks out of 300x72 by 150.4',
  'builtin:keys.hairline, big-numbers: squashed: count-1: "99999" [228.0, 9.5] to [280.0, 28.5] is shrunk to 0.53',
  'builtin:keys.hairline, big-numbers: squashed: count-2: "99999" [228.0, 65.5] to [280.0, 84.5] is shrunk to 0.53',
  'builtin:playerCard.arc, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1129.3, 304.2] is shrunk to 0.47',
  'builtin:playerCard.hairline, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 269.0] to [1052.5, 311.8] is shrunk to 0.43',
  'builtin:playerCard.arcade, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
  'builtin:results.arcade, long-names: squashed: creator: "WWWWWWWWWWWWWWW" [689.2, 158.2] to [929.2, 175.7] is shrunk to 0.55',
];

/** The same for the built-in looks, by name. */
const KNOWN_LOOK_FINDINGS: Record<string, string[]> = {
  arc: [
    'styles/leaderboard, big-numbers: same-row: name and pp: "WWWWWWWWWWWWWWW" and "1,235pp" overlap by 1.5 across',
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1129.3, 304.2] is shrunk to 0.47',
  ],
  arcade: [
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
    'cards/results, long-names: squashed: creator: "WWWWWWWWWWWWWWW" [689.2, 158.2] to [929.2, 175.7] is shrunk to 0.55',
  ],
  hairline: [
    'styles/keys, big-numbers: squashed: count-1: "99999" [228.0, 9.5] to [280.0, 28.5] is shrunk to 0.53',
    'styles/keys, big-numbers: squashed: count-2: "99999" [228.0, 65.5] to [280.0, 84.5] is shrunk to 0.53',
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 269.0] to [1052.5, 311.8] is shrunk to 0.43',
  ],
  'no-hud': [
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 261.5] to [1129.3, 309.8] is shrunk to 0.53',
  ],
  showcase: [
    'styles/leaderboard, long-names: outside-pack: grade: "S" [333.1, 184.5] to [341.7, 201.5] sticks out of 340x440 by 1.7',
    'styles/leaderboard, long-names: outside-backing: grade: "S" [333.1, 184.5] to [341.7, 201.5] sticks out of its backing plate-fill by 2.2',
    'styles/leaderboard, long-names: same-row: name and value: "WWWWWWWWWWWWW…" and "9,996,999" overlap by 87.1 across',
    'styles/leaderboard, big-numbers: outside-pack: grade: "S" [333.1, 184.5] to [341.7, 201.5] sticks out of 340x440 by 1.7',
    'styles/leaderboard, big-numbers: outside-backing: grade: "S" [333.1, 184.5] to [341.7, 201.5] sticks out of its backing plate-fill by 2.2',
    'styles/leaderboard, big-numbers: same-row: name and value: "WWWWWWWWWWWWW…" and "2,147,480,647" overlap by 115.7 across',
  ],
  'stable-plus': [
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 261.5] to [1129.3, 309.8] is shrunk to 0.53',
  ],
};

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
      const own = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`));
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

  for (const name of builtinLookNames()) {
    it(`${name} lists only the known findings when it is made and drawn untouched`, async () => {
      const folder = path.join(work, name);
      expect((await run(['--style-new', folder, '--from', name])).code).toBe(0);
      const drawn = await run([
        '--style-preview',
        folder,
        '--out',
        path.join(work, `${name}-pics`),
        '--json',
      ]);
      expect(drawn.code).toBe(0);
      const report = JSON.parse(drawn.out.trim().split('\n').pop()!) as {
        findings: { style: string; state: string; rule: string; text: string }[];
      };
      expect(
        withoutNumbers(
          report.findings.map(
            (finding) => `${finding.style}, ${finding.state}: ${finding.rule}: ${finding.text}`,
          ),
        ),
      ).toEqual(withoutNumbers(KNOWN_LOOK_FINDINGS[name] ?? []));
    }, 400_000);
  }
});
