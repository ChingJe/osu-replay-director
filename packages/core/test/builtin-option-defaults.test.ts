// The defaults of the built-in styles, pinned: a project's record of the changes it was made with
// leaves an option at its default out of the digest, so a default that changes would reach it.
import { expect, it } from 'vitest';
import { digestOf } from '../src/layout-presets/made-changes.ts';
import { resolveStoredOptions } from '../src/scenes/stored-options.ts';
import { addedValues } from '../src/stored-looks/added-options.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import pinned from './fixtures/builtin-option-defaults.json' with { type: 'json' };

const WHAT_TO_DO = [
  'The options or defaults of a built-in style are not the pinned ones.',
  'For a changed default of an option that exists: do not edit the pinned file, add the OLD value',
  'for that style to `addedValues` (src/stored-looks/added-options.ts), which makes this pass.',
  'For an option or a style added or removed: update test/fixtures/builtin-option-defaults.json.',
].join('\n');

it('keeps the defaults of the built-in styles that stored projects were digested with', () => {
  const now = Object.fromEntries(
    BUILTIN_STYLES.styles
      .filter((style) => style.options.length > 0)
      .map((style) => [style.id, digestOf(resolveStoredOptions(style, addedValues(style)).values)]),
  );
  expect(now, WHAT_TO_DO).toEqual(pinned);
});
