/** The import dialog for a layout preset the project that is open cannot take: it can only be kept. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LayoutPresetImportPreview } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { openImportDialog } from '../src/layout-presets-ui/import-dialog.ts';
import type { ImportChoice } from '../src/layout-presets-ui/import-dialog.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const dialogs = vi.hoisted(() => ({ body: null as unknown, footer: null as unknown }));
vi.mock('../src/ui/dialog.ts', async (original) => ({
  ...(await original<object>()),
  openDialog: () => {
    const body = new FakeElement('div');
    const footer = new FakeElement('div');
    Object.assign(dialogs, { body, footer });
    return { body, footer, close: () => {} };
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
  // The fake element keeps a field's value and tick as the attributes it was made with.
  Object.defineProperties(FakeElement.prototype, {
    value: {
      configurable: true,
      get(this: FakeElement) {
        return this.getAttribute('value') ?? '';
      },
    },
    checked: {
      configurable: true,
      get(this: FakeElement) {
        return this.getAttribute('checked') !== null;
      },
    },
  });
});
afterEach(() => {
  for (const key of ['value', 'checked']) Reflect.deleteProperty(FakeElement.prototype, key);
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

it('keeps no second one of a name that a layout preset of the other shape has', () => {
  const taken = PREVIEW.layoutPreset.manifest.name;
  const refusal = (name: string) => (name === taken ? 'Choose another name.' : null);
  openImportDialog(PREVIEW, async () => {}, null, refusal);
  const body = dialogs.body as FakeElement;
  const field = (name: string) => allOf(body, `[data-field="${name}"]`)[0]!;
  const note = field('import-name-refused');
  const go = allOf(dialogs.footer as FakeElement, '[data-action="confirm"]')[0]!;
  expect([note.hidden, note.textContent, go.disabled]).toEqual([
    false,
    'Choose another name.',
    true,
  ]);
  field('import-name').setAttribute('value', 'Free');
  field('import-name').dispatch('input');
  expect([note.hidden, go.disabled]).toEqual([true, false]);
});
