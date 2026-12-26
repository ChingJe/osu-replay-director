// The drawing of a pack: a text without a colour of its own is marked as the theme's text, and
// a failure is that of the last frame only.
import { describe, expect, it, vi } from 'vitest';
import { BUILTIN_THEMES, validateStylePack, withThemeItem } from '@ord/core';
import type { ComponentTheme, FrameNode } from '@ord/core';
import { PackRenderer } from '../src/render/pack/pack-renderer.ts';

vi.mock('../src/render/pack/pack-view.ts', () => ({
  PackView: class {
    readonly display = new (class {})();
    update(): void {}
    clear(): void {}
    destroy(): void {}
  },
}));
vi.mock('../src/render/pack/pack-resources.ts', () => ({
  packResources: () => ({
    loaded: true,
    ready: Promise.resolve(),
    images: new Map(),
    acquire: () => {},
    release: () => {},
  }),
}));
vi.mock('../src/render/pack/pack-text.ts', async () => {
  const measurer = await import('../../core/src/style-packs/run/estimated-measurer.ts');
  return {
    PackTextMeasurer: class {
      readonly measure = measurer.ESTIMATED_MEASURER.measure;
    },
  };
});
vi.mock('pixi.js', () => ({
  Container: class {
    addChild(): void {}
    destroy(): void {}
  },
}));

const result = validateStylePack(
  {
    format: 'osu-replay-director/style',
    formatVersion: 5,
    id: 'test:score.plain',
    type: 'score',
    name: 'Plain',
    version: '1.0.0',
    author: 'Someone',
    license: 'MIT',
    box: { width: 240, height: 80, resize: 'scale' },
    place: { x: 10, y: 10 },
    root: [{ type: 'text', text: 'x', x: 0, y: 40, size: 20 }],
  },
  ['style.json'],
);

function rendererOf(theme: ComponentTheme): PackRenderer {
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n'));
  return new PackRenderer({
    pack: { manifest: result.pack.manifest } as never,
    options: {},
    theme,
    pictures: () => null,
    onReady: () => {},
  });
}

function drawn(theme: ComponentTheme): readonly FrameNode[] {
  const renderer = rendererOf(theme);
  renderer.frame(() => {}, 0);
  return renderer.nodes;
}

describe('the outline of a text without a colour of its own', () => {
  it('is that of the group of the theme’s text', () => {
    const theme = withThemeItem(BUILTIN_THEMES.arc, 'textOutline.text', 0.1);
    expect(drawn(theme)[0]).toMatchObject({ outline: { width: 2 } });
  });
});

describe('a frame that draws after one that failed', () => {
  it('has no failure', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = rendererOf(BUILTIN_THEMES.arc);
    renderer.frame(() => {
      throw new Error('boom');
    }, 0);
    expect(renderer.failure).toMatchObject({ reason: 'this style could not be drawn' });
    renderer.frame(() => {}, 0);
    expect(renderer.failure).toBeNull();
  });
});
