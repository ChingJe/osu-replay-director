/**
 * The whoosh of the audio schedule: the one-shot sound of a fast-forward. See
 * `audio-schedule.ts`.
 */

import { audible } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import { dbGain, groupVolumeGain, levelOf, masterGain } from './audio-levels.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import type { EffectiveTransition } from './transition.ts';

/** The whoosh of a fast-forward: as loud as the track of the first of the joined sounds that is mixed. */
export function addWhoosh(
  ctx: Context,
  out: AudioSchedule,
  join: Readonly<EffectiveTransition>,
  pairs: ReadonlyMap<string, string>,
): void {
  const at = join.start;
  for (const side of [join.left, join.right]) {
    const place = ctx.places.get(pairs.get(side)!);
    if (place?.kind !== 'audio' || place.clip.disabled || !audible(ctx, place.track)) continue;
    const group = place.track.group === null ? undefined : ctx.groups.get(place.track.group);
    const ofGroup =
      group === undefined
        ? { constant: 1, curve: [] }
        : groupVolumeGain(group, at, at + join.duration);
    out.oneShots.push({
      track: place.track.id,
      at,
      duration: join.duration,
      offset: 0,
      sample: 'whoosh',
      level: levelOf(
        dbGain(place.track.volumeDb) * ofGroup.constant * masterGain(ctx.timeline.master),
        [ofGroup.curve],
      ),
    });
    return;
  }
}
