/** Which playbacks of the replay a frame reads, and when. */
import type { ClipLayer } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { sessionReads } from '../src/export/compose/session-reads.ts';

const reading = (kind: 'element' | 'scene', session: string, time: number): ClipLayer =>
  ({ kind, data: { kind: 'replay', session, time } }) as unknown as ClipLayer;

describe('the playbacks a frame reads', () => {
  it('are those of the plays, the elements and the cards, each at its first layer’s time', () => {
    const layers = [
      { kind: 'play', session: 'replay:0', time: 5000 },
      reading('element', 'replay:0', 5001),
      reading('element', 'replay:1', 6000),
      reading('scene', 'replay:0', 5002),
      reading('scene', 'replay:2', 7000),
      { kind: 'element', data: { kind: 'result' } },
      { kind: 'scene' },
    ] as unknown as ClipLayer[];
    expect([...sessionReads(layers)]).toEqual([
      ['replay:0', 5000],
      ['replay:1', 6000],
      ['replay:2', 7000],
    ]);
  });
});
