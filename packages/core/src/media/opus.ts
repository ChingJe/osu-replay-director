/**
 * How long an Opus packet is, from its first bytes (RFC 6716, section 3.1): the table-of-contents
 * byte gives the frame size and says how many frames the packet holds.
 */

/** The samples at 48 kHz of a frame by its configuration number (the top five bits of the first byte). */
function frameSamples(config: number): number {
  // SILK-only: 10, 20, 40 and 60 ms; hybrid: 10 and 20 ms; CELT-only: 2.5, 5, 10 and 20 ms.
  if (config < 12) return [480, 960, 1920, 2880][config & 3]!;
  if (config < 16) return config & 1 ? 960 : 480;
  return [120, 240, 480, 960][config & 3]!;
}

/**
 * The samples at 48 kHz an Opus packet decodes to, given its first byte `toc` and, for a packet of
 * an arbitrary number of frames (the last two bits of `toc` are 3), its second byte `counted`.
 */
export function opusPacketSamples(toc: number, counted: number): number {
  const code = toc & 3;
  const frames = code === 0 ? 1 : code === 3 ? counted & 0x3f : 2;
  return frameSamples(toc >> 3) * frames;
}
