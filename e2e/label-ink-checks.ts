// What the checks of the cards' labels need besides the drawing (which `look-checks.e2e.ts` does
// with the rest of the looks): which cases are measured, the player card drawn with each of the
// country codes, how far the ink of a label may be from the middle of its plate, and the list of
// the labels that are let further across on a platform whose fonts make them so.
import type { LookCase } from '../packages/core/test/look-cases.ts';
import type { LabelInk } from '../packages/web/test/card-shot-harness/label-ink.ts';
import type { LookRequest } from '../test-support/look-request.ts';

/**
 * How far, px, the ink of a label may be from the middle of its plate down and along. The ink's
 * edges are read to a whole pixel, so its centre moves in steps of half a pixel, and a pixel more
 * or less in how a font or Pixi rasterises (another platform, a newer Pixi) moves it by one more
 * such step: half a pixel would fail on that alone. Round letters overshoot a hair, too, and a
 * country code's ink sits at the ends of its letters. A pixel is still well under what the font's
 * own box leaves off (1.5 to 2.5 px in the arc and arcade looks).
 */
export const DOWN_TOLERANCE = 1;
export const ACROSS_TOLERANCE = 1;

/**
 * Labels whose ink is further across than `ACROSS_TOLERANCE` from the middle of the plate with the
 * fonts of one platform, and how far they may be there. The problem depends on the system's fonts,
 * so an entry names its platform and holds only there; and it must still be needed: when the label
 * is within the tolerance on its platform, the entry is stale and the check fails, so the list
 * only ever gets shorter.
 */
interface AcrossException {
  readonly pack: string;
  readonly where: string;
  readonly id: string;
  readonly text: string;
  readonly platform: NodeJS.Platform;
  /** How far, px, the ink may be from the middle; a little above what is measured. */
  readonly limit: number;
  readonly reason: string;
}

export const ACROSS_EXCEPTIONS: readonly AcrossException[] = [
  {
    pack: 'builtin:playerCard.block',
    where: 'online, settle',
    id: 'country',
    text: 'TW',
    platform: 'win32',
    limit: 1.25,
    reason:
      'With the fonts of Windows the ink of "TW" is measured 1.08 px left of the middle of its ' +
      'plate, 0.08 px beyond the tolerance; with the fonts of Linux it is within the tolerance.',
  },
];

/** The country codes the player card is drawn with. */
export const COUNTRIES = ['TW', 'KR', 'US', 'JP'] as const;

/** The state of the player card that is drawn with each of the country codes. */
const COUNTRY_STATE = 'online, settle';

/** The states of the cards whose labels are saved as pictures when a folder for them is set. */
const CROPPED = ['online, settle', 'with the best scores, settle', 'failed, settled'];

/** Whether the labels of `found` are measured: the ordinary states of the player card and the results card. */
const isLabelCard = (found: LookCase): boolean =>
  found.surface === 'card' &&
  found.tier === 'ordinary' &&
  (found.kind === 'playerCard' || found.kind === 'results');

/** Whether the draw of `found` itself is measured (the player card's first state is drawn once for each country code instead). */
export function measuresLabels(found: LookCase): boolean {
  return isLabelCard(found) && !(found.kind === 'playerCard' && found.where === COUNTRY_STATE);
}

/** The cases drawn again with each of `COUNTRIES`, for the letters of the codes differ. */
export function countryCases(cases: readonly LookCase[]): LookCase[] {
  return cases.filter((found) => isLabelCard(found) && !measuresLabels(found));
}

/** Whether the labels measured in `found` are returned as enlarged pictures. */
export const wantsCrops = (found: LookCase, shotsDir: string | undefined): boolean =>
  shotsDir !== undefined && CROPPED.includes(found.where);

/** `request` (of a card with online data) with the player in the country `code`. */
export function withCountry(request: LookRequest, code: string): LookRequest {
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
export interface Measured extends LabelInk {
  readonly pack: string;
  readonly where: string;
}

/** The pack's id without its namespace, for a file name. */
export const labelPackName = (id: string): string =>
  id.replace(/^builtin:/, '').replace(/\./g, '-');

/** The labels that are small: a country code and the "Score" tag. */
export const isSmall = (label: LabelInk): boolean => /country$|score-tag$/.test(label.id);

/** The exception that lets `label` be further across than the tolerance on this platform, if any. */
export function acrossException(label: Measured): AcrossException | undefined {
  return ACROSS_EXCEPTIONS.find(
    (entry) =>
      entry.platform === process.platform &&
      entry.pack === label.pack &&
      entry.where === label.where &&
      entry.id === label.id &&
      entry.text === label.text,
  );
}
