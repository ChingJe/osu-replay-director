import { LOOK_IDS } from '@ord/core';
import { afterEach, expect, it } from 'vitest';
import { lookOfNewComparison } from '../src/layout-presets/two-plays-look.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';

afterEach(() => forgetLayoutPreset());

it('starts a new comparison in the built-in look of new projects', () => {
  for (const look of LOOK_IDS) {
    rememberLayoutPreset({ id: `builtin:${look}`, name: look });
    expect(lookOfNewComparison()).toBe(look);
  }
});

it('starts it in Arc with nothing chosen, a preset of the user, and a preset that is no look', () => {
  expect(lookOfNewComparison()).toBe('arc');
  for (const id of ['layoutPreset:block', 'builtin:showcase', 'builtin:block-vertical']) {
    rememberLayoutPreset({ id, name: 'Any' });
    expect(lookOfNewComparison()).toBe('arc');
  }
});
