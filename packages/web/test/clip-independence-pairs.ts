// Builds the pairs of clips the independence checks edit: for any kind of clip, A and B, the two halves
// of one clip of the time line (so that they start out identical). Shared by the unit test and the
// end-to-end test, which start from a time line and the edit context of their own.
import { CLASSIC_THEME } from '@ord/core';
import type { StyleRegistry } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_SEED,
  applyEdit,
  clipProperties,
  ownerOf,
  onePlay,
  shapeOf,
} from '@ord/core/edit';
import type {
  AnyClip,
  EditContext,
  EditTimeline,
  NewClip,
  PlayFacts,
  PropertyOwner,
  TimelineEdit,
} from '@ord/core/edit';

export const FRAME_MS = 1000 / 60;
/** A file that is in no library: the value of the files of pictures, videos and sounds. */
const SAMPLE_FILE = 'a'.repeat(64);
/** The file A and B start with; the samples of the file option are another one. */
const START_FILE = 'b'.repeat(64);

/** A box that every clip with no box of its own is drawn in, so that the size of any clip can be set. */
const DRAWN_BOX = { x: 100, y: 100, width: 300, height: 200 };

/** The edit context of a time line for the play `facts`, drawn in `styles`. */
export function contextFor(styles: StyleRegistry, facts: PlayFacts): EditContext {
  return {
    styles,
    boxOnStyleChange: () => 'keep',
    keepsAspect: () => false,
    fallbackTheme: CLASSIC_THEME,
    fallbackSkin: DEFAULT_PLAYFIELD_SEED,
    facts: onePlay(facts),
    frameMs: FRAME_MS,
    mediaLengths: new Map([
      [SAMPLE_FILE, 60_000],
      [START_FILE, 60_000],
    ]),
    resolvedRects: { get: () => DRAWN_BOX } as unknown as EditContext['resolvedRects'],
  };
}

/** `timeline` after `edit`, which must not be refused. */
export function run(timeline: EditTimeline, edit: TimelineEdit, ctx: EditContext): EditTimeline {
  const result = applyEdit(timeline, edit, ctx);
  if (!result.ok) throw new Error(`${edit.op}: ${result.reason}`);
  return result.timeline;
}

export const clipsOf = (timeline: EditTimeline): AnyClip[] =>
  [...timeline.video, ...timeline.audio].flatMap((track) => track.clips as AnyClip[]);

export const durationOf = (clip: AnyClip): number =>
  clip.kind === 'playfield' || (clip.kind === 'gameplayAudio' && clip.part === 'play')
    ? clip.outPoint - clip.inPoint
    : (clip as { duration: number }).duration;

const NO_ANIMATION = { value: 0, keys: [] };

/** A clip of `owner` the new time line does not have, added on a track of its own. */
function withOwnerClip(
  timeline: EditTimeline,
  ctx: EditContext,
  owner: PropertyOwner,
): EditTimeline {
  const step = (from: EditTimeline, edit: TimelineEdit) => run(from, edit, ctx);
  const start = 10_000;
  // The failure effect goes in the later part of the play, where a test that splits the play last has no A.
  const play = clipsOf(timeline).find((clip) => clip.kind === 'playfield');
  const late =
    play === undefined
      ? start
      : Math.round((play.start + durationOf(play) * 0.6) / FRAME_MS) * FRAME_MS;
  if (owner === 'fail') {
    // A failure effect is one piece (it cannot be split): B is a second one, the same as A.
    const added = step(timeline, {
      op: 'addTrack',
      kind: 'video',
      index: timeline.video.length,
      group: null,
    });
    const id = added.video[added.video.length - 1]!.id;
    const effect = (at: number): NewClip => ({
      kind: 'fail',
      start: at,
      disabled: false,
      name: null,
      fadeInMs: 0,
      fadeOutMs: 0,
      duration: 1500,
      transform: {
        rect: null,
        position: { value: [0, 0], keys: [] },
        scale: { value: 1, keys: [] },
        rotation: NO_ANIMATION,
        opacity: { value: 1, keys: [] },
        crop: { value: [0, 0, 0, 0], keys: [] },
      },
    });
    return step(step(added, { op: 'addClip', track: id, clip: effect(late) }), {
      op: 'addClip',
      track: id,
      clip: effect(late + 1500),
    });
  }
  if (owner === 'storyboard' || owner === 'storyboardFront') {
    const added = step(timeline, {
      op: 'addTrack',
      kind: 'video',
      index: timeline.video.length,
      group: null,
    });
    const id = added.video[added.video.length - 1]!.id;
    return step(added, {
      op: 'addClip',
      track: id,
      clip: {
        kind: 'storyboard',
        start,
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        duration: 8000,
        inPoint: 0,
        dim: 0.7,
        frame: 'beatmap',
        ...(owner === 'storyboardFront' ? { part: 'front' as const } : {}),
        // As the clips of a storyboard that asks for the skin's pictures: a skin of their own.
        skinId: DEFAULT_PLAYFIELD_SEED.look.skinId,
        ignoreBeatmapSkin: false,
        transform: {
          rect: null,
          position: { value: [0, 0], keys: [] },
          scale: { value: 1, keys: [] },
          rotation: NO_ANIMATION,
          opacity: { value: 1, keys: [] },
          crop: { value: [0, 0, 0, 0], keys: [] },
        },
      },
    });
  }
  if (owner === 'media') {
    const added = step(timeline, {
      op: 'addTrack',
      kind: 'audio',
      index: timeline.audio.length,
      group: null,
    });
    const id = added.audio[added.audio.length - 1]!.id;
    return step(added, {
      op: 'addClip',
      track: id,
      clip: {
        kind: 'media',
        start,
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        gainDb: 0,
        volume: [],
        source: { kind: 'asset', asset: { sha256: SAMPLE_FILE, type: 'wav', name: 'sample.wav' } },
        inPoint: 0,
        duration: 4000,
        stream: 0,
        loop: false,
        speed: 1,
        keepPitch: true,
      },
    });
  }
  if (owner === 'storyboardAudio') {
    const added = step(timeline, {
      op: 'addTrack',
      kind: 'audio',
      index: timeline.audio.length,
      group: null,
    });
    const id = added.audio[added.audio.length - 1]!.id;
    return step(added, {
      op: 'addClip',
      track: id,
      clip: {
        kind: 'storyboardAudio',
        start,
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        gainDb: 0,
        volume: [],
        duration: 8000,
        inPoint: 0,
        skinId: DEFAULT_PLAYFIELD_SEED.look.skinId,
      },
    });
  }
  if (owner.startsWith('element:')) {
    return step(timeline, {
      op: 'addElement',
      type: owner.slice('element:'.length) as never,
      at: start,
    });
  }
  throw new Error(`The default time line has no ${owner} clip`);
}

