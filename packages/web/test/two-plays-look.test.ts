import { LOOK_IDS } from '@ord/core';
import { afterEach, describe, expect, it } from 'vitest';
import { samplePairPreset, sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { comparisonStart, lookOfNewComparison } from '../src/layout-presets/two-plays-look.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
} from '../src/prefs/prefs-store.ts';

afterEach(() => {
  forgetLayoutPreset();
  forgetLayoutPreset('comparison');
});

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

describe('what New comparisons start from gives', () => {
  const PAIR = samplePairPreset('Pair');
  const source = async (id: string) =>
    id === 'pair' ? PAIR : id === 'alone' ? sampleLayoutPreset('Alone') : null;

  it('is the look of new projects while nothing is chosen', async () => {
    rememberLayoutPreset({ id: 'builtin:visor', name: 'Visor' });
    expect(await comparisonStart(source)).toEqual({ look: 'visor', preset: null, notice: null });
  });

  it('is the built-in look of two plays chosen, whatever new projects start from', async () => {
    rememberLayoutPreset({ id: 'builtin:visor', name: 'Visor' });
    rememberLayoutPreset({ id: 'builtin:facet-of-two', name: 'Facet' }, 'comparison');
    expect(await comparisonStart(source)).toEqual({ look: 'facet', preset: null, notice: null });
  });

  it('is the user’s layout preset of two plays chosen', async () => {
    rememberLayoutPreset({ id: 'layoutPreset:pair', name: 'Pair' }, 'comparison');
    expect(await comparisonStart(source)).toEqual({ look: 'arc', preset: PAIR, notice: null });
  });

  it('is the look of new projects, told, for one that is gone or of one play', async () => {
    rememberLayoutPreset({ id: 'layoutPreset:alone', name: 'Alone' }, 'comparison');
    const alone = await comparisonStart(source);
    expect(alone).toMatchObject({ look: 'arc', preset: null });
    expect(alone.notice).toBe(
      'The layout preset ‘Alone’ is for videos of one play; the comparison starts from the look of new projects',
    );
    expect(selectedLayoutPreset('comparison')?.name).toBe('Alone');
    rememberLayoutPreset({ id: 'layoutPreset:gone', name: 'Gone' }, 'comparison');
    expect((await comparisonStart(source)).notice).toContain('is not available');
    expect(selectedLayoutPreset('comparison')).toBeNull();
  });
});
