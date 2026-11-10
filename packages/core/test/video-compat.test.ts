/**
 * What Add file takes and refuses must stay what it was. The answers in `video-compat.golden.json`
 * are those of `readVideo` at the commit before the readers of media files learned about names,
 * edit lists, colour, fragments and H.264 in Matroska: for each file of `test-support/video-compat.ts`
 * (and for cut and garbled copies of some), the same information or the same sentence of refusal.
 */

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compatFixtures, describeRead, sweptCopies } from '../../../test-support/video-compat.ts';
import { readVideo } from '../src/media/probe.ts';

interface Golden {
  files: Record<string, string>;
  table: string[];
  swept: Record<string, number[]>;
}

const golden = JSON.parse(
  readFileSync(new URL('./video-compat.golden.json', import.meta.url), 'utf8'),
) as Golden;

const answer = (bytes: Uint8Array) => describeRead((b) => ({ info: readVideo(b).info }), bytes);

it('takes and refuses each file as before', () => {
  const fixtures = compatFixtures();
  expect(Object.keys(fixtures).sort()).toEqual(Object.keys(golden.files).sort());
  for (const [name, bytes] of Object.entries(fixtures)) {
    expect(answer(bytes), name).toBe(golden.files[name]);
  }
});

it('takes and refuses the cut and garbled copies as before', () => {
  for (const [name, copies] of Object.entries(sweptCopies())) {
    const expected = golden.swept[name]!;
    expect(copies.length, name).toBe(expected.length);
    for (const [index, bytes] of copies.entries()) {
      expect(answer(bytes), `${name} copy ${index}`).toBe(golden.table[expected[index]!]);
    }
  }
});
