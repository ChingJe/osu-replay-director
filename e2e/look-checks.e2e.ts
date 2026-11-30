// Draws every built-in look in every state the unit tests check (the extreme data set among them)
// with the real `PackRenderer` and the fonts of the page, and runs the text box checker on the
// nodes it measured with them: a text that is wider than the unit tests' fonts say, or a font
// that is not the one the layout was made for, shows here. What is let pass is in
// `look-text-boxes-allowed.ts`. When ORD_LOOK_SHOTS_DIR names a folder, the frames are saved as
// PNG files too (`frames/<look>/<pack>/<state>.png`) and laid out in sheets, one set of pages
// for each pack (`sheets/<look>/<pack>-<n>.png`), for a look at the pictures.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lookCases } from '../packages/core/test/look-cases.ts';
import type { LookCase } from '../packages/core/test/look-cases.ts';
import { checkTextBoxes } from '../test-support/frame-text-boxes.ts';
import type { TextBox } from '../test-support/frame-text-boxes.ts';
import { shapeProblems, staleEntries, unlisted } from '../test-support/look-allowlist.ts';
import type { Checked } from '../test-support/look-allowlist.ts';
import type { LookMoment } from '../packages/web/test/card-shot-harness/look-harness.ts';
import { MEASURER } from '../packages/core/test/style-pack-run-fixtures.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { REAL_FONT_ALLOWED } from './look-text-boxes-allowed.ts';

const shotsDir = process.env.ORD_LOOK_SHOTS_DIR;

/** A name for a file: letters, digits and dashes. */
function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The pack's id without its namespace, for a file name. */
const packName = (id: string): string => slug(id.replace(/^builtin:/, '').replace(/\./g, '-'));

async function save(file: string, url: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
}

describe('the text boxes of the built-in styles in the real fonts', () => {
  /** `base` with `.png`, or with a number before it when another frame has the name. */
  const uniqueFile = (base: string): string => {
    let file = `${base}.png`;
    for (let again = 2; files.has(file); again += 1) file = `${base}-${again}.png`;
    files.add(file);
    return file;
  };

  let harness: HarnessPage;
  const checked: Checked[] = [];
  /** Each frame checked, with the case and the moment it is of. */
  const frames: { found: LookCase; moment: string; texts: readonly TextBox[] }[] = [];
  /** The files the frames are saved to, so that two states never share one. */
  const files = new Set<string>();
  const cases = lookCases();

  beforeAll(async () => {
    if (shotsDir !== undefined) await mkdir(shotsDir, { recursive: true });
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
    const { page } = harness;
    const draw = (found: LookCase, sheet: string): Promise<LookMoment[]> =>
      page.evaluate(([request, options]) => window.__lookChecks!.run(request, options), [
        found.request,
        {
          pictures: shotsDir !== undefined,
          ...(shotsDir === undefined
            ? {}
            : {
                sheet,
                label: found.where,
              }),
        },
      ] as const);
    let sheet = '';
    const flush = async (): Promise<void> => {
      if (shotsDir === undefined || sheet === '') return;
      const [look, name] = sheet.split('|') as [string, string];
      const pages = await page.evaluate((key) => window.__lookChecks!.sheet(key), sheet);
      for (const [at, url] of pages.entries()) {
        await save(path.join(shotsDir, 'sheets', look, `${name}-${at + 1}.png`), url);
      }
    };
    for (const found of cases) {
      const key = `${found.look}|${packName(found.pack)}`;
      if (key !== sheet) {
        await flush();
        sheet = key;
      }
      const moments = await draw(found, key);
      if (moments.map((moment) => moment.name).join() !== found.moments.join()) {
        throw new Error(
          `${found.pack} | ${found.where}: the page drew ${moments.map((m) => m.name)}`,
        );
      }
      for (const moment of moments) {
        frames.push({ found, moment: moment.name, texts: moment.report.texts });
        checked.push({
          pack: found.pack,
          where: found.moments.length > 1 ? `${found.where}, ${moment.name}` : found.where,
          measurer: 'real-font',
          platform: process.platform,
          tier: found.tier,
          report: moment.report,
        });
        if (shotsDir !== undefined && moment.png !== undefined) {
          const name =
            found.moments.length > 1 ? `${slug(found.where)}-${moment.name}` : slug(found.where);
          await save(
            uniqueFile(path.join(shotsDir, 'frames', found.look, packName(found.pack), name)),
            moment.png,
          );
        }
      }
    }
    await flush();
    if (shotsDir !== undefined) {
      // Every violation and every squeezed text, whether let pass or not, for a look at the numbers.
      const lines = checked.flatMap((found) => [
        ...found.report.violations.map(
          (violation) =>
            `${found.pack} | ${found.tier} | ${found.where} | ${violation.rule} | ${violation.a} | ${violation.b ?? ''} | ${violation.detail}`,
        ),
        ...found.report.squeezed.map(
          (line) => `${found.pack} | ${found.tier} | ${found.where} | squeezed | ${line}`,
        ),
      ]);
      await writeFile(path.join(shotsDir, 'violations.txt'), `${lines.join('\n')}\n`);
    }
  }, 1_800_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('are checked in every state of every card, set and thumbnail style', () => {
    expect(harness.errors).toEqual([]);
    // Every moment of every case: a case that was not drawn at all would leave a frame out.
    expect(checked.length).toBe(cases.reduce((total, found) => total + found.moments.length, 0));
    for (const tier of ['ordinary', 'extreme'] as const) {
      expect(
        checked.some((entry) => entry.tier === tier),
        tier,
      ).toBe(true);
    }
    for (const kind of ['playerCard', 'beatmapCard', 'results', 'leaderboard', 'thumbnail']) {
      const texts = checked.filter((entry) => entry.pack.startsWith(`builtin:${kind}.`));
      expect(texts.length, kind).toBeGreaterThan(0);
      expect(
        texts.some((entry) => entry.report.texts.length > 0),
        kind,
      ).toBe(true);
    }
  });

  it('draw the texts the unit tests find in every frame', () => {
    // A frame drawn empty, or with a text missing or added, shows here by the case and the moment. The
    // texts are known by their ids: what a text says may differ with the font (a long title is cut
    // to the width it measures).
    const differing = frames.flatMap(({ found, moment, texts }) => {
      const names = (list: readonly TextBox[]): string[] =>
        list.map((box) => box.id ?? 'text').sort();
      const real = names(texts);
      const unit = names(checkTextBoxes(found.frame(MEASURER, moment), found.box).texts);
      if (real.join('\n') === unit.join('\n')) return [];
      const unitOnly = unit.filter((name) => !real.includes(name));
      const realOnly = real.filter((name) => !unit.includes(name));
      return [
        `${found.pack} | ${found.where} | ${moment}: ${real.length} texts, the unit frame has ${unit.length}; only in the real fonts [${realOnly}], only in the unit frame [${unitOnly}]`,
      ];
    });
    expect(differing).toEqual([]);
  });

  it('have no overlap, overflow or squeeze that is not on the list of known ones', () => {
    expect(unlisted(checked, REAL_FONT_ALLOWED)).toEqual([]);
  });

  it('leave no entry of the list of known ones that does not match where it says it does', () => {
    expect(staleEntries(checked, REAL_FONT_ALLOWED, process.platform)).toEqual([]);
  });

  it('give every known one a reason, the real fonts, a tier and a platform that exists', () => {
    expect(shapeProblems(REAL_FONT_ALLOWED, ['real-font'])).toEqual([]);
    for (const entry of REAL_FONT_ALLOWED) expect(entry.measurers).toEqual(['real-font']);
  });
});
