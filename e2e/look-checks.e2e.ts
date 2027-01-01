// Draws every built-in look in every state the unit tests check (the extreme data set among them)
// with the real `PackRenderer` and the fonts of the page, and runs the text box checker on the
// nodes it measured with them: a text that is wider than the unit tests' fonts say, or a font
// that is not the one the layout was made for, shows here. What is let pass is in
// `look-text-boxes-allowed.ts`. When ORD_LOOK_SHOTS_DIR names a folder, the frames are saved as
// PNG files too (`frames/<look>/<pack>/<state>.png`) and laid out in sheets, one set of pages
// for each pack (`sheets/<look>/<pack>-<n>.png`), for a look at the pictures.
// The same drawing of the player card and the results card also measures where the ink of each
// label is on its plate: the small ones (a country code, "Score") must be centred on it, as far as
// the pixels tell, and the numbers of all of them are written to `labels.txt` in
// ORD_LOOK_SHOTS_DIR when it is set.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHECKED_LOOKS } from '../packages/core/test/card-fixtures.ts';
import { lookCases } from '../packages/core/test/look-cases.ts';
import { presetCases, widest } from '../packages/core/test/look-spacing.ts';
import { thumbnailInputs } from '../packages/core/test/thumbnail-pack-fixtures.ts';
import { WEBSITE_VALUES, played } from '../packages/core/test/thumbnail-states.ts';
import type { LookCase } from '../packages/core/test/look-cases.ts';
import type { NodeBox } from '../test-support/frame-node-boxes.ts';
import { checkTextBoxes } from '../test-support/frame-text-boxes.ts';
import type { TextBox } from '../test-support/frame-text-boxes.ts';
import { shapeProblems, staleEntries, unlisted } from '../test-support/look-allowlist.ts';
import type { Checked } from '../test-support/look-allowlist.ts';
import type { LookMoment } from '../packages/web/test/card-shot-harness/look-harness.ts';
import { fontMeasurer } from '../test-support/font-measurer.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import {
  ACROSS_EXCEPTIONS,
  ACROSS_TOLERANCE,
  COUNTRIES,
  DOWN_TOLERANCE,
  acrossException,
  countryCases,
  isSmall,
  measuresLabels,
  wantsCrops,
  withCountry,
} from './label-ink-checks.ts';
import type { Measured } from './label-ink-checks.ts';
import { REAL_FONT_ALLOWED } from './look-text-boxes-allowed.ts';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';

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

