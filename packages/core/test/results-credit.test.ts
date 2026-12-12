/**
 * The credit line of the results cards: a new card has it (a card stored before the option existed
 * has `credit: false` written into it by the upgrade of what it stored).
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinSceneChoices, resolveSceneLooks } from '../src/style-packs/scene-styles.ts';

import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { ONLINE, byId, cardFrame } from './card-fixtures.ts';
import { CHECKED_LOOKS } from './card-fixtures.ts';

const RESULTS = BUILTIN_STYLES.stylesOf('results');

describe('the credit option of the results cards', () => {
  it.each(RESULTS.map((style) => style.id))('%s has it, on for a new card', (id) => {
    const style = BUILTIN_STYLES.get(id)!;
    expect(style.options.find((option) => option.key === 'credit')).toMatchObject({
      kind: 'boolean',
      label: 'Credit',
      default: true,
    });
    expect(builtinSceneChoices().results.options.credit).toBe(true);
  });

  it.each(CARD_MANIFESTS.filter((manifest) => manifest.type === 'results'))(
    '$id draws the line bottom left, as the pp source on the right, and only when it is on',
    (manifest) => {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      const frame = (options: Record<string, boolean>) =>
        cardFrame(manifest, ONLINE, options, manifest.scene!.natural, theme);
      const credit = byId(frame({}), 'credit');
      const source = byId(frame({}), 'source');
      expect(credit).toBeDefined();
      expect(credit!.x).toBe(80);
      expect(credit!.y).toBe(source!.y);
      expect(credit!.node).toMatchObject({ align: 'left' });
      expect(byId(frame({ credit: false }), 'credit')).toBeUndefined();
      // Neither option changes the other.
      expect(byId(frame({ credit: false }), 'source')).toBeDefined();
      expect(byId(frame({ ppSource: false }), 'credit')).toBeDefined();
    },
  );
});

describe('the built-in layout presets', () => {
  it('give their results card the line', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const { scenes } = resolveSceneLooks(preset.parts.scenes, BUILTIN_STYLES);
      expect(scenes.results[0]!.options.credit, preset.id).toBe(true);
    }
  });
});
