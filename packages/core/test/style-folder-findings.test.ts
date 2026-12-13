import { describe, expect, it } from 'vitest';
import type { TextReport } from '../src/style-folders/frame-text-boxes.ts';
import { previewFindings, shrinkFloors } from '../src/style-folders/preview-findings.ts';

const squashed = (shrink: string): TextReport =>
  ({
    texts: [],
    squeezed: [],
    fitted: [],
    violations: [
      {
        rule: 'squashed',
        a: 'title',
        b: null,
        detail: `"x" [0, 0] to [1, 1] is shrunk to ${shrink}`,
      },
    ],
  }) as unknown as TextReport;

describe('a text shrunk below the share the check allows', () => {
  it('is a finding when the style sets no limit of its own', () => {
    expect(previewFindings(squashed('0.40'), false).map((found) => found.rule)).toEqual([
      'squashed',
    ]);
  });

  it('is a finding when it is shrunk below the limit of its own fit', () => {
    const floors = new Map([['title', 0.5]]);
    expect(previewFindings(squashed('0.40'), false, floors)).toHaveLength(1);
  });

  it('is none when it is shrunk to what its own fit says', () => {
    const floors = new Map([['title', 0.35]]);
    expect(previewFindings(squashed('0.40'), false, floors)).toEqual([]);
    expect(previewFindings(squashed('0.35'), false, floors)).toEqual([]);
  });

  it('finds the limits a style writes, wherever the text is', () => {
    const floors = shrinkFloors({
      root: {
        children: [
          { id: 'a', type: 'text', minShrink: 0.3 },
          { id: 'b', type: 'text' },
        ],
      },
    });
    expect([...floors]).toEqual([['a', 0.3]]);
  });
});
