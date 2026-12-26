import {
  clipAt,
  clipLayers,
  drawnPlayfieldLook,
  pictureShiftOf,
  placementOf,
  primaryPlayfieldLook,
} from '@ord/core/edit';
import type {
  BackgroundClip,
  ClipLayer,
  EditTimeline,
  FailClip,
  FramePlan,
  PlayfieldClip,
} from '@ord/core/edit';
import type { PackCursor } from '@ord/core';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { BackgroundShown, CoverShown } from '../render/backdrop.ts';
import type { DissolveSide } from '../render/track-stack.ts';
import type { ElementShown, Moment, SceneShown } from '../render/types.ts';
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

function layersShown(plan: FramePlan): LayerShown[] {
  return plan.layers.flatMap((layer): LayerShown[] => {
    // The player draws no cards, so neither what a card does to the picture under it.
    if (layer.kind === 'cover' || layer.kind === 'behind') return [];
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

type Shift = Parameters<typeof pictureShiftOf>[0];

/** `held` stands in for the plan's own shift. */
function backgroundsOf(plan: FramePlan, held: Shift | null): BackgroundShown[] {
  return layersShown(plan).flatMap(({ layer, ...shown }) => {
    if (layer.kind !== 'background') return [];
    const { track, placement, dim, blur, colour } = layer;
    let { follow } = layer;
    if (follow && held) follow = pictureShiftOf(held, (follow.zoom - 1) / 2);
    return [{ track, placement, dim, blur, follow, colour, ...shown }];
  });
}

function elementsOf(
  plan: FramePlan,
  cursorOf: (clipId: string) => PackCursor | null,
): Map<string, ElementShown> {
  return new Map(
    layersShown(plan).flatMap(({ layer, ...shown }): [string, ElementShown][] => {
      if (layer.kind !== 'element') return [];
      const { clipId, look, own, track, anchor, placement, clock } = layer;
      const cursor = cursorOf(clipId);
      return [
        [
          clipId,
          {
            look,
            ...(own === undefined ? {} : { own }),
            track,
            anchor,
            placement,
            clock,
            ...(cursor === null ? {} : { cursor }),
            ...shown,
          },
        ],
      ];
    }),
  );
}

function backgroundsOfFirstPlay(timeline: Readonly<EditTimeline>, held: Shift): BackgroundShown[] {
  const { clockRate, video } = timeline;
  const at = Math.min(...enabledPlays(timeline, 'any').map((clip) => clip.start));
  if (!Number.isFinite(at)) return [];
  const all = video.flatMap((track, index) =>
    (track.disabled ? [] : track.clips)
      .filter((clip): clip is BackgroundClip => clip.kind === 'background' && !clip.disabled)
      .map((clip) => ({ clip, track: index })),
  );
  const under = all.filter(({ clip, track }) => clipAt(video[track]!, clockRate, at) === clip);
  const earliest = all.toSorted((a, b) => a.clip.start - b.clip.start).slice(0, 1);
  return (under.length > 0 ? under : earliest).map(({ clip, track }) => {
    const placement = placementOf({ ...clip, fadeInMs: 0, fadeOutMs: 0 }, clockRate, at);
    const { dim, blur, colour } = clip;
    const follow = clip.follow ? pictureShiftOf(held, clip.follow) : undefined;
    return { track, placement, opacity: placement.opacity, dim, blur, follow, colour };
  });
}

function playLayers(plan: FramePlan | null): LayerOf<'play' | 'fail'>[] {
  return clipLayers(plan?.layers ?? []).filter(
    (layer) => layer.kind === 'play' || layer.kind === 'fail',
  );
}

/** What is around the play at a beatmap time that no clip of the video has. */
function sceneCutAway(timeline: Readonly<EditTimeline>, held: Shift): SceneShown {
  return {
    track: Number.POSITIVE_INFINITY,
    play: 1,
    backgrounds: backgroundsOfFirstPlay(timeline, held),
    covers: [],
  };
}

export function playerTiming({ state, plans }: TimingSources): PlayerTiming {
  /** The layer of the clip of `moment`, or the one a dip to black off the middle of the cut shows for it. */
  const playOf = (moment: Moment | null): LayerOf<'play' | 'fail'> | null => {
    if (moment === null || moment.clip === null) return null;
    const { id } = moment.clip;
    const plays = playLayers(plans.at(moment.at));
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
  // A part of the play the video leaves out has no cursor to follow. The picture stays as it was
  // at the last play drawn, so that playing through such a part does not jump it to the middle.
  let heldAt: number | null = null;
  const held = (): Shift => (heldAt === null ? { x: 0, y: 0 } : plans.shiftAt(heldAt));
  return {
    clock: (time, failing = null) =>
      momentShown(state.timeline, time, failing) ?? momentWithoutPlay(state.timeline, time),
    shown: (at) => {
      const plan = at === null ? null : plans.at(at);
      return plan === null || at === null
        ? null
        : elementsOf(plan, (clipId) => plans.cursorAt(clipId, at));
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
      if (moment === null) return sceneCutAway(state.timeline, held());
      const plan = plans.at(moment.at);
      const layer = playOf(moment);
      const showsPlay = playLayers(plan).length > 0;
      const kept = moment.clip === null && !showsPlay ? held() : null;
      if (kept === null) heldAt = moment.at;
      // The failure effect fades its play itself, from the fail on.
      const byEffect = layer?.kind === 'fail' && moment.clip?.kind === 'fail';
      return {
        track: layer?.track ?? Number.POSITIVE_INFINITY,
        play: byEffect ? 1 : (layer?.placement.opacity ?? 0),
        backgrounds: plan === null ? [] : backgroundsOf(plan, kept),
        covers: (plan?.layers ?? []).filter(
          (each): each is CoverShown & typeof each => each.kind === 'cover',
        ),
      };
    },
  };
}