/** The clips of the default time line, by owner, that are used as A. */
function firstClipOf(timeline: EditTimeline, owner: PropertyOwner): AnyClip | undefined {
  return clipsOf(timeline).find((clip) => ownerOf(clip) === owner);
}

const AUDIO_KINDS: ReadonlySet<string> = new Set([
  'gameplayAudio',
  'song',
  'media',
  'storyboardAudio',
]);

export interface Pair {
  timeline: EditTimeline;
  a: AnyClip;
  b: AnyClip;
}

/**
 * A time line with two clips of `owner`, in `styleId` when the owner has styles: A, and B the
 * other half of A. The leaderboard's clip and a text that shows the place are in it too.
 */
export function pairOf(
  base: EditTimeline,
  ctx: EditContext,
  owner: PropertyOwner,
  styleId: string | null,
): Pair {
  let timeline = base;
  const step = (from: EditTimeline, edit: TimelineEdit) => run(from, edit, ctx);
  /** A video clip A gets a keyframe on its opacity (B has none), so that the keys can be edited. */
  const keyed = (from: EditTimeline, id: string): EditTimeline =>
    AUDIO_KINDS.has(clipsOf(from).find((clip) => clip.id === id)!.kind)
      ? from
      : step(from, {
          op: 'keyframe',
          clip: id,
          property: 'opacity',
          action: { kind: 'add', at: 100 },
        });
  let found = firstClipOf(timeline, owner);
  if (found === undefined) {
    timeline = withOwnerClip(timeline, ctx, owner);
    found = clipsOf(timeline)
      .filter((clip) => ownerOf(clip) === owner)
      .at(-1)!;
  }
  if (styleId !== null) {
    timeline = step(timeline, { op: 'setLook', clips: [found.id], styleId });
  }
  if (owner === 'element:leaderboard') {
    // The combinations only decide the scores listed in the custom mode.
    timeline = step(timeline, {
      op: 'setLook',
      clips: [found.id],
      option: { key: 'modsMode', value: 'custom' },
    });
  }
  if (owner === 'element:image' || owner === 'element:video') {
    timeline = step(timeline, {
      op: 'setLook',
      clips: [found.id],
      option: { key: 'file', value: START_FILE },
    });
  }
  if (owner === 'fail') {
    const [first, second] = clipsOf(timeline).filter((clip) => clip.kind === 'fail');
    timeline = keyed(timeline, first!.id);
    return { timeline, a: clipsOf(timeline).find((clip) => clip.id === first!.id)!, b: second! };
  }
  // A clip that lists scores has a row of its own (B, its other half, the same one), so that the
  // values typed for an added row can be edited: the catalogue's own "add" makes it.
  const lists = clipProperties(ctx.styles).filter(
    (property) => property.id === 'rows:add' || property.id === 'topPlays:add',
  );
  for (const add of lists) {
    const clip = clipsOf(timeline).find((entry) => entry.id === found.id)!;
    if (!add.owners.includes(owner) || !add.applies(clip, ctx.styles, shapeOf(timeline))) continue;
    const track = [...timeline.video, ...timeline.audio].find((entry) =>
      entry.clips.some((candidate) => candidate.id === clip.id),
    )!;
    timeline = step(timeline, add.edit({ clip, track }, add.samples(clip, ctx.styles)[0]));
  }
  // The original is cut in two at a frame in the middle of it: the left half is A, the right B.
  const before = clipsOf(timeline).find((clip) => clip.id === found.id)!;
  const half = Math.round(durationOf(before) / 2 / FRAME_MS) * FRAME_MS;
  const at = before.start + half;
  const ids = new Set(clipsOf(timeline).map((clip) => clip.id));
  timeline = step(timeline, { op: 'split', clips: [found.id], at, alone: true });
  if (AUDIO_KINDS.has(found.kind)) {
    // A has a point on its volume line (B has none), so that the point's level can be edited.
    const inPoint = 'inPoint' in found ? found.inPoint : 0;
    timeline = step(timeline, {
      op: 'volumePoint',
      clip: found.id,
      action: { kind: 'add', at: inPoint + 100, db: -2 },
    });
  }
  timeline = keyed(timeline, found.id);
  const a = clipsOf(timeline).find((clip) => clip.id === found.id)!;
  const b = clipsOf(timeline).find((clip) => !ids.has(clip.id))!;
  return { timeline, a, b };
}
