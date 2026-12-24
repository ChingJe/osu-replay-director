/**
 * The mark of a refused entry stays on its field while the inspector is drawn again for the same
 * selection: the real inspector on a stand-in page, with a clip panel of one of the text fields.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InspectorConfig } from '../src/studio/panel/inspector.ts';
import { valueTextControl } from '../src/studio/panel/own-value-rows.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

/** The number the panel's field has of its own, as it is written; empty for none. */
let typed = '';

vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: () => {
    const control = valueTextControl<number>({
      name: 'rank',
      label: 'Rank',
      typed,
      mixed: false,
      hint: '12',
      maxLength: 8,
      number: true,
      parse: (text) => (/^\d+$/.test(text) ? Number(text) : undefined),
      write: (value) => {
        typed = String(value);
      },
      reset: () => {
        typed = '';
      },
    });
    const input = (control as unknown as FakeElement).children[0]!;
    Object.assign(input, { value: typed, defaultValue: typed });
    return [control];
  },
}));

const { Inspector } = await import('../src/studio/panel/inspector.ts');

type Field = FakeElement & { value: string };

/** `instanceof` by the tag of a stand-in element. */
const tagged = (tag: string) => ({
  [Symbol.hasInstance]: (value: unknown): boolean => (value as FakeElement | null)?.tagName === tag,
});

beforeEach(() => {
  typed = '';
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
  const none: readonly unknown[] = [];
  const inspector = new Inspector({
    state,
    seed: () => ({}),
    facts: () => FAILED,
    frameMs: () => 10,
    replayMods: () => [],
    drawnMods: () => [],
    newRow: () => null,
    boardsVersion: () => 0,
    rowSelection: { subscribe: () => () => undefined, rowsFor: () => none },
    rowPictures: () => ({}),
    boxes: () => new Map(),
    sceneData: () => null,
    playhead: () => 0,
    keys: () => ({ selection: null }),
    website: { version: 0, hint: () => null },
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  } as unknown as InspectorConfig);
  const root = inspector.element as unknown as FakeElement;
  FakeElement.body.append(root);
  inspector.update();
  const field = () => allOf(root, 'input')[0] as Field;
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
  return { inspector, state, clips, field, type, enter, marked };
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
