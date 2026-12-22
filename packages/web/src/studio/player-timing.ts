import { clipLayers, drawnPlayfieldLook, primaryPlayfieldLook } from '@ord/core/edit';
import type { ClipLayer, FailClip, FramePlan, PlayfieldClip } from '@ord/core/edit';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { BackgroundShown, CoverShown } from '../render/backdrop.ts';
import type { ElementShown, Moment } from '../render/types.ts';
import type { PlanSource } from './preview/plan-source.ts';
import { momentShown, momentWithoutPlay } from './timeline/playhead.ts';
import { enabledPlays } from './timeline/regions.ts';

export interface TimingSources {
  readonly state: StudioState;
  readonly plans: PlanSource;
}

type LayerOf<Kind extends ClipLayer['kind']> = Extract<ClipLayer, { kind: Kind }>;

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

export function playerTiming({ state, plans }: TimingSources): PlayerTiming {
  const planOf = (moment: Moment | null): FramePlan | null => {
    // A beatmap time the video never shows is drawn as the start of its first play.
    const at = moment?.at ?? Math.min(...enabledPlays(state.timeline).map((clip) => clip.start));
    return Number.isFinite(at) ? plans.at(at) : null;
  };
  const playOf = (moment: Moment | null): LayerOf<'play' | 'fail'> | null => {
    const id = moment?.clip?.id;
    if (id === undefined) return null;
    const plays = clipLayers(planOf(moment)?.layers ?? []).filter(
      (layer) => layer.kind === 'play' || layer.kind === 'fail',
    );
    return plays.find(({ clipId }) => clipId === id) ?? null;
  };
  const clipOf = (moment: Moment | null): PlayfieldClip | FailClip | null => {
    const layer = playOf(moment);
    const drawn = state.timeline.video[layer?.track ?? -1]?.clips.find(
      ({ id }) => id === layer?.clipId,
    );
    return drawn?.kind === 'playfield' || drawn?.kind === 'fail' ? drawn : (moment?.clip ?? null);
  };
  return {
    clock: (time, failing = null) =>
      momentShown(state.timeline, time, failing) ?? momentWithoutPlay(state.timeline, time),
    shown: (at) => {
      const plan = at === null ? null : plans.at(at);
      return plan === null ? null : elementsOf(plan);
    },
    playfield: (moment) => {
      const clip = clipOf(moment);
      return moment === null || clip === null ? null : plans.playfieldAt({ at: moment.at, clip });
    },
    skinAt: (moment) => {
      const clip = clipOf(moment);
      if (clip?.kind === 'playfield') return clip.look.skinId;
      const plan = moment === null ? null : plans.at(moment.at);
      return drawnPlayfieldLook(state.timeline, plan?.layers ?? []).skinId;
    },
    look: (moment) => clipOf(moment)?.look ?? primaryPlayfieldLook(state.timeline),
    scene: (moment) => {
      const plan = planOf(moment);
      const layer = playOf(moment);
      // The failure effect fades its play itself.
      const opacity = layer?.kind === 'play' ? layer.placement.opacity : layer === null ? 0 : 1;
      return {
        track: layer?.track ?? Number.POSITIVE_INFINITY,
        play: moment === null ? 1 : opacity,
        backgrounds: plan === null ? [] : backgroundsOf(plan),
        covers: (plan?.layers ?? []).filter(
          (each): each is CoverShown & typeof each => each.kind === 'cover',
        ),
      };
    },
  };
}
