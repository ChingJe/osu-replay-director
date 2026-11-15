import { describe, expect, it } from 'vitest';
import { BytesHasher, hashBytes } from '../src/render/media/hash-bytes.ts';

/** The hash as it was before it could take pieces, kept to show the two agree. */
function wholeHash(bytes: Uint8Array): string {
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    a = Math.imul(a ^ word, 0x01000193);
    b = Math.imul(b ^ (word + i), 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

function bytesOf(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = 12345;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

describe('hashBytes', () => {
  it('gives the hash it always gave', () => {
    for (const length of [0, 3, 4, 7, 4096, 100_003]) {
      expect(hashBytes(bytesOf(length))).toBe(wholeHash(bytesOf(length)));
    }
  });

  it('gives the hash of the whole when the bytes come in pieces of whole words', () => {
    const bytes = bytesOf(40_000);
    for (const words of [1, 2, 3, 17, 1000, 9999, 10_000]) {
      const hasher = new BytesHasher();
      for (let at = 0; at < bytes.length; at += words * 4) {
        hasher.update(bytes.subarray(at, Math.min(bytes.length, at + words * 4)));
      }
      expect(hasher.digest()).toBe(wholeHash(bytes));
    }
  });

  it('leaves out the bytes past the last whole word, as it did', () => {
    const hasher = new BytesHasher().update(bytesOf(10).subarray(0, 8)).update(bytesOf(3));
    expect(hasher.digest()).toBe(wholeHash(bytesOf(10).subarray(0, 8)));
  });

  it('can be asked for the digest before the end and go on', () => {
    const bytes = bytesOf(400);
    const hasher = new BytesHasher().update(bytes.subarray(0, 200));
    hasher.digest();
    expect(hasher.update(bytes.subarray(200)).digest()).toBe(wholeHash(bytes));
  });
});
