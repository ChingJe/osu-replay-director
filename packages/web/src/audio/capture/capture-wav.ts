/** A stereo WAV file of 32-bit float samples (the capture keeps the samples exactly as they were). */
export function encodeFloatWav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): Uint8Array {
  const frames = left.length;
  const dataBytes = frames * 8;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const text = (at: number, value: string): void => {
    for (let k = 0; k < value.length; k++) view.setUint8(at + k, value.charCodeAt(k));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true); // IEEE float
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 8, true);
  view.setUint16(32, 8, true);
  view.setUint16(34, 32, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let k = 0; k < frames; k++) {
    view.setFloat32(44 + k * 8, left[k]!, true);
    view.setFloat32(48 + k * 8, right[k]!, true);
  }
  return out;
}
