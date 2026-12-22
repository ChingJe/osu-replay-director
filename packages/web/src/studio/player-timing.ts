import { clipLayers, drawnPlayfieldLook, primaryPlayfieldLook } from '@ord/core/edit';
import type { ClipLayer, FailClip, FramePlan, PlayfieldClip } from '@ord/core/edit';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { BackgroundShown, CoverShown } from '../render/backdrop.ts';
import type { DissolveSide } from '../render/track-stack.ts';
import type { ElementShown, Moment } from '../render/types.ts';
import type { PlanSource } from './preview/plan-source.ts';
import { momentShown, momentWithoutPlay } from './timeline/playhead.ts';
import { enabledPlays } from './timeline/regions.ts';

export interface TimingSources {
  readonly state: StudioState;
  readonly plans: PlanSource;
}

type LayerOf<Kind extends ClipLayer['kind']> = Extract<ClipLayer, { kind: Kind }>;

interface LayerShown {
  readonly layer: ClipLayer;
  readonly opacity: number;
  readonly side?: DissolveSide;
}

/** The clips `plan` shows, back to front. */
function layersShown(plan: FramePlan): LayerShown[] {
  return plan.layers.flatMap((layer): LayerShown[] => {
    if (layer.kind === 'cover') return [];
    if (layer.kind !== 'dissolve') return [{ layer, opacity: layer.placement.opacity }];
    const { track, from, to, amount } = layer;
    const before = from.placement.opacity;
    const after = to.placement.opacity;
    // The HUD has one part for a look: it stands for both sides.
    if (from.kind === 'element' && to.kind === 'element' && from.look === to.look) {
      return [{ layer: to, opacity: before * (1 - amount) + after * amount }];
    }
    return [
      { layer: from, opacity: before, side: { track, to: false, share: 1 - amount } },
      { layer: to, opacity: after, side: { track, to: true, share: amount } },
    ];
  });
}

function backgroundsOf(plan: FramePlan): BackgroundShown[] {
  return layersShown(plan).flatMap(({ layer, ...shown }) => {
    if (layer.kind !== 'background') return [];
    const { track, placement, dim, blur, colour } = layer;
    return [{ track, placement, dim, blur, colour, ...shown }];
  });
}

/** Each clip by its id, back to front. */
function elementsOf(plan: FramePlan): Map<string, ElementShown> {
  return new Map(
    layersShown(plan).flatMap(({ layer, ...shown }): [string, ElementShown][] => {
      if (layer.kind !== 'element') return [];
      const { clipId, look, track, anchor, placement, clock } = layer;
      return [[clipId, { look, track, anchor, placement, clock, ...shown }]];
    }),
  );
}

export function playerTiming({ state, plans }: TimingSources): PlayerTiming {
  const planOf = (moment: Moment | null): FramePlan | null => {
    // A beatmap time the video never shows is drawn as the start of its first play.
    const at = moment?.at ?? Math.min(...enabledPlays(state.timeline).map((clip) => clip.start));
    return Number.isFinite(at) ? plans.at(at) : null;
  };
  /** The layer of the clip of `moment`, or the one a dip to black off the middle of the cut shows for it. */
  const playOf = (moment: Moment | null): LayerOf<'play' | 'fail'> | null => {
    const id = moment?.clip?.id;
    if (id === undefined) return null;
    const plays = clipLayers(planOf(moment)?.layers ?? []).filter(
      (layer) => layer.kind === 'play' || layer.kind === 'fail',
    );
    const own = plays.find(({ clipId }) => clipId === id);
    if (own !== undefined) return own;
    const track = state.timeline.video.findIndex(({ clips }) =>
      clips.some((clip) => clip.id === id),
    );
    return plays.find((layer) => layer.track === track) ?? null;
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
    failing: (moment) => playOf(moment)?.kind === 'fail',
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
