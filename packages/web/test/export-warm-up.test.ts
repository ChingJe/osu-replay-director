import { describe, expect, it } from 'vitest';
import type { Layer } from '@ord/core/edit';
import { continuingKeys, warmUpStart } from '../src/export/warm-up.ts';

/** Only the fields the keys read. */
function layer(fields: Record<string, unknown>): Layer {
  return fields as unknown as Layer;
}

describe('continuingKeys', () => {
  it('keys the plays by session, the failure effect by clip and every element by its id', () => {
    const keys = continuingKeys([
      layer({ kind: 'play', session: 'clip-a' }),
      layer({ kind: 'fail', clipId: 'fail-1' }),
      layer({ kind: 'element', elementId: 'combo', data: { kind: 'live' } }),
      layer({ kind: 'element', elementId: 'score', data: { kind: 'result' } }),
      layer({ kind: 'scene', clipId: 'card' }),
      layer({ kind: 'cover', track: 0 }),
    ]);
    expect([...keys].sort()).toEqual([
      'element:combo',
      'element:score',
      'session:clip-a',
      'session:fail:fail-1',
    ]);
  });
});

describe('warmUpStart', () => {
  /** An element that reads the play in frames 3 to 6 and the result card in frames 7 to 10. */
  function keysAt(frame: number): ReadonlySet<string> {
    const element = layer({
      kind: 'element',
      elementId: 'combo',
      data: { kind: frame < 7 ? 'live' : 'result' },
    });
    if (frame < 3 || frame > 10) return new Set();
    return continuingKeys(frame < 7 ? [layer({ kind: 'play', session: 'p' }), element] : [element]);
  }

  it('reaches back through the frames an element went on over, whatever it read', () => {
    // The element's run starts at frame 3, though inside the card it reads the result.
    expect(warmUpStart(9, keysAt)).toBe(3);
    expect(warmUpStart(7, keysAt)).toBe(3);
    expect(warmUpStart(5, keysAt)).toBe(3);
  });

  it('starts at the frame itself when nothing was in the frame before', () => {
    expect(warmUpStart(3, keysAt)).toBe(3);
    expect(warmUpStart(0, keysAt)).toBe(0);
  });

  it('goes back as far as the longest run, and no further than the earliest run needs', () => {
    const keys = (frame: number): ReadonlySet<string> => new Set(frame >= 8 ? ['a', 'b'] : ['a']);
    // `b` began at 8 but `a` has been there since the start.
    expect(warmUpStart(10, keys)).toBe(0);
    expect(warmUpStart(10, (frame) => new Set(frame >= 8 ? ['b'] : []))).toBe(8);
  });
});
