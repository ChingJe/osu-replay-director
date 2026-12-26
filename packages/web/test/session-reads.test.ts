/** Which playbacks of the replay a frame reads, and when. */
import type { ClipLayer } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { sessionReads } from '../src/export/compose/session-reads.ts';

const reading = (kind: 'element' | 'scene', session: string, time: number): ClipLayer =>
  ({ kind, data: { kind: 'replay', session, time } }) as unknown as ClipLayer;

describe('the playbacks a frame reads', () => {
  it('are those of the plays, the elements and the cards, each of its play at its first layer’s time', () => {
    const layers = [
      { kind: 'play', session: 'replay:0', time: 5000 },
      reading('element', 'replay:0', 5001),
      reading('element', 'replay:1', 6000),
      reading('scene', 'replay:0', 5002),
      reading('scene', 'replay:2', 7000),
      { kind: 'play', session: 'replay:2:0', play: 2, time: 8000 },
      { kind: 'element', data: { kind: 'result' } },
      { kind: 'scene' },
    ] as unknown as ClipLayer[];
    expect([...sessionReads(layers)]).toEqual([
      ['replay:0', { play: 1, time: 5000 }],
      ['replay:1', { play: 1, time: 6000 }],
      ['replay:2', { play: 1, time: 7000 }],
      ['replay:2:0', { play: 2, time: 8000 }],
    ]);
  });

  it('are both plays’ of a comparison, and none of one that shows results', () => {
    const side = (session: string, play: 1 | 2, time: number) => ({
      kind: 'replay',
      session,
      ...(play === 1 ? {} : { play }),
      time,
    });
    const [one, two] = [side('replay:0', 1, 5000), side('replay:2:0', 2, 4000)];
    const versus = (data: object, sides: object[]) =>
      ({ kind: 'element', data, sides }) as unknown as ClipLayer;
    expect([...sessionReads([versus(one, [two, one])])]).toEqual([
      ['replay:2:0', { play: 2, time: 4000 }],
      ['replay:0', { play: 1, time: 5000 }],
    ]);
    const result = { kind: 'result' };
    expect(sessionReads([versus(result, [result, { ...result, play: 2 }])]).size).toBe(0);
  });
});
