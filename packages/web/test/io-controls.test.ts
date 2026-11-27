/** The In and Out readout under the monitor: the marks, their length, and "whole video" without marks. */
import { describe, expect, it } from 'vitest';
import { markReadout } from '../src/studio/transport/io-controls.ts';

describe('markReadout', () => {
  it('shows dashes and the whole video when nothing is marked', () => {
    expect(markReadout({ in: null, out: null }, 30_000)).toEqual({
      in: '—',
      out: '—',
      length: 'whole video',
    });
  });

  it('gives the length between the marks', () => {
    expect(markReadout({ in: 2_000, out: 9_500 }, 30_000)).toEqual({
      in: '0:02.0',
      out: '0:09.5',
      length: '0:07.5',
    });
  });

  it('reads a missing Out as the end of the video and a missing In as its start', () => {
    expect(markReadout({ in: 5_000, out: null }, 30_000)).toMatchObject({
      out: '—',
      length: '0:25.0',
    });
    expect(markReadout({ in: null, out: 4_000 }, 30_000)).toMatchObject({
      in: '—',
      length: '0:04.0',
    });
  });
});
