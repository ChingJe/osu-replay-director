/** A drag of the playhead on the ruler, from the press the router takes to what ends it. */
import { afterEach, describe, expect, it } from 'vitest';
import { dropHalfDone, leaveHalfDone } from '../src/project/half-done.ts';
import { HeldDrag } from '../src/studio/timeline/held-drag.ts';
import { PointerRouter } from '../src/studio/timeline/routing.ts';
import type { RouterHost } from '../src/studio/timeline/routing.ts';
import { TimelineDrag } from '../src/ui/timeline-drag.ts';

afterEach(leaveHalfDone);

function pressRuler() {
  const calls: string[] = [];
  const held = new HeldDrag(() => {});
  const host = {
    state: { selected: { clips: [] } },
    scroller: { getBoundingClientRect: () => ({ left: 0 }) },
    pointer: { timeAt: (x: number) => x },
    keys: { clear: () => {} },
    audio: { clear: () => {} },
    focus: () => {},
    razor: () => false,
    setDrag: (drag: Parameters<HeldDrag['set']>[0]) => held.set(drag),
    scrub: new TimelineDrag({
      scrubStart: () => calls.push('start'),
      scrub: (time) => calls.push(`scrub ${time}`),
      scrubEnd: () => calls.push('end'),
      scrubTakeBack: () => calls.push('take back'),
    }),
  } as unknown as RouterHost;
  const ruler = { dataset: { lane: 'ruler' } };
  new PointerRouter(host).press({
    clientX: 900,
    clientY: 0,
    target: { closest: (selector: string) => (selector === '.tl-lane' ? ruler : null) },
  } as unknown as PointerEvent);
  return { calls, held };
}

describe('the playhead dragged on the ruler', () => {
  it('is taken back at Esc', () => {
    const { calls, held } = pressRuler();
    held.take()!.cancel();
    expect(calls).toEqual(['start', 'scrub 900', 'take back']);
  });

  it('is not put back into another project opened under it', () => {
    const { calls } = pressRuler();
    dropHalfDone();
    expect(calls).toEqual(['start', 'scrub 900', 'end']);
  });
});
