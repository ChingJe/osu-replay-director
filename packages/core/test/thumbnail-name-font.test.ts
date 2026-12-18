/**
 * The player's name on a thumbnail is placed by the vertical offset of the font it is drawn in,
 * in every look: the font the node names and the font its `y` expression asks the theme about are
 * the same one.
 */
import { describe, expect, it } from 'vitest';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';

/** Every object in `value` (at any depth) that is a text node with the id `id`. */
function textNodes(value: unknown, id: string): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap((item) => textNodes(item, id));
  if (typeof value !== 'object' || value === null) return [];
  const node = value as Record<string, unknown>;
  return [
    ...(node.type === 'text' && node.id === id ? [node] : []),
    ...Object.values(node).flatMap((child) => textNodes(child, id)),
  ];
}

describe.each(LOOK_IDS)('the name of the %s thumbnail', (look) => {
  it('is placed by the vertical offset of the font it is drawn in', () => {
    const [name, ...others] = textNodes(THUMBNAIL_BY_LOOK[look], 'name');
    expect(name).toBeDefined();
    expect(others).toEqual([]);
    const role = /^theme\.(display|body|numbers)$/.exec(String(name?.font))?.[1];
    expect(role).toBeDefined();
    expect(String(name?.y)).toContain(`theme.${role}Font`);
    for (const other of ['display', 'body', 'numbers'].filter((r) => r !== role)) {
      expect(String(name?.y)).not.toContain(`theme.${other}Font`);
    }
  });
});
