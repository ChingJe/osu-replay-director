/**
 * A change that reaches the inspector while one of its fields has the focus is drawn once the field
 * is left: the real inspector on a stand-in page, with a clip panel of one number field.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayoutRect } from '@ord/core';
import { onePlay, playfieldClipsOf } from '@ord/core/edit';
import type { InspectorConfig } from '../src/studio/panel/inspector.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import type { WebsiteHint } from '../src/project/website-hint.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: (ctx: PanelContext) => {
    const field = document.createElement('input');
    const width = document.createElement('p');
    width.textContent = `width ${ctx.boxes.get('playfield')?.width ?? 'none'}`;
    const line = ctx.websiteLine('clips', () => []);
    return [...(line === null ? [] : [line]), field, width];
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

function shownInspector(website: object, playhead: () => number) {
  const state = newState(wholeProject(), FAILED);
  state.selectClip(playfieldClipsOf(state.timeline)[0]!.id);
  const boxes = new Map<string, LayoutRect>();
  const none: readonly unknown[] = [];
  const inspector = new Inspector({
    state,
    seed: () => ({}),
    facts: () => onePlay(FAILED),
    frameMs: () => 10,
    replayMods: () => [],
    drawnMods: () => [],
    playNames: () => [],
    newRow: () => null,
    boardsVersion: () => 0,
    rowSelection: { subscribe: () => () => undefined, rowsFor: () => none },
    rowPictures: () => ({}),
    boxes: () => boxes,
    secondSceneData: () => null,
    sceneData: () => null,
    scenesLoad: () => null,
    undrawnOf: () => undefined,
    playhead,
    keys: () => ({ selection: null }),
    website,
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  } as unknown as InspectorConfig);
  const root = inspector.element as unknown as FakeElement;
  FakeElement.body.append(root);
  inspector.update();
  const field = () => allOf(root, 'input')[0]!;
  const leave = (): void => {
    field().dispatch('focusout');
    FakeElement.focused = null;
    vi.runAllTimers();
  };
  return { inspector, root, boxes, field, leave };
}

describe('a box that is measured while a field has the focus', () => {
  it('is shown once the field is left, though nothing else changes', () => {
    const website = { version: 0, hint: () => null };
    const { inspector, root, boxes, field, leave } = shownInspector(website, () => 0);
    const shown = () => allOf(root, 'p')[0]!.textContent;
    field().focus();
    boxes.set('playfield', { x: 0, y: 0, width: 300, height: 100 });
    inspector.update();
    expect(shown()).toBe('width none');
    leave();
    expect(shown()).toBe('width 300');
  });
});

describe('a line about the website’s data that changes while a field has the focus', () => {
  it('stays while the panel is drawn again, and is drawn once the field is left', () => {
    let hint: WebsiteHint = { text: 'before', tip: 'why', action: null };
    let at = 0;
    const website = { version: 0, hint: () => hint };
    const { inspector, root, field, leave } = shownInspector(website, () => at);
    const line = () => root.querySelector('[data-website]')!.textContent;
    field().focus();
    hint = { ...hint, text: 'after' };
    // The playhead moved: the panel is drawn again, typed in or not.
    at = 100;
    inspector.update();
    expect(line()).toBe('before');
    leave();
    expect(line()).toBe('after');
  });
});

describe('an answer of the website', () => {
  it('draws the panel again only when a line would say something else', () => {
    let hint: WebsiteHint = { text: 'before', tip: 'why', action: null };
    const website = { version: 0, retrying: false, hint: () => hint };
    const { inspector, root, field } = shownInspector(website, () => 0);
    const first = field();
    website.version++;
    hint = { ...hint };
    inspector.update();
    expect(field()).toBe(first);

    website.version++;
    hint = { ...hint, text: 'after' };
    inspector.update();
    expect(field()).not.toBe(first);
    expect(root.querySelector('[data-website]')!.textContent).toBe('after');

    const second = field();
    inspector.update();
    expect(field()).toBe(second);
    website.retrying = true;
    inspector.update();
    expect(field()).not.toBe(second);
  });
});
