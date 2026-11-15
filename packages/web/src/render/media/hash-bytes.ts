/** A hash of bytes for the tests of the pictures and sounds the page makes (see the test hooks). */

/**
 * Two 32-bit FNV-1a hashes of the bytes' 32-bit words (in two orders), as 16 hex digits. The
 * bytes may come in pieces: `update` each, in order, then `digest`; the result is that of the
 * pieces joined, as long as every piece but the last is a whole number of words.
 */
export class BytesHasher {
  #a = 0x811c9dc5;
  #b = 0x01000193;
  /** The words taken so far: the hash of each word depends on its place. */
  #words = 0;

  /** Takes the next piece; bytes past its last whole word are not hashed. */
  update(bytes: Uint8Array): this {
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2);
    let a = this.#a;
    let b = this.#b;
    let index = this.#words;
    for (let i = 0; i < words.length; i++, index++) {
      const word = words[i]!;
      a = Math.imul(a ^ word, 0x01000193);
      b = Math.imul(b ^ (word + index), 0x5bd1e995) ^ (b >>> 15);
    }
    this.#a = a;
    this.#b = b;
    this.#words = index;
    return this;
  }

  digest(): string {
    return (
      (this.#a >>> 0).toString(16).padStart(8, '0') + (this.#b >>> 0).toString(16).padStart(8, '0')
    );
  }
}

/** The hash of `bytes` in one piece. */
export function hashBytes(bytes: Uint8Array): string {
  return new BytesHasher().update(bytes).digest();
}
