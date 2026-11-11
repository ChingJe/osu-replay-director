/**
 * UTF-8 text from bytes, for the names a media file gives its tracks. `TextDecoder` exists
 * wherever the core runs (browsers, Node, Electron) but is in no TypeScript library the core
 * is built with, so it is read from the global scope; a malformed sequence becomes U+FFFD.
 */

const { TextDecoder: Utf8Decoder, TextEncoder: Utf8Encoder } = globalThis as unknown as {
  TextDecoder: new (label: 'utf-8') => { decode(bytes: Uint8Array): string };
  TextEncoder: new () => { encode(text: string): Uint8Array };
};

/** `bytes` up to the first NUL, as UTF-8 text. */
export function decodeUtf8(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return new Utf8Decoder('utf-8').decode(end < 0 ? bytes : bytes.subarray(0, end));
}

/**
 * `text` as UTF-8 bytes.
 * @internal Used by the media index, which the server and the page use in the next changes.
 */
export function encodeUtf8(text: string): Uint8Array {
  return new Utf8Encoder().encode(text);
}
