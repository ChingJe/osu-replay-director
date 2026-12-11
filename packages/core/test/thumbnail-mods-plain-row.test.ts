/**
 * A play with four or five mods whose row fits is drawn the same in the row that shrinks to its
 * room as it was in the plain row: every plate and every text of the two forms has the same box
 * (the plain form is the manifest with its `visible` rules patched to show it for any count).
 */
import { describe, expect, it } from 'vitest';
import { corners, compose, IDENTITY, own } from '../../../test-support/frame-affine.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import { find, thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { WEBSITE_VALUES, played } from './thumbnail-states.ts';

const SETS = [THUMBNAIL_ARC, THUMBNAIL_BLOCK, THUMBNAIL_HAIRLINE, THUMBNAIL_ARCADE];

/** `set` with its mods row always in the plain form. */
function plain(set: StylePackManifest): StylePackManifest {
  const patch = (nodes: StyleNode[]): StyleNode[] =>
    nodes.map((node) => {
      if (node.id === 'mods') return { ...node, visible: 'play.hasModIcons != true' } as StyleNode;
      if (node.id === 'mods-fit') return { ...node, visible: 'false' } as StyleNode;
      return node;
    });
  return { ...set, root: patch(set.root) };
}

/** Every box of the plates (`mod*` groups) and texts of the row, in the thumbnail's pixels, as numbers. */
function boxes(nodes: readonly FrameNode[]): string[] {
  const out: string[] = [];
  const walk = (list: readonly FrameNode[], map = IDENTITY): void => {
    for (const node of list) {
      const here = compose(map, own(node));
      if (node.id !== null && /^mod(-badge)?(-lean|-text)?$/.test(node.id)) {
        const box = corners(here, [
          [0, 0],
          [node.width, 0],
          [node.width, node.height],
          [0, node.height],
        ]);
        const text = node.type === 'text' ? (node as TextFrame).text : '';
        out.push(
          `${node.id.replace('mod-badge', 'mod')}|${text}|${box.map((n) => n.toFixed(3)).join(',')}`,
        );
      }
      if (node.type === 'group') walk(node.children, here);
    }
  };
  walk(nodes);
  return out;
}

describe.each(SETS.map((set) => [set.id, set] as const))('%s mods row', (_id, set) => {
  it.each(['HDDTHRFL', 'HDDTHRFLSD', 'DT(1.37x)HRFLHD'])(
    'draws %s as the plain row did',
    (mods) => {
      const facts = played(0, 0, { ...WEBSITE_VALUES, mods });
      const was = thumbnailFrame(plain(set), {}, facts);
      const now = thumbnailFrame(set, {}, facts);
      // The patch really shows the plain form, and the real manifest the other one.
      expect(find(was, 'mods')).toBeDefined();
      expect(find(now, 'mods')).toBeUndefined();
      expect(find(now, 'mods-fit')).toBeDefined();
      const before = boxes(was);
      expect(before.length).toBeGreaterThan(0);
      expect(boxes(now)).toEqual(before);
    },
  );
});
