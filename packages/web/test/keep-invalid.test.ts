/**
 * The mark of a refused entry stays on its field while the inspector is drawn again for the same
 * selection: the real inspector on a stand-in page, with a clip panel of one of the text fields.
 */
import { onePlay } from '@ord/core/edit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InspectorConfig } from '../src/studio/panel/inspector.ts';
import { valueTextControl } from '../src/studio/panel/own-value-rows.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

/** The number the panel's second field has of its own, as it is written; empty for none. */
let typed = '';
/** What an empty field follows, shown as its placeholder. */
let hint = '12';
/** Whether the fields are turned off, as a style that does not draw their value does. */
let off = false;
/** The rows picked in the list. */
let picked: readonly string[] = [];
/** Whether the fields are in the Rows section, which is drawn again alone when the boards change. */
let inRows = false;
let boardsVersion = 0;

function textField(name: string, value: string): HTMLElement {
  const control = valueTextControl<number>({
    name,
    label: name,
    typed: value,
    mixed: false,
    hint,
    maxLength: 8,
    number: true,
    parse: (text) => (/^\d+$/.test(text) ? Number(text) : undefined),
    write: (written) => {
      typed = String(written);
    },
    reset: () => {
      typed = '';
    },
  });
  const input = (control as unknown as FakeElement).children[0]!;
  Object.assign(input, { value, defaultValue: value, disabled: off });
  return control;
}

const fields = (): HTMLElement[] => [textField('other', typed), textField('rank', typed)];

vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: () => {
    if (!inRows) return fields();
    const host = document.createElement('div');
    host.className = 'rows-host';
    host.append(...fields());
    return [host];
  },
}));

vi.mock('../src/studio/panel/board-rows.ts', () => ({
  ROWS_HOST: 'rows-host',
  drawRows: () => fields(),
  listedBoardKey: () => null,
}));

const { Inspector } = await import('../src/studio/panel/inspector.ts');

type Field = FakeElement & { value: string };

/** `instanceof` by the tag of a stand-in element. */
const tagged = (tag: string) => ({
  [Symbol.hasInstance]: (value: unknown): boolean => (value as FakeElement | null)?.tagName === tag,
});

beforeEach(() => {
  typed = '';
  hint = '12';
  off = false;
  picked = [];
  inRows = false;
  boardsVersion = 0;
  installFakeDom();
  vi.stubGlobal('HTMLInputElement', tagged('INPUT'));
  vi.stubGlobal('HTMLTextAreaElement', tagged('TEXTAREA'));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function shownInspector() {
  const state = newState(wholeProject(), FAILED);
  const clips = state.timeline.video.flatMap((track) => track.clips.map((clip) => clip.id));
  state.selectClip(clips[0]!);
  const inspector = new Inspector({
    state,
    seed: () => ({}),
    facts: () => onePlay(FAILED),
    frameMs: () => 10,
    replayMods: () => [],
    drawnMods: () => [],
    playNames: () => [],
    newRow: () => null,
    boardsVersion: () => boardsVersion,
    rowSelection: {
      subscribe: () => () => undefined,
      rowsFor: () => picked,
      goesTo: () => null,
    },
    rowPictures: () => ({}),
    boxes: () => new Map(),
    secondSceneData: () => null,
    sceneData: () => null,
    scenesLoad: () => null,
    undrawnOf: () => undefined,
    playhead: () => 0,
    keys: () => ({ selection: null }),
    website: { version: 0, hint: () => null },
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  } as unknown as InspectorConfig);
  const root = inspector.element as unknown as FakeElement;
  FakeElement.body.append(root);
  inspector.update();
  const field = () => allOf(root, '[data-field="rank"]')[0] as Field;
  const other = () => allOf(root, '[data-field="other"]')[0] as Field;
  const type = (text: string): void => {
    field().value = text;
    field().dispatch('input');
  };
  // Enter commits and then leaves the field, which commits again.
  const enter = (text: string): void => {
    type(text);
    field().dispatch('keydown', { key: 'Enter' });
    field().dispatch('blur');
  };
  const marked = () => field().getAttribute('aria-invalid') === 'true';
  return { inspector, state, clips, field, other, type, enter, marked };
}

describe('a field whose entry was refused', () => {
  it('is still marked when the panel is drawn again', () => {
    const { inspector, field, enter, marked } = shownInspector();
    enter('abc');
    expect(marked()).toBe(true);
    const before = field();
    inspector.redraw();
    expect(field()).not.toBe(before);
    expect(marked()).toBe(true);
    inspector.redraw();
    expect(marked()).toBe(true);
  });

  it('is the only one marked in the panel drawn again', () => {
    const { inspector, other, enter, marked } = shownInspector();
    enter('abc');
    inspector.redraw();
    expect(marked()).toBe(true);
    expect(other().getAttribute('aria-invalid')).toBeNull();
  });

  it('is still marked when the Rows section alone is drawn again', () => {
    inRows = true;
    const { inspector, field, enter, marked } = shownInspector();
    enter('abc');
    const before = field();
    boardsVersion++;
    inspector.update();
    expect(field()).not.toBe(before);
    expect(marked()).toBe(true);
  });

  it('is not marked once what it follows while empty is another', () => {
    const { inspector, enter, marked } = shownInspector();
    enter('abc');
    hint = '34';
    inspector.redraw();
    expect(marked()).toBe(false);
  });

  it('is still marked with a number of its own when what it would follow is another', () => {
    typed = '7';
    const { inspector, field, enter, marked } = shownInspector();
    enter('abc');
    hint = '34';
    inspector.redraw();
    expect(field().value).toBe('7');
    expect(marked()).toBe(true);
  });

  it('is not marked once it is turned off', () => {
    const { inspector, enter, marked } = shownInspector();
    enter('abc');
    off = true;
    inspector.redraw();
    expect(marked()).toBe(false);
  });

  it('is not marked once other rows are picked', () => {
    picked = ['one'];
    const { inspector, enter, marked } = shownInspector();
    enter('abc');
    picked = ['two'];
    inspector.update();
    expect(marked()).toBe(false);
  });

  it('loses its mark as soon as it is typed in again', () => {
    const { type, enter, marked } = shownInspector();
    enter('abc');
    type('1');
    expect(marked()).toBe(false);
  });

  it('is not marked after the value it had is typed again', () => {
    typed = '5';
    const { inspector, enter, marked } = shownInspector();
    enter('abc');
    enter('5');
    inspector.redraw();
    expect(marked()).toBe(false);
  });

  it('is not marked once another clip is selected', () => {
    const { inspector, state, clips, enter, marked } = shownInspector();
    enter('abc');
    expect(clips[1]).toBeDefined();
    state.selectClip(clips[1]!);
    inspector.update();
    expect(marked()).toBe(false);
  });

  it('is not marked once its value is another', () => {
    typed = '5';
    const { inspector, enter, marked } = shownInspector();
    enter('abc');
    expect(marked()).toBe(true);
    typed = '7';
    inspector.redraw();
    expect(marked()).toBe(false);
  });

  it.each(['34', ''])('is not marked after the entry %j was taken', (entry) => {
    typed = '5';
    const { inspector, field, enter, marked } = shownInspector();
    enter('abc');
    enter(entry);
    expect(typed).toBe(entry);
    // As the field on the page shows the value written.
    field().value = typed;
    inspector.redraw();
    expect(marked()).toBe(false);
  });
});
