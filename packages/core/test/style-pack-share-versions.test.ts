/**
 * A share read as pixels ("100% - 8", a share as a polygon point) is refused from format version 3
 * on. A pack written for an earlier version was accepted when it was installed and is checked again
 * at every load, so it keeps loading and drawing as it did, and the check only warns of it.
 */
import { describe, expect, it } from 'vitest';
import { singlePreviewStyle } from '../src/style-folders/preview-styles.ts';
import { styleWarnings } from '../src/style-folders/style-warnings.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const rect = (props: Record<string, unknown>) => ({
  type: 'rect',
  id: 'bar',
  width: 10,
  height: 10,
  fill: '#ffffff',
  ...props,
});
const polygon = (x: unknown) => ({
  type: 'polygon',
  id: 'tick',
  points: [
    [0, 0],
    [x, 10],
  ],
  close: 'none',
  stroke: { width: 2, colour: '#ffffff' },
});

/** The forms that are refused from version 3 on, each with what it draws (the same, in pixels). */
const FORMS = [
  { name: 'a share in a sum', node: rect({ x: '100% - 8' }), same: rect({ x: -7 }) },
  { name: 'a share as a polygon point', node: polygon('100%'), same: polygon(1) },
] as const;

const packAt = (formatVersion: number, node: unknown) => ({
  ...minimalPack(),
  formatVersion,
  root: [node],
});

describe('a share read as pixels, by the version of the pack', () => {
  it.each(FORMS)('keeps $name working in a version 2 pack, drawn as it always was', (form) => {
    const result = validateStylePack(packAt(2, form.node), ['style.json']);
    expect(result.ok).toBe(true);
    const same = validateStylePack(packAt(2, form.same), ['style.json']);
    if (!result.ok || !same.ok) throw new Error('not sound');
    expect(frameOf(result.pack.manifest)).toEqual(frameOf(same.pack.manifest));
  });

  it.each(FORMS)('refuses $name in a version 3 pack', (form) => {
    const result = validateStylePack(packAt(3, form.node), ['style.json']);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map(formatStylePackError).join('\n')).toContain('uses "100%"');
  });

  it.each(FORMS)('warns of $name in a version 2 pack, and says how to make it an error', (form) => {
    const result = validateStylePack(packAt(2, form.node), ['style.json']);
    if (!result.ok) throw new Error('not sound');
    const input = singlePreviewStyle({
      manifest: result.pack.manifest,
      needs: [],
      sha256: '0'.repeat(64),
    });
    // The shape a share put outside the box is a finding of its own.
    const messages = styleWarnings(input)
      .map((warning) => warning.message)
      .filter((message) => message.startsWith('uses'));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('uses "100%"');
    expect(messages[0]).toContain(
      'This pack says formatVersion 2, so it is drawn as it always was and this is only a warning; at formatVersion 3 it is an error',
    );
  });

  it('gives no warning of a share that is the whole value', () => {
    const result = validateStylePack(packAt(2, rect({ width: '100%' })), ['style.json']);
    if (!result.ok) throw new Error('not sound');
    const manifest: StylePackManifest = result.pack.manifest;
    const input = singlePreviewStyle({ manifest, needs: [], sha256: '0'.repeat(64) });
    expect(styleWarnings(input)).toEqual([]);
  });
});
