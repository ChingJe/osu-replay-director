/**
 * A change that reaches the inspector while one of its fields has the focus is drawn once the field
 * is left: the real inspector on a stand-in page, with a clip panel of one number field.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayoutRect } from '@ord/core';
import { playfieldClipsOf } from '@ord/core/edit';
import type { InspectorConfig } from '../src/studio/panel/inspector.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: (ctx: PanelContext) => {
    const field = document.createElement('input');
    const width = document.createElement('p');
    width.textContent = `width ${ctx.boxes.get('playfield')?.width ?? 'none'}`;
    return [field, width];
  },
}));

const { Inspector } = await import('../src/studio/panel/inspector.ts');

/** `instanceof` by the tag of a stand-in element. */
const tagged = (tag: string) => ({
  [Symbol.hasInstance]: (value: unknown): boolean => (value as FakeElement | null)?.tagName === tag,
});

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  const create = document.createElement;
  document.createElement = ((tag: string) =>
    Object.assign(create(tag), { value: '', defaultValue: '' })) as never;
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('HTMLInputElement', tagged('INPUT'));
  vi.stubGlobal('HTMLTextAreaElement', tagged('TEXTAREA'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a box that is measured while a field has the focus', () => {
  it('is shown once the field is left, though nothing else changes', () => {
    const state = newState(wholeProject(), FAILED);
    state.selectClip(playfieldClipsOf(state.timeline)[0]!.id);
    const boxes = new Map<string, LayoutRect>();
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
      boxes: () => boxes,
      sceneData: () => null,
      playhead: () => 0,
      keys: () => ({ selection: null }),
      website: { version: 0, hint: () => null, videoNeeds: () => ({ boards: [] }) },
    } as unknown as InspectorConfig);
    const root = inspector.element as unknown as FakeElement;
    FakeElement.body.append(root);
    inspector.update();
    const shown = () => allOf(root, 'p')[0]!.textContent;
    const field = allOf(root, 'input')[0]!;
    field.focus();
    boxes.set('playfield', { x: 0, y: 0, width: 300, height: 100 });
    inspector.update();
    expect(shown()).toBe('width none');
    field.dispatch('focusout');
    FakeElement.focused = null;
    vi.runAllTimers();
    expect(shown()).toBe('width 300');
  });
});
