/** What the player's renderer reads of the studio's time line: each moment as the video's frame plan has it. */

import { clipLayers, drawnPlayfieldLook } from '@ord/core/edit';
import type { ClipLayer, FramePlan } from '@ord/core/edit';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { BackgroundShown, CoverShown } from '../render/backdrop.ts';
import type { ElementShown, Moment, PlayMoment, SceneShown } from '../render/types.ts';
import { studioTiming } from './control/timing.ts';
import type { TimingSources } from './control/timing.ts';
import { momentWithoutPlay } from './timeline/playhead.ts';
import { enabledPlays } from './timeline/regions.ts';

const playMoment = (moment: Moment | null): PlayMoment | null =>
  moment?.clip == null ? null : { at: moment.at, clip: moment.clip };

/**
 * The opacities that show `from` and, over it, `to` as the video mixes them (`amount` of the way
 * to `to`): the picture under both shows through as much as under the mix.
 */
function mixed(from: number, to: number, amount: number): [number, number] {
  const over = to * amount;
  return [over < 1 ? (from * (1 - amount)) / (1 - over) : 0, over];
}

function backgroundsOf(plan: FramePlan): BackgroundShown[] {
  const shown: BackgroundShown[] = [];
  const take = (layer: ClipLayer, opacity: number): void => {
    if (layer.kind !== 'background') return;
    const { track, placement, dim, blur, colour } = layer;
    shown.push({ track, placement, opacity, dim, blur, colour });
  };
  for (const layer of plan.layers) {
    if (layer.kind === 'dissolve') {
      const { from, to, amount } = layer;
      const [under, over] = mixed(from.placement.opacity, to.placement.opacity, amount);
      take(from, under);
      take(to, over);
    } else if (layer.kind !== 'cover') take(layer, layer.placement.opacity);
  }
  return shown;
}

/** Each clip by its id, back to front. */
function elementsOf(plan: FramePlan): Map<string, ElementShown> {
  const shown = new Map<string, ElementShown>();
  const take = (layer: ClipLayer, opacity: number): void => {
    if (layer.kind !== 'element') return;
    const { clipId, look, track, anchor, placement, clock } = layer;
    shown.set(clipId, { look, track, anchor, placement, opacity, clock });
  };
  for (const layer of plan.layers) {
    if (layer.kind === 'dissolve') {
      const { from, to, amount } = layer;
      const before = from.placement.opacity * (1 - amount);
      const after = to.placement.opacity * amount;
      // The HUD has one part for a look: it stands for both sides.
      const same = from.kind === 'element' && to.kind === 'element' && from.look === to.look;
      if (!same) take(from, before);
      take(to, same ? before + after : after);
    } else if (layer.kind !== 'cover') take(layer, layer.placement.opacity);
  }
  return shown;
}

/** The timing of the video of `sources` as the player shows it. */
export function playerTiming(sources: TimingSources): PlayerTiming {
  const { state, plans } = sources;
  const plays = studioTiming(sources);
  const planOf = (moment: Moment | null): FramePlan | null => {
    // A beatmap time the video never shows is drawn as the start of its first play.
    const at = moment?.at ?? Math.min(...enabledPlays(state.timeline).map((clip) => clip.start));
    return Number.isFinite(at) ? plans.at(at) : null;
  };
  return {
    clock: (time, failing = null) =>
      plays.clock(time, failing) ?? momentWithoutPlay(state.timeline, time),
    shown: (at) => {
      const plan = at === null ? null : plans.at(at);
      return plan === null ? null : elementsOf(plan);
    },
    playfield: (moment) => plays.playfield(playMoment(moment)),
    skinAt: (moment) => {
      if (moment?.clip?.kind === 'playfield') return moment.clip.look.skinId;
      const plan = moment === null ? null : plans.at(moment.at);
      return drawnPlayfieldLook(state.timeline, plan?.layers ?? []).skinId;
    },
    look: (moment) => plays.play(playMoment(moment))?.look ?? null,
    scene: (moment): SceneShown => {
      const plan = planOf(moment);
      const layers = plan?.layers ?? [];
      const id = moment?.clip?.id;
      const clip = clipLayers(layers).find((layer) => layer.clipId === id);
      const covers = layers.filter(
        (layer): layer is CoverShown & typeof layer => layer.kind === 'cover',
      );
      return {
        track: clip?.track ?? Number.POSITIVE_INFINITY,
        // The failure effect fades its play itself.
        play: moment === null ? 1 : clip?.kind === 'play' ? clip.placement.opacity : clip ? 1 : 0,
        backgrounds: plan === null ? [] : backgroundsOf(plan),
        covers,
      };
    },
  };
}
