import { EXPORT_SAMPLE_RATE } from '@ord/core';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import type { ExportEncoder } from '../src/export/encode/video-encoder.ts';

/** `pcm` as the blocks the export hands an encoder (a second each, the last shorter). */
export function audioBlocks(pcm: Pcm, blockFrames = EXPORT_SAMPLE_RATE): Pcm[] {
  const frames = pcm.channels[0]?.length ?? 0;
  const blocks: Pcm[] = [];
  for (let start = 0; start < frames; start += blockFrames) {
    blocks.push({
      sampleRate: pcm.sampleRate,
      channels: pcm.channels.map((channel) => channel.subarray(start, start + blockFrames)),
    });
  }
  return blocks;
}

/** Gives `encoder` all of `pcm` in blocks, then ends the audio. */
export async function writeAudio(
  encoder: Pick<ExportEncoder, 'addAudio' | 'endAudio'>,
  pcm: Pcm,
  blockFrames = EXPORT_SAMPLE_RATE,
): Promise<void> {
  for (const block of audioBlocks(pcm, blockFrames)) await encoder.addAudio(block);
  await encoder.endAudio();
}
