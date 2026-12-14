import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { fromPreviewJson, toPreviewJson } from '../src/style-folders/preview-json.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { PACK_STATES } from '../src/style-folders/hud-states.ts';
import { statesOf } from '../src/style-folders/card-states.ts';
import { thumbnailStates } from '../src/style-folders/thumbnail-states.ts';
import {
  CARD_PICKED,
  HUD_PICKED,
  THUMBNAIL_PICKED,
  previewCases,
} from '../src/style-folders/preview-cases.ts';
import { momentsOf } from '../src/style-folders/look-request.ts';

describe('the states a style is previewed in', () => {
  it('give every built-in style a start, an ordinary state and a very long one', () => {
    const missing: string[] = [];
    for (const { manifest, needs } of BUILTIN_PACKS) {
      const options = defaultOptions(packStyleDefinition(manifest, needs, '0'.repeat(64)).options);
      const states = previewCases(manifest, CLASSIC_THEME, options).map((entry) => entry.state);
      for (const wanted of ['ordinary', 'long-names']) {
        // A style the extreme data does not touch (a skip button) may have no such state.
        if (!states.includes(wanted) && !['skip', 'countdown'].includes(manifest.type)) {
          missing.push(`${manifest.id}: ${wanted}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('name each request for the style it draws, with moments to draw', () => {
    const { manifest, needs } = BUILTIN_PACKS.find((pack) => pack.manifest.type === 'combo')!;
    const options = defaultOptions(packStyleDefinition(manifest, needs, '0'.repeat(64)).options);
    const cases = previewCases(manifest, CLASSIC_THEME, options);
    expect(cases.map((entry) => entry.state)).toEqual(
      expect.arrayContaining(['start', 'ordinary', 'combo-break', 'no-data']),
    );
    for (const entry of cases) {
      expect(entry.request.pack).toBe(manifest.id);
      expect(momentsOf(entry.request).length).toBeGreaterThan(0);
    }
  });

  it('give an element the beatmap’s highest combo in every state, at least the combo', () => {
    const { manifest, needs } = BUILTIN_PACKS.find((pack) => pack.manifest.type === 'combo')!;
    const options = defaultOptions(packStyleDefinition(manifest, needs, '0'.repeat(64)).options);
    for (const entry of previewCases(manifest, CLASSIC_THEME, options)) {
      if (entry.request.surface !== 'hud') continue;
      const values = entry.request.values;
      expect(values['beatmap.maxCombo'], entry.state).toBeTypeOf('number');
      expect(values['beatmap.maxCombo'] as number, entry.state).toBeGreaterThanOrEqual(
        values['combo.max'] as number,
      );
    }
  });

  it('are handed to the page without losing a number JSON cannot write', () => {
    const data = { a: [-Infinity, 1.5, Infinity, null], b: { c: 'x' } };
    expect(fromPreviewJson(toPreviewJson(data))).toEqual(data);
  });

  it('picks states that all exist, so a state that is renamed is noticed', () => {
    const hud = new Set(PACK_STATES.map((state) => state.name));
    expect(HUD_PICKED.filter(([name]) => !hud.has(name))).toEqual([]);
    const thumbnails = new Set(thumbnailStates().map((state) => state.name));
    expect(THUMBNAIL_PICKED.filter(([name]) => !thumbnails.has(name))).toEqual([]);
    const cards = CARD_MANIFESTS.flatMap((manifest) =>
      statesOf(manifest).map((state) => state.name),
    );
    expect(CARD_PICKED.filter(([pattern]) => !cards.some((name) => pattern.test(name)))).toEqual(
      [],
    );
  });
});
