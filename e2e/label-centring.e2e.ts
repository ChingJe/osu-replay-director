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

/** How far, px, the ink of a small label may be from the middle of its plate (round letters overshoot). */
const SMALL_TOLERANCE = 0.5;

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
        const moments: LookMoment[] = await harness.page.evaluate(
          ([asked, options]) => window.__lookChecks!.run(asked, options),
          [request, { pictures: false, labels: true }] as const,
        );
        // The first moment is the card settled; the other is as it is about to leave.
        for (const label of moments[0]!.labels ?? []) {
          measured.push({ ...label, pack: found.pack, where: found.where });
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
        (label) => isSmall(label) && label.ink !== null && Math.abs(label.dy) > SMALL_TOLERANCE,
      )
      .map(
        (label) =>
          `${label.pack} | ${label.where} | ${label.id} "${label.text}": dy ${label.dy.toFixed(2)}`,
      );
    expect(off).toEqual([]);
  });
});
