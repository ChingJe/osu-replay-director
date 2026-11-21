/**
 * Every scene style the application has a miniature in the studio's style picker (one without
 * would show an empty frame).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PACKS, BUILTIN_STYLES, SCENE_KINDS } from '@ord/core';
import { sceneStyleThumb } from '../src/studio/thumbs.ts';

/** Just enough of an element for the thumbnails to be built. */
class FakeElement {
  className = '';
  textContent = '';
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  append(child: FakeElement): void {
    this.children.push(child);
  }
}

beforeEach(() => vi.stubGlobal('document', { createElement: () => new FakeElement() }));
afterEach(() => vi.unstubAllGlobals());

describe('the scene styles’ thumbnails', () => {
  it('draw every scene style registered that is not a pack (a pack’s tile is its card, drawn by the pack)', () => {
    const packs = new Set(BUILTIN_PACKS.map((pack) => pack.manifest.id));
    const ids = SCENE_KINDS.flatMap((kind) =>
      BUILTIN_STYLES.stylesOf(kind)
        .map((style) => style.id)
        .filter((id) => !packs.has(id)),
    );
    expect(ids.length).toBeGreaterThanOrEqual(2);
    for (const id of ids) {
      const thumb = sceneStyleThumb(id) as unknown as FakeElement;
      expect(thumb.children.length, id).toBeGreaterThan(0);
      const look = thumb.attributes.get('data-look');
      expect(look, id).toBe(/\.(compact|showcase)$/.test(id) ? 'flat' : 'glass');
    }
  });
});
