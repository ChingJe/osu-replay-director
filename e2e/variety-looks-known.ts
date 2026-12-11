/**
 * The text box problems the built-in looks have in the cases made from real answers of the osu!
 * API, drawn with the renderer's real fonts, and are let pass (`variety-look-checks.e2e.ts`).
 * They are the problems of the unit tests' list (`packages/core/test/variety-looks-known.ts`):
 * those texts are set in the fonts the application ships, whose widths the unit tests' measurer
 * knows, so the same cases show them on every platform and nothing here names a platform. What the
 * system's fonts add is on the list of the made-up data (`look-text-boxes-allowed.ts`), which
 * these cases are checked against too.
 */
import { VARIETY_KNOWN } from '../packages/core/test/variety-looks-known.ts';
import type { Allowed } from '../test-support/look-allowlist.ts';

export const REAL_FONT_VARIETY_KNOWN: readonly Allowed[] = VARIETY_KNOWN.map((entry) => ({
  ...entry,
  measurers: ['real-font'],
}));
