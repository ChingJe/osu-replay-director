/**
 * How long a FLAC frame is, from its header (RFC 9639, section 9.1): four bytes with the sync
 * code and the block size bits, the frame's number coded as UTF-8 codes a character (in up to
 * seven bytes), and then the block size itself when the bits only say where it is.
 */
export function flacHeaderSamples(header: Uint8Array): number | null {
  if (header.length < 6 || header[0] !== 0xff || (header[1]! & 0xfe) !== 0xf8) return null;
  const bits = header[2]! >> 4;
  if (bits === 0) return null;
  if (bits === 1) return 192;
  if (bits <= 5) return 144 << bits;
  if (bits >= 8) return 1 << bits;
  const lead = header[4]!;
  // The leading 1 bits of the number's first byte count its bytes; none is one byte.
  const ones = Math.clz32(~(lead << 24));
  const at = 4 + Math.max(1, ones);
  const high = header[at];
  const low = header[at + 1];
  if (high === undefined) return null;
  if (bits === 6) return high + 1;
  return low === undefined ? null : ((high << 8) | low) + 1;
}
