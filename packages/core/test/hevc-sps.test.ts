import { describe, expect, it } from 'vitest';
import { hevcRecord } from '../../../test-support/codec-records.ts';
import { hevcDetails } from '../src/media/codec-facts.ts';
import { colourOfHevcSps, colourOfHvcC } from '../src/media/hevc-sps.ts';

const hex = (text: string) =>
  Uint8Array.from(text.match(/../g)!, (byte) => Number.parseInt(byte, 16));

// Sequence parameter sets as x265 writes them (320×180 and 640×360, 10-bit, BT.2020).
const PQ = hex(
  '42010102200000030090000003000003003ca00a080c1f3b6595952930bc05a848804820000003002000000303c1',
);
const HLG = hex(
  '42010102200000030090000003000003005aa005020171f2b6595952930bc05a848904820000030002000003007810',
);

/** An `hvcC` record with the sequence parameter set `sps` in its one array. */
function record(sps: Uint8Array): Uint8Array {
  const head = hevcRecord({});
  const out = new Uint8Array(23 + 5 + sps.length);
  out.set(head.subarray(0, 22));
  out[22] = 1;
  out.set([33 | 0x80, 0, 1, sps.length >> 8, sps.length & 255], 23);
  out.set(sps, 28);
  return out;
}

describe('HEVC sequence parameter sets', () => {
  it('give the colour of the usability information', () => {
    expect(colourOfHevcSps(PQ)).toEqual({
      primaries: 9,
      transfer: 16,
      matrix: 9,
      fullRange: false,
    });
    expect(colourOfHevcSps(HLG)).toEqual({
      primaries: 9,
      transfer: 18,
      matrix: 9,
      fullRange: false,
    });
  });

  it('are found in the arrays of an hvcC record, which is what the details of a stream use', () => {
    expect(colourOfHvcC(record(HLG))?.transfer).toBe(18);
    expect(hevcDetails(record(PQ)).colour?.transfer).toBe(16);
    // A record without a parameter set, or with one that is cut short, gives no colour.
    expect(colourOfHvcC(hevcRecord({}))).toBeNull();
    expect(colourOfHvcC(record(PQ.subarray(0, 20)))).toBeNull();
    expect(colourOfHevcSps(PQ.subarray(0, 8))).toBeNull();
  });

  it('never throw on garbled bytes', () => {
    let seed = 9;
    for (let round = 0; round < 500; round++) {
      const garbled = PQ.slice();
      for (let k = 0; k < 3; k++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        garbled[2 + (seed % (garbled.length - 2))] = seed >>> 24;
      }
      expect(() => colourOfHevcSps(garbled)).not.toThrow();
    }
  });
});
