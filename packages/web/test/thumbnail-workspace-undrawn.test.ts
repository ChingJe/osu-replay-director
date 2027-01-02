/** The thumbnail workspace's Style section tells of a style that could not be drawn as soon as it fails. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FrameLimitError } from '@ord/core';
import { leaveHalfDone } from '../src/project/half-done.ts';
import { problem } from '../src/studio/panel/parts.ts';
import type { ThumbnailStyleRows } from '../src/thumbnail/style-input.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

vi.mock('../src/render/pack/still-pack.ts', () => ({
  stillPack: () => ({
    picture: () => Promise.reject(new FrameLimitError('too many nodes')),
    failureOf: () => null,
  }),
}));
vi.mock('../src/thumbnail/fonts.ts', () => ({ loadThumbnailFonts: () => Promise.resolve() }));
vi.mock('../src/thumbnail/canvas-view.ts', () => ({
  ThumbnailCanvas: class {
    readonly element = document.createElement('div');
    readonly zoom = 1;
    draw(): void {}
    fit(): void {}
    setZones(): void {}
    setExportPreview(): void {}
    dispose(): void {}
  },
}));
vi.mock('../src/thumbnail/library-column.ts', () => ({
  STYLE_LAYER: 'style',
  LibraryColumn: class {
    readonly element = document.createElement('div');
    update(): void {}
    redrawStyles(): void {}
  },
}));

const { ThumbnailWorkspace } = await import('../src/thumbnail/thumbnail-workspace.ts');
const { resolvedStyle, styleBitmap, thumbnailPackOf } =
  await import('../src/thumbnail/style-layer.ts');

const ROWS: ThumbnailStyleRows = {
  picker: () => document.createElement('div'),
  theme: () => document.createElement('div'),
  details: (input) => (input.undrawn === null ? [] : [problem(input.undrawn)]),
  board: () => [],
};

beforeEach(() => {
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  leaveHalfDone();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the Style section of the thumbnail workspace', () => {
  it('shows why its style is not drawn once a picture of it fails', async () => {
    const state = newState(wholeProject());
    const workspace = new ThumbnailWorkspace({
      state,
      styleRows: ROWS,
      replayMods: () => [],
      projectData: () => new Promise(() => {}),
      retry: () => {},
      save: async () => null,
      layoutPresets: {} as never,
      pictures: () => [],
      toast: () => {},
      website: { version: 0, hint: () => null } as never,
    });
    document.body.append(workspace.element as never);
    workspace.update();
    const panel = workspace.element.querySelector('[data-thumb="panel"]')!;
    expect(panel.querySelector('.studio-problem')).toBeNull();
    const { styleId } = resolvedStyle({ design: state.project.thumbnail });
    const pack = thumbnailPackOf(styleId)!;
    await styleBitmap({ pack, size: { width: 1280, height: 720 } } as never, () => true);
    expect(panel.querySelector('.studio-problem')?.textContent).toBe(
      'Not drawn: this style draws too much in one frame.',
    );
    workspace.destroy();
  });
});
