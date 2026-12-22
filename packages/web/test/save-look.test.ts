/**
 * What the dialog that saves the look is told of a card the layout preset keeps shorter: a line,
 * as long as the part with the cards' lengths is among those to save.
 */
import { afterEach, expect, it, vi } from 'vitest';
import type { LayoutPresetPart } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { SavePreview } from '../src/layout-presets-ui/save-dialog.ts';
import { chooseLookToSave } from '../src/layout-presets-ui/save-look.ts';

const dialog = vi.hoisted(() => ({
  ask: vi.fn<(input: { preview(parts: LayoutPresetPart[]): SavePreview }) => Promise<null>>(),
}));
vi.mock('../src/layout-presets-ui/save-dialog.ts', () => ({ askSaveLayoutPreset: dialog.ask }));
vi.mock('../src/assets/asset-catalogue.ts', async (original) => ({
  ...(await original<object>()),
  refreshAssets: async () => [],
}));

afterEach(() => dialog.ask.mockReset());

it('names the cards kept at 60 s while their part is chosen', async () => {
  let told: (string | null)[] = [];
  dialog.ask.mockImplementation(async ({ preview }) => {
    told = [preview(['timeline']).shortened, preview(['cursor']).shortened];
    return null;
  });
  const now = { timeline: structuredClone(DEFAULT_TIMELINE_RULES) };
  const input = { now, appVersion: '1.0.0', replaces: () => false };
  await chooseLookToSave({ ...input, shortened: ['beatmapCard', 'results'] });
  expect(told).toEqual([
    'Kept at 60 s, the longest a layout preset can have a card: Beatmap card, Results.',
    null,
  ]);
  await chooseLookToSave({ ...input, shortened: [] });
  expect(told).toEqual([null, null]);
});
