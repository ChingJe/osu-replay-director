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

/** The grade of the play each state draws. */
const grade = (state: string): string => (state === 'failed' ? 'F' : 'S');

/**
 * What the rule finds in the built-in styles as they are today, kept here as data so that a new
 * one shows and a fixed one is taken off the list. The command lists them all. These stay: a name
 * is made smaller to fit and never cut, however small that is; the full-combo line of the classic
 * pp is under its box, as a higher box would move the styles in saved layouts; and the widest
 * possible name beside a score of ten digits touches it by a pixel or two.
 */
const KNOWN_STYLE_FINDINGS: string[] = [
  'builtin:pp.classic, ordinary: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, combo-break: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, low-health: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, long-names: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, big-numbers: outside-pack: fc: "FC 1,300" [122.4, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, cjk-names: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:leaderboard.avatar, long-names: same-row: grade and value: "S" and "9,996,999" overlap by 1.7 across',
  'builtin:playerCard.arc, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1129.3, 304.2] is shrunk to 0.47',
  'builtin:playerCard.hairline, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 269.0] to [1052.5, 311.8] is shrunk to 0.43',
  'builtin:playerCard.arcade, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
  'builtin:playerCard.riso, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
  'builtin:results.arcade, long-names: squashed: creator: "WWWWWWWWWWWWWWW" [689.2, 158.2] to [929.2, 175.7] is shrunk to 0.55',
  ...['ordinary', 'no-data', 'long-names', 'big-numbers', 'cjk-names', 'failed'].flatMap(
    (state) => [
      ...(state === 'big-numbers'
        ? [
            'builtin:results.riso, big-numbers: squashed: pp-fc: "FC 1,300pp" [1774.5, 522.0] to [1858.7, 535.8] is shrunk to 0.46',
          ]
        : []),
      `builtin:results.riso, ${state}: same-row: grade-letter-ink and grade-letter: "${grade(state)}" and "${grade(state)}" overlap by 168.2 across`,
    ],
  ),
  ...['ordinary', 'long-names', 'big-numbers', 'cjk-names', 'failed'].map(
    (state) =>
      `builtin:thumbnail.riso, ${state}: same-row: grade-ink and grade: "${grade(state)}" and "${grade(state)}" overlap by 203.0 across`,
  ),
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
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 269.0] to [1052.5, 311.8] is shrunk to 0.43',
  ],
  'no-hud': [
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 261.5] to [1129.3, 309.8] is shrunk to 0.53',
  ],
  riso: [
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
    ...['ordinary', 'no-data', 'long-names', 'big-numbers', 'cjk-names', 'failed'].flatMap(
      (state) => [
        ...(state === 'big-numbers'
          ? [
              'cards/results, big-numbers: squashed: pp-fc: "FC 1,300pp" [1774.5, 522.0] to [1858.7, 535.8] is shrunk to 0.46',
            ]
          : []),
        `cards/results, ${state}: same-row: grade-letter-ink and grade-letter: "${grade(state)}" and "${grade(state)}" overlap by 168.2 across`,
      ],
    ),
    ...['ordinary', 'long-names', 'big-numbers', 'cjk-names', 'failed'].map(
      (state) =>
        `thumbnail, ${state}: same-row: grade-ink and grade: "${grade(state)}" and "${grade(state)}" overlap by 203.0 across`,
    ),
  ],
  showcase: [],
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
