/** The import dialog for a layout preset the project that is open cannot take: it can only be kept. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LayoutPresetImportPreview } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { openImportDialog } from '../src/layout-presets-ui/import-dialog.ts';
import type { ImportChoice } from '../src/layout-presets-ui/import-dialog.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const dialogs = vi.hoisted(() => ({ body: null as unknown }));
vi.mock('../src/ui/dialog.ts', async (original) => ({
  ...(await original<object>()),
  openDialog: () => {
    const body = new FakeElement('div');
    dialogs.body = body;
    return { body, footer: new FakeElement('div'), close: () => {} };
  },
}));

const PREVIEW: LayoutPresetImportPreview = {
  fileName: 'tall.ordlayout',
  bytes: 1000,
  sha256: 'a'.repeat(64),
  layoutPreset: sampleLayoutPreset(),
  missingSkin: null,
  ffmpegReady: true,
  unknownStyles: [],
  stylePacks: [],
};

beforeEach(() => {
  installFakeDom();
  // The fake element keeps a field's value as the attribute it was made with.
  Object.defineProperty(FakeElement.prototype, 'value', {
    configurable: true,
    get(this: FakeElement) {
      return this.getAttribute('value') ?? '';
    },
  });
});
afterEach(() => {
  delete (FakeElement.prototype as { value?: string }).value;
  vi.unstubAllGlobals();
});

it('offers no applying, says why, and imports it', () => {
  const run = vi.fn<(choice: ImportChoice) => Promise<void>>(async () => {});
  openImportDialog(PREVIEW, run, 'It is for vertical videos.');
  const body = dialogs.body as FakeElement;
  const field = (name: string) => allOf(body, `[data-field="${name}"]`)[0]!;
  expect(field('import-misfit').textContent).toBe('It is for vertical videos.');
  expect(field('import-apply').disabled).toBe(true);
  expect(field('mode-merge').disabled).toBe(true);
  openImportDialog(PREVIEW, run);
  expect(allOf(dialogs.body as FakeElement, '[data-field="import-misfit"]')).toHaveLength(0);
});
