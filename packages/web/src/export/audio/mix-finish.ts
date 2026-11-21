/**
 * The finished mix: the plan mixed in blocks, scaled to the master bus's target loudness when it
 * normalises (never so far that the peak goes over the ceiling), each block handed on as it is
 * made. The gain that normalises a mix is known only once all of it is mixed, so a mix that is
 * measured is mixed twice: the first pass only measures it (`LoudnessMeter`), the second applies
 * the gain. The mix is deterministic (the same plan and assets give the same samples), so both
 * passes see the same sound, and the blocks equal those of `finishMix` over the whole mix.
 */

import type { MasterBus } from '@ord/core/edit';
import type { PeakLimitedLoudness } from '@ord/core';
import { EXPORT_SAMPLE_RATE } from '@ord/core';
import { LoudnessMeter, normalizationResult } from './loudness.ts';
import type { LoudnessMeasurement } from './loudness.ts';
import { mixBlocks } from './mixer.ts';
import type { BlockHandler, MixAssets, MixOptions } from './mixer.ts';
import type { MixPlan } from './mix-types.ts';

export interface FinishOptions extends MixOptions {
  /** Told what normalising did to the mix, when the peak ceiling kept it from the target loudness. */
  onPeakLimited?: (limited: PeakLimitedLoudness) => void;
}

/**
 * Mixes `plan` and hands the finished blocks to `onBlock` (awaited before the next is mixed).
 * `known` is the mix's loudness when it is known already (the preview measured it): the mix is
 * mixed once then, as it is when the bus does not normalise. Progress covers all the passes.
 */
export async function mixFinished(
  plan: MixPlan,
  assets: MixAssets,
  master: Pick<MasterBus, 'normalize' | 'targetLufs'>,
  known: LoudnessMeasurement | null,
  onBlock: BlockHandler,
  options: FinishOptions = {},
): Promise<void> {
  const passes = master.normalize && known === null ? 2 : 1;
  /** The options of pass `pass` (from 0): its progress is reported as part of all the passes. */
  const passOptions = (pass: number): MixOptions => ({
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.onProgress === undefined
      ? {}
      : { onProgress: (fraction) => options.onProgress?.((pass + fraction) / passes) }),
  });
  let gain = 1;
  if (master.normalize) {
    let measure = known;
    if (measure === null) {
      const meter = new LoudnessMeter(EXPORT_SAMPLE_RATE);
      await mixBlocks(
        plan,
        assets,
        (block) => {
          meter.add(block);
        },
        passOptions(0),
      );
      measure = meter.finish();
    }
    const result = normalizationResult(measure, master.targetLufs);
    gain = result.gain;
    if (result.limited) {
      options.onPeakLimited?.({ reachedLufs: result.reachedLufs, targetLufs: master.targetLufs });
    }
  }
  await mixBlocks(
    plan,
    assets,
    (block, at) => {
      if (gain !== 1) {
        for (const channel of block.channels) {
          for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
        }
      }
      return onBlock(block, at);
    },
    passOptions(passes - 1),
  );
}
