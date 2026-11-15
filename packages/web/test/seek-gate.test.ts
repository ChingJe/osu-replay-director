import { describe, expect, it } from 'vitest';
import { SeekGate } from '../src/studio/preview/seek-gate.ts';

describe('the gate on the reports of the sound after a move', () => {
  it('believes every report until the sound is moved', () => {
    const gate = new SeekGate();
    expect(gate.accepts(null)).toBe(true);
    expect(gate.accepts(3)).toBe(true);
  });

  it('refuses every report from a move until a mixing that answers it is the one reporting', () => {
    const gate = new SeekGate();
    gate.moved();
    // The old sound's reports, a late one included, whatever number it has.
    expect(gate.accepts(1_000_000)).toBe(false);
    expect(gate.accepts(null)).toBe(false);
    gate.began(5, true);
    expect(gate.accepts(4)).toBe(false);
    expect(gate.accepts(5)).toBe(true);
    // Answered: the sound is believed again, also when it is a later mixing.
    expect(gate.accepts(5)).toBe(true);
    expect(gate.accepts(6)).toBe(true);
  });

  it('takes a mixing for an edit that came in before the answer for the answer', () => {
    const gate = new SeekGate();
    gate.moved();
    gate.began(7, false);
    expect(gate.accepts(6)).toBe(false);
    expect(gate.accepts(7)).toBe(true);
  });

  it('does not let an edit’s mixing take the place of the answer once it is asked for', () => {
    const gate = new SeekGate();
    gate.moved();
    gate.began(5, true);
    gate.began(6, false);
    expect(gate.accepts(5)).toBe(true);
  });

  it('waits for the newest move when moved again', () => {
    const gate = new SeekGate();
    gate.moved();
    gate.began(2, true);
    gate.moved();
    expect(gate.accepts(2)).toBe(false);
    gate.began(3, true);
    expect(gate.accepts(3)).toBe(true);
  });
});
