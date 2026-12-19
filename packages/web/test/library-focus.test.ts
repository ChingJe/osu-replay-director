/**
 * The focus in the studio's library when the panel is drawn again (`update`, as whenever the
 * project changes): a tab, a section's fold button and a row of the Elements tab have it again in
 * the control drawn in their place, and a focus outside the panel stays where it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryConfig } from '../src/studio/library/library-panel.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newTimeline } from './project-fixtures.ts';

// The Media and Layouts tabs are not shown here: what they read and listen to stays out.
vi.mock('../src/studio/media/media-tab.ts', () => ({
  MediaTab: class {
    start(): void {}
    destroy(): void {}
    render(): HTMLElement[] {
      return [];
    }
  },
}));
vi.mock('../src/studio/layout-presets/layouts-tab.ts', () => ({
  LayoutsTab: class {
    static isLayoutPresetFile(): boolean {
      return false;
    }
    render(): HTMLElement[] {
      return [];
    }
    dispose(): void {}
  },
}));

const { LibraryPanel } = await import('../src/studio/library/library-panel.ts');

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { addEventListener: () => {}, setTimeout, clearTimeout });
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** The library on its Elements tab, in the page. */
function library(): { panel: InstanceType<typeof LibraryPanel>; root: FakeElement } {
  const config = {
    state: { timeline: newTimeline() },
    bins: { isOpen: () => true, setOpen: () => {} },
  } as unknown as LibraryConfig;
  const panel = new LibraryPanel(config);
  const root = panel.element as unknown as FakeElement;
  FakeElement.body.append(root);
  panel.update();
  return { panel, root };
}

const one = (root: FakeElement, selector: string): FakeElement => allOf(root, selector)[0]!;

const TAB = '[data-tab="media"]';
const FOLD = '[data-bin-fold="elements-hidden"]';
const ROW = '[data-add-custom="text"]';

describe('the focus in the library when it is drawn again', () => {
  it('stays on a section’s fold button', () => {
    const { panel, root } = library();
    const before = one(root, FOLD);
    before.focus();
    panel.update();
    expect(one(root, FOLD)).not.toBe(before);
    expect(FakeElement.focused).toBe(one(root, FOLD));
  });

  it('stays on a tab', () => {
    const { panel, root } = library();
    const before = one(root, TAB);
    before.focus();
    panel.update();
    expect(one(root, TAB)).not.toBe(before);
    expect(FakeElement.focused).toBe(one(root, TAB));
  });

  it('stays on a row of the Elements tab', () => {
    const { panel, root } = library();
    const before = one(root, ROW);
    before.focus();
    panel.update();
    expect(one(root, ROW)).not.toBe(before);
    expect(FakeElement.focused).toBe(one(root, ROW));
  });

  it('stays outside the panel when it was there', () => {
    const { panel } = library();
    const outside = new FakeElement('button');
    FakeElement.body.append(outside);
    outside.focus();
    panel.update();
    expect(FakeElement.focused).toBe(outside);
  });
});
