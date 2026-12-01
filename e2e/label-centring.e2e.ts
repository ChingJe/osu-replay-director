// Draws the player card and the results card of every built-in look with the real renderer and
// the fonts of the page, and measures where the ink of each label is on its plate: the small
// ones (a country code, "Score") must be centred on it, as far as the pixels tell, and the
// numbers of all of them are written to `labels.txt` in ORD_LOOK_SHOTS_DIR when it is set.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LookRequest } from '../test-support/look-request.ts';
import { lookCases } from '../packages/core/test/look-cases.ts';
import type { LabelInk } from '../packages/web/test/card-shot-harness/label-ink.ts';
import type { LookMoment } from '../packages/web/test/card-shot-harness/look-harness.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

const shotsDir = process.env.ORD_LOOK_SHOTS_DIR;

/**
 * How far, px, the ink of a label may be from the middle of its plate down and along. The ink's
 * edges are read to a whole pixel, so its centre moves in steps of half a pixel, and a pixel more
 * or less in how a font or Pixi rasterises (another platform, a newer Pixi) moves it by one more
 * such step: half a pixel would fail on that alone. Round letters overshoot a hair, too, and a
 * country code's ink sits at the ends of its letters. A pixel is still well under what the font's
 * own box leaves off (1.5 to 2.5 px in the arc and arcade looks).
 */
const DOWN_TOLERANCE = 1;
const ACROSS_TOLERANCE = 1;

/** The country codes the player card is drawn with. */
const COUNTRIES = ['TW', 'KR', 'US', 'JP'] as const;

/** `request` (of a card with online data) with the player in the country `code`. */
function withCountry(request: LookRequest, code: string): LookRequest {
  if (request.surface !== 'card' || request.data.player.online === null) {
    throw new Error('the card has no online player to give a country to');
  }
  const copy = structuredClone(request) as {
    data: { player: { online: { countryCode: string } } };
  };
  copy.data.player.online.countryCode = code;
  return copy as unknown as LookRequest;
}

/** A label as measured, with where it was drawn. */
interface Measured extends LabelInk {
  readonly pack: string;
  readonly where: string;
}

/** The states of the cards whose labels are saved as pictures when ORD_LOOK_SHOTS_DIR is set. */
const CROPPED = ['online, settle', 'with the best scores, settle', 'failed, settled'];

/** The pack's id without its namespace, for a file name. */
const packName = (id: string): string => id.replace(/^builtin:/, '').replace(/\./g, '-');

/** The labels that are small: a country code and the "Score" tag. */
const isSmall = (label: LabelInk): boolean => /country$|score-tag$/.test(label.id);

describe('the labels of the cards', () => {
  let harness: HarnessPage;
  const measured: Measured[] = [];

  beforeAll(async () => {
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
    const cases = lookCases().filter(
      (found) =>
        found.surface === 'card' &&
        found.tier === 'ordinary' &&
        (found.kind === 'playerCard' || found.kind === 'results'),
    );
    for (const found of cases) {
      // The player card's first state is drawn with each of the codes, for their letters differ.
      const codes =
        found.kind === 'playerCard' && found.where === 'online, settle' ? COUNTRIES : [null];
      for (const code of codes) {
        const request = code === null ? found.request : withCountry(found.request, code);
        // Enlarged pictures of the labels, for a look, from the card's first state of each kind.
        const crops = shotsDir !== undefined && CROPPED.includes(found.where);
        const moments: LookMoment[] = await harness.page.evaluate(
          ([asked, options]) => window.__lookChecks!.run(asked, options),
          [request, { pictures: false, labels: true, crops }] as const,
        );
        // The first moment is the card settled; the other is as it is about to leave.
        for (const { crop, ...label } of moments[0]!.labels ?? []) {
          measured.push({ ...label, pack: found.pack, where: found.where });
          if (crop !== undefined && shotsDir !== undefined) {
            const name = `${packName(found.pack)}-${label.id}-${label.text}`;
            await mkdir(path.join(shotsDir, 'labels'), { recursive: true });
            await writeFile(
              path.join(shotsDir, 'labels', `${name.replace(/[^A-Za-z0-9-]+/g, '-')}.png`),
              Buffer.from(crop.slice(crop.indexOf(',') + 1), 'base64'),
            );
          }
        }
      }
    }
    if (shotsDir !== undefined) {
      await mkdir(shotsDir, { recursive: true });
      const lines = measured.map(
        (label) =>
          `${label.pack} | ${label.where} | ${label.id} | ${label.text} | size ${label.size} | dx ${label.dx.toFixed(2)} | dy ${label.dy.toFixed(2)} | first dy ${label.firstDy.toFixed(2)} | plate ${label.plate.y0.toFixed(1)}..${label.plate.y1.toFixed(1)} | ink ${label.ink?.y0}..${label.ink?.y1} | first ${label.first?.y0}..${label.first?.y1}`,
      );
      await writeFile(path.join(shotsDir, 'labels.txt'), `${lines.join('\n')}\n`);
    }
  }, 900_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('are found in every look: a country code and the Score tag in each, and the large ones', () => {
    expect(harness.errors).toEqual([]);
    for (const look of ['arc', 'block', 'hairline', 'arcade']) {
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
        (label) => isSmall(label) && label.ink !== null && Math.abs(label.dx) > ACROSS_TOLERANCE,
      )
      .map(
        (label) =>
          `${label.pack} | ${label.where} | ${label.id} "${label.text}": dx ${label.dx.toFixed(2)}`,
      );
    expect(off).toEqual([]);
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
