import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { askSaveLayoutPreset } from '../src/layout-presets-ui/save-dialog.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const dialogs = vi.hoisted(() => ({ body: null as unknown, footer: null as unknown }));
vi.mock('../src/ui/dialog.ts', async (original) => ({
  ...(await original<object>()),
  openDialog: () => {
    dialogs.body = new FakeElement('div');
    dialogs.footer = new FakeElement('div');
    return { body: dialogs.body, footer: dialogs.footer, close: () => {} };
  },
}));

// What the fake elements lack of a text field and a ticked box.
const FIELD = { value: '', checked: true };

beforeEach(() => {
  installFakeDom();
  for (const [key, value] of Object.entries(FIELD)) {
    Object.defineProperty(FakeElement.prototype, key, {
      value,
      writable: true,
      configurable: true,
    });
  }
});
afterEach(() => {
  for (const key of Object.keys(FIELD)) Reflect.deleteProperty(FakeElement.prototype, key);
  vi.unstubAllGlobals();
});

const PREVIEW = { problem: null, tracks: 1, clips: 1, files: [], shortened: null };

it('offers to replace a layout preset of the name, but not one it may not write over', () => {
  void askSaveLayoutPreset({
    draft: sampleLayoutPreset(),
    replaces: (name) => name === 'Mine',
    refusal: (name) => (name === 'Tall' ? 'Choose another name.' : null),
    preview: () => PREVIEW,
  });
  const [body, footer] = [dialogs.body as FakeElement, dialogs.footer as FakeElement];
  const field = allOf(body, '[data-field="layout-preset-name"]')[0]!;
  const save = allOf(footer, '[data-action="confirm"]')[0]!;
  const notes = ['replace', 'refused'].map((n) => allOf(body, `[data-save-note="${n}"]`)[0]!);
  const type = (value: string) => {
    Object.assign(field, { value });
    field.dispatch('input');
    const told = notes.filter((note) => !note.hidden).map((note) => note.textContent);
    return [save.textContent, save.disabled, ...told];
  };
  expect(type('Free')).toEqual(['Save', false]);
  expect(type('Mine')).toEqual(['Replace', false, '“Mine” exists. Saving replaces it.']);
  expect(type('Tall')).toEqual(['Save', true, 'Choose another name.']);
});