/** Three mods, the widest the plain row has to hold. */
const THREE_MODS = ['DT(1.37x)HRHD', 'HT(0.75x)DT(1.37x)HR', 'DT(1.37x)NCSO'];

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
  /** The labels measured on their plates, in the cards of the player and of the results. */
  const measured: Measured[] = [];
  /** Each frame checked, with the case and the moment it is of. */
  const frames: {
    found: LookCase;
    moment: string;
    texts: readonly TextBox[];
    plates: readonly NodeBox[];
  }[] = [];
  /** The same states with the letters spaced by 0.5 em and the labels in capitals, in each theme a layout preset draws the style with. */
  const checkedWidest: Checked[] = [];
  /** The thumbnails with the most mods and the biggest numbers, drawn in the wide fonts of the shipped ones too. */
  const wideFonts: {
    where: string;
    look: string;
    font: string;
    texts: readonly TextBox[];
    plates: readonly NodeBox[];
  }[] = [];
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
          ...(measuresLabels(found) ? { labels: true, crops: wantsCrops(found, shotsDir) } : {}),
        },
      ] as const);
    /** Keeps the labels of the card's first moment (the card settled; the other is as it is about to leave). */
    const keepLabels = async (found: LookCase, moments: LookMoment[]): Promise<void> => {
      for (const { crop, ...label } of moments[0]?.labels ?? []) {
        measured.push({ ...label, pack: found.pack, where: found.where });
        if (crop !== undefined && shotsDir !== undefined) {
          const name = `${packName(found.pack)}-${label.id}-${label.text}`;
          await save(
            path.join(shotsDir, 'labels', `${name.replace(/[^A-Za-z0-9-]+/g, '-')}.png`),
            crop,
          );
        }
      }
    };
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
      if (measuresLabels(found)) await keepLabels(found, moments);
      if (moments.map((moment) => moment.name).join() !== found.moments.join()) {
        throw new Error(
          `${found.pack} | ${found.where}: the page drew ${moments.map((m) => m.name)}`,
        );
      }
      for (const moment of moments) {
        frames.push({
          found,
          moment: moment.name,
          texts: moment.report.texts,
          plates: moment.modPlates,
        });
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
    // The widest letter spacing a theme can ask for, with the labels in capitals: what is not on
    // the usual list of known problems is a label that does not fit its room (the sheets, when
    // they are saved, are for a look at the labels that were made smaller).
    for (const found of presetCases((theme) => widest(theme))) {
      const key = `${found.look}|${packName(found.pack)}-${found.request.theme.baseId}-widest`;
      if (key !== sheet) {
        await flush();
        sheet = key;
      }
      const moments = await draw(found, key);
      for (const moment of moments) {
        checkedWidest.push({
          pack: found.pack,
          where: `${found.request.theme.baseId} theme, ${found.where}`,
          measurer: 'real-font',
          platform: process.platform,
          tier: found.tier,
          report: moment.report,
        });
        if (shotsDir !== undefined && moment.png !== undefined) {
          const name =
            found.moments.length > 1 ? `${slug(found.where)}-${moment.name}` : slug(found.where);
          await save(
            uniqueFile(
              path.join(
                shotsDir,
                'frames-widest',
                found.request.theme.baseId,
                found.look,
                packName(found.pack),
                name,
              ),
            ),
            moment.png,
          );
        }
      }
    }
    await flush();
    // The mods row of a thumbnail with the most mods in a wide body font, and the rating and the pp
    // of the biggest numbers in a wide numbers font: a wider font than the look's own must not push
    // them out of their room.
    for (const [role, font] of [
      ['body', 'newsreader'],
      ['body', 'nunito'],
      ['numbers', 'newsreader'],
      ['numbers', 'nunito'],
    ] as const) {
      const wide = lookCases((theme) => ({ ...theme, fonts: { ...theme.fonts, [role]: font } }));
      for (const found of wide) {
        const kept = role === 'body' ? 'heavy-mods' : 'big-numbers';
        if (found.surface !== 'thumbnail' || !found.where.includes(kept)) continue;
        const [moment] = await draw(found, '');
        wideFonts.push({
          where: kept,
          look: found.look,
          font,
          texts: moment!.report.texts,
          plates: moment!.modPlates,
        });
      }
    }
    // The widest rows of three mods (a plain row, which has no fit of its own): a speed mod written
    // with its rate is nine characters, and a second one in the set is wider still.
    for (const font of [undefined, 'newsreader', 'nunito'] as const) {
      const adapted = lookCases((theme) =>
        font === undefined ? theme : { ...theme, fonts: { ...theme.fonts, body: font } },
      );
      for (const found of adapted) {
        if (found.surface !== 'thumbnail' || found.where !== 'project, fc') continue;
        for (const mods of THREE_MODS) {
          const request = {
            ...found.request,
            values: thumbnailInputs(played(0, 0, { ...WEBSITE_VALUES, mods }), {
              avatar: true,
              background: true,
            }),
          } as typeof found.request;
          const [moment] = await page.evaluate(
            ([asked, options]) => window.__lookChecks!.run(asked, options),
            [request, { pictures: false }] as const,
          );
          wideFonts.push({
            where: 'three-mods',
            look: found.look,
            font: `${font ?? 'own'} ${mods}`,
            texts: moment!.report.texts,
            plates: moment!.modPlates,
          });
        }
      }
    }
    // The player card's first state is drawn with each of the country codes: their letters differ.
    for (const found of countryCases(cases)) {
      for (const code of COUNTRIES) {
        const request = withCountry(found.request, code);
        const moments: LookMoment[] = await page.evaluate(
          ([asked, options]) => window.__lookChecks!.run(asked, options),
          [request, { pictures: false, labels: true, crops: wantsCrops(found, shotsDir) }] as const,
        );
        await keepLabels(found, moments);
      }
    }
    if (shotsDir !== undefined) {
      const lines = measured.map(
        (label) =>
          `${label.pack} | ${label.where} | ${label.id} | ${label.text} | size ${label.size} | dx ${label.dx.toFixed(2)} | dy ${label.dy.toFixed(2)} | first dy ${label.firstDy.toFixed(2)} | plate ${label.plate.y0.toFixed(1)}..${label.plate.y1.toFixed(1)} | ink ${label.ink?.y0}..${label.ink?.y1} | first ${label.first?.y0}..${label.first?.y1}`,
      );
      await writeFile(path.join(shotsDir, 'labels.txt'), `${lines.join('\n')}\n`);
    }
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

  it('break an 80-character title into 3 lines on the beatmap card and 2 on the results card, in every look', () => {
    // The first line of a wrapped text is as high as the font's box, which the unit tests'
    // measurers make 1.0 of the size and the real fonts make 1.2 to 1.6: only here can a title
    // area too low for the lines it promises be seen.
    const wanted = { beatmapCard: 3, results: 2 } as const;
    const wrong: string[] = [];
    for (const [kind, lines] of Object.entries(wanted)) {
      for (const look of LOOK_IDS) {
        const frame = frames.find(
          (entry) =>
            entry.found.pack === `builtin:${kind}.${look}` &&
            entry.found.where === 'extreme, long-latin, settled' &&
            entry.moment === 'settle',
        );
        const title = frame?.texts.find((box) => box.id === 'title');
        if (title?.lines !== lines) {
          wrong.push(`${kind}.${look}: ${title?.lines ?? 'no title'} lines, wanted ${lines}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('draw a name of ten characters and a rank of six digits whole and the rank at its full size, in every look', () => {
    const wrong: string[] = [];
    for (const { tokens } of CHECKED_LOOKS) {
      const frame = frames.find(
        (entry) =>
          entry.found.pack === `builtin:playerCard.${tokens.id}` &&
          entry.found.where === 'a name of ten characters and a rank of six digits' &&
          entry.moment === 'settle',
      );
      const name = frame?.texts.find((box) => box.id === 'name');
      const rank = frame?.texts.find((box) => box.id === 'global-rank');
      if (name === undefined || rank === undefined) {
        wrong.push(`${tokens.id}: the name or the rank is not drawn`);
        continue;
      }
      if (rank.size !== tokens.sizes.rank) {
        wrong.push(`${tokens.id}: the rank is drawn at ${rank.size}, not ${tokens.sizes.rank}`);
      }
      // Hairline's wide digits leave the name less than it takes, as they did before (it was
      // left 357 px beside a six-digit rank, 370 px now); in the others the name is whole.
      const least = tokens.id === 'hairline' ? 0.81 : 1;
      if (name.shrink < least) wrong.push(`${tokens.id}: the name is shrunk to ${name.shrink}`);
    }
    expect(wrong).toEqual([]);
  });

  it('keep the name of the card without the website clear of six mod chips, in every look', () => {
    // The chips' plates reach 0.4 of the size (40 px) past their text on each side.
    const plate = 16;
    const near: string[] = [];
    for (const look of LOOK_IDS) {
      const frame = frames.find(
        (entry) =>
          entry.found.pack === `builtin:playerCard.${look}` &&
          entry.found.where === 'extreme, offline-six-mods, settled' &&
          entry.moment === 'settle',
      );
      const name = frame?.texts.find((box) => box.id === 'off-name');
      const chips = frame?.texts.filter((box) => box.id === 'mods-text') ?? [];
      if (name === undefined || chips.length !== 6) {
        near.push(`${look}: the name or the six chips are not drawn (${chips.length} chips)`);
        continue;
      }
      const left = Math.min(...chips.map((box) => box.x0)) - plate;
      if (name.x1 > left) {
        near.push(
          `${look}: the name ends at ${name.x1.toFixed(1)}, the chips start at ${left.toFixed(1)}`,
        );
      }
    }
    expect(near).toEqual([]);
  });

  it('keep the mods row of a thumbnail with the most mods inside its room, in every look and body font', () => {
    // The row has 520 px from x 718; each mod's text is on its plate.
    const left = 718;
    const right = left + 520;
    const out: string[] = [];
    const rows = [
      ...frames
        .filter(
          (entry) =>
            entry.found.surface === 'thumbnail' && entry.found.where.includes('heavy-mods'),
        )
        .map((entry) => ({
          look: entry.found.look,
          font: 'own',
          texts: entry.texts,
          plates: entry.plates,
        })),
      ...wideFonts.filter((entry) => ['heavy-mods', 'three-mods'].includes(entry.where)),
    ];
    for (const row of rows) {
      const chips = row.texts.filter((box) => /^mod(-badge)?-text$/.test(box.id ?? ''));
      if (row.plates.length === 0 || chips.length !== row.plates.length) {
        out.push(
          `${row.look} ${row.font}: ${row.plates.length} plates, ${chips.length} chip texts`,
        );
        continue;
      }
      for (const [x0, , x1] of row.plates) {
        if (x0 < left - 0.5 || x1 > right + 0.5) {
          out.push(
            `${row.look} ${row.font}: a plate is at ${x0.toFixed(1)}..${x1.toFixed(1)}, not in ${left}..${right}`,
          );
        }
      }
      for (const chip of chips) {
        const plate = row.plates.find((box) => chip.x0 >= box[0] - 0.5 && chip.x1 <= box[2] + 0.5);
        if (plate === undefined)
          out.push(`${row.look} ${row.font}: "${chip.text}" is not on a plate`);
      }
    }
    expect(rows.length).toBeGreaterThanOrEqual(12 + 4 * 3 * THREE_MODS.length);
    expect(out).toEqual([]);
  });

  it('keep the star rating clear of the pp in the biggest numbers, in every look and numbers font', () => {
    // The rating has the room up to x 812, where the pp's room begins (the pp is right-aligned and
    // shrunk to its room).
    const out: string[] = [];
    const rows = [
      ...frames
        .filter(
          (entry) =>
            entry.found.surface === 'thumbnail' && entry.found.where.includes('big-numbers'),
        )
        .map((entry) => ({ look: entry.found.look, font: 'own', texts: entry.texts })),
      ...wideFonts.filter((entry) => entry.where === 'big-numbers'),
    ];
    for (const row of rows) {
      const stars = row.texts.find((box) => box.id === 'stars-value');
      const pp = row.texts.find((box) => box.id === 'pp-text');
      if (stars === undefined || pp === undefined) {
        out.push(`${row.look} ${row.font}: the rating or the pp is not drawn`);
        continue;
      }
      if (stars.x1 > 812 + 0.5 || pp.x0 < stars.x1) {
        out.push(
          `${row.look} ${row.font}: the rating ends at ${stars.x1.toFixed(1)}, the pp starts at ${pp.x0.toFixed(1)}`,
        );
      }
    }
    expect(rows.length).toBeGreaterThanOrEqual(12);
    expect(out).toEqual([]);
  });

  it('end the header of the results card by y 186 in every state, as the texts are drawn', () => {
    // The foot of the header is the lowest edge of the boxes of its texts, not of the rows that
    // hold them: the player row under it starts at y 200.
    const head = ['title', 'artist', 'version', 'mapped-by', 'creator'];
    const low: string[] = [];
    let seen = 0;
    for (const { found, moment, texts } of frames) {
      // A vertical card has its header below the grade.
      if (found.kind !== 'results' || found.box.height > found.box.width) continue;
      const feet = texts.filter((box) => head.includes(box.id ?? ''));
      if (feet.length === 0) continue;
      seen += 1;
      const foot = Math.max(...feet.map((box) => box.y1));
      if (foot > 186) low.push(`${found.pack} | ${found.where} | ${moment}: ${foot.toFixed(1)}`);
    }
    expect(seen).toBeGreaterThan(8);
    expect(low).toEqual([]);
  });

  it('draw the texts the unit tests find in every frame', () => {
    // A frame drawn empty, or with a text missing or added, shows here by the case and the moment. The
    // texts are known by their ids: what a text says may differ with the font (a long title is cut
    // to the width it measures).
    const differing = frames.flatMap(({ found, moment, texts }) => {
      const names = (list: readonly TextBox[]): string[] =>
        list.map((box) => box.id ?? 'text').sort();
      // With the widths of the fonts: a row leaves out a text that may go when it has no room.
      const measurer = fontMeasurer(found.request.theme.fonts);
      const real = names(texts);
      const unit = names(checkTextBoxes(found.frame(measurer, moment), found.box).texts);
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

  it('have no overlap, overflow or squeeze with the widest letter spacing that is not on the list of known ones', () => {
    // Every case of every theme the presets draw it with: more than there are cases.
    expect(checkedWidest.length).toBeGreaterThan(cases.length);
    expect(unlisted(checkedWidest, REAL_FONT_ALLOWED)).toEqual([]);
  });

  it('give every known one a reason, the real fonts, a tier and a platform that exists', () => {
    expect(shapeProblems(REAL_FONT_ALLOWED, ['real-font'])).toEqual([]);
    for (const entry of REAL_FONT_ALLOWED) expect(entry.measurers).toEqual(['real-font']);
  });

  describe('the labels of the cards', () => {
    it('are found in every look: a country code and the Score tag in each, and the large ones', () => {
      expect(harness.errors).toEqual([]);
      for (const look of LOOK_IDS) {
        const mine = measured.filter((label) => label.pack.endsWith(`.${look}`));
        for (const id of ['country', 'score-tag']) {
          expect(
            mine.some((label) => label.id.endsWith(id) && label.ink !== null),
            `${look} ${id}`,
          ).toBe(true);
        }
        expect(
          mine.some((label) => !isSmall(label) && label.ink !== null),
          `${look} large`,
        ).toBe(true);
      }
    });

    it('have their small labels centred on their plates', () => {
      const off = measured
        .filter(
          (label) => isSmall(label) && label.ink !== null && Math.abs(label.dy) > DOWN_TOLERANCE,
        )
        .map(
          (label) =>
            `${label.pack} | ${label.where} | ${label.id} "${label.text}": dy ${label.dy.toFixed(2)}`,
        );
      expect(off).toEqual([]);
    });

    it('have their small labels’ ink as far from the left of the plate as from the right', () => {
      const off = measured
        .filter(
          (label) =>
            isSmall(label) &&
            label.ink !== null &&
            Math.abs(label.dx) > (acrossException(label)?.limit ?? ACROSS_TOLERANCE),
        )
        .map(
          (label) =>
            `${label.pack} | ${label.where} | ${label.id} "${label.text}": dx ${label.dx.toFixed(2)}`,
        );
      expect(off).toEqual([]);
    });

    it('need every exception to the across tolerance that this platform has', () => {
      const stale = ACROSS_EXCEPTIONS.filter((entry) => entry.platform === process.platform)
        .filter(
          (entry) =>
            !measured.some(
              (label) =>
                acrossException(label) === entry &&
                label.ink !== null &&
                Math.abs(label.dx) > ACROSS_TOLERANCE,
            ),
        )
        .map((entry) => `${entry.pack} | ${entry.where} | ${entry.id} "${entry.text}"`);
      expect(stale).toEqual([]);
    });

    it('have the capitals and digits of their large labels centred on their plates', () => {
      // The first glyph is a digit or a capital with nothing below the baseline; the rest of a text
      // such as "584pp" has descenders that hang below the plate's middle.
      const off = measured
        .filter(
          (label) =>
            !isSmall(label) && label.ink !== null && Math.abs(label.firstDy) > DOWN_TOLERANCE,
        )
        .map(
          (label) =>
            `${label.pack} | ${label.where} | ${label.id} "${label.text}": dy ${label.firstDy.toFixed(2)}`,
        );
      expect(off).toEqual([]);
    });
  });
});
