/**
 * What the video's audio plays (`AudioSchedule`): which sounds, where in the video, how loud. A
 * pure function of the time line and the play facts; the renderer adds the hit sound samples and
 * the song's PCM and mixes it. The preview's sound is the same schedule.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { ElementType } from '../styles/element-types.ts';
import { ALONE_FADE_MS, failTailEdge, leadEdge, tailEdge } from './audio-edges.ts';
import type { Edge } from './audio-edges.ts';
import { constantLevel, dbGain, groupVolumeGain, levelOf, volumeLineGain } from './audio-levels.ts';
import type { SpanGain } from './audio-levels.ts';
import { cutSchedule } from './audio-range.ts';
import { clipEnd, clipPlaces, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  AudioGroup,
  AudioTrack,
  EditTimeline,
  GameplayAudioClip,
  MediaAudioClip,
  SongClip,
  VideoClip,
} from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { minCurve, rampDown, rampUp } from './gain-curve.ts';
import { DEFAULT_AUDIO_MIX } from '../export/job.ts';
import { gameplayAudioPair } from './links.ts';
import { playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import { effectiveTransition, trackJoins } from './transition.ts';
import type { EffectiveTransition } from './transition.ts';

export interface AudioScheduleOptions {
  /** True for the preview: solo applies (the export always ignores it). */
  preview: boolean;
  /** The soloed audio tracks' ids (the preview only). */
  solo: ReadonlySet<string>;
  /** Only video ms `[start, end)`, with the video's fades at its ends; null for the whole video. */
  range: { start: number; end: number } | null;
  /** The hashes of missing files: their clips are left out (silent). */
  offline: ReadonlySet<string>;
  /**
   * The elements of the layout (element id → type and file), for a sound clip whose source is an
   * element (`source.kind: 'element'`): the schedule needs the element's video file (`media.asset`)
   * and its type, which the time line does not hold. `asset` is null for an element without a file.
   */
  elements: ReadonlyMap<string, { type: ElementType; asset: AssetRef | null }>;
  /** The project's frame length, ms (a transition under two frames is a cut). */
  frameMs: number;
  /**
   * The whole video's fade in at its start, ms: the master curve rises over this. Applies only
   * when the video starts with a gameplay clip (as the export's does), or when `range` starts
   * after 0 (the span must not begin with a click). Default: the export's, `DEFAULT_AUDIO_MIX`.
   */
  fadeInMs?: number;
  /** The fade out at the video's end (the range's end with a `range`), ms. Default as `fadeInMs`. */
  fadeOutMs?: number;
}

/** A linear gain over video time: `constant` times every curve; exactly 1 (no curves) at 0 dB. */
export interface Level {
  constant: number;
  curves: GainCurve[];
}

/**
 * A gameplay item's wind-down (the classic failure): over `total` ms of video the speed, and the
 * pitch with it, falls linearly from `source.rate` to 0. The item starts `elapsed` ms into it (0,
 * unless a `range` cut off its start), so `t` ms into the item the speed is
 * `rate · (1 − (elapsed + t) / total)`, and `source.from` is the source position at the item's
 * start (a cut moves it along the falling speed, not along a steady one).
 */
export interface WindDown {
  elapsed: number;
  total: number;
}

export interface AudioSchedule {
  durationMs: number;
  /**
   * The whole mix's gain over the video's time: its fade in and out (see `fadeInMs`,
   * `fadeOutMs`); the schedule's other levels do not include it. Loudness normalisation is the
   * mixer's.
   */
  master: GainCurve;
  /** Gameplay sound: each a source range played at a steady rate (or muted, in a fast-forward) at a time of the video, with its gains. */
  gameplay: {
    clipId: string;
    track: string;
    at: number;
    duration: number;
    source: { from: number; rate: number };
    kind: 'play' | 'fail';
    /** The classic failure's wind-down, else null. */
    windDown: WindDown | null;
    level: Level;
    stems: { music: Level; hitsounds: Level; effects: Level };
  }[];
  /**
   * One-off sounds: a fast-forward's whoosh, the skin's failsound. The whoosh is synthesised over
   * its `duration` (the fast-forward's window); a sample such as the failsound has `duration` 0
   * (it plays whole). `offset`: ms of the sound already gone before `at` (a `range` cut into the
   * whoosh), else 0 — the mixer starts the whoosh that far in.
   */
  oneShots: {
    at: number;
    duration: number;
    offset: number;
    sample: 'whoosh' | 'failsound';
    level: Level;
  }[];
  songs: {
    clipId: string;
    at: number;
    duration: number;
    from: number;
    speed: 'normal' | 'play';
    level: Level;
  }[];
  media: {
    clipId: string;
    asset: AssetRef;
    at: number;
    duration: number;
    inPoint: number;
    loop: boolean;
    level: Level;
    /**
     * Where it is silent with its picture: the fast-forwards and time skips of the track its
     * linked video clip follows. The mixer ramps rather than cutting hard (the export's media
     * sound fades 40 ms, `MEDIA_FADE_MS`, inside the part that sounds at each stop and start).
     */
    silentDuring: { at: number; duration: number }[];
  }[];
}

/** The classic failure effect's sound fades in and out this long at its ends, ms. */
const FAIL_EDGE_MS = 40;
/** The freeze failure's sound fades out over this long from the fail, ms. */
const FREEZE_FADE_MS = 500;

type PlayAudio = Extract<GameplayAudioClip, { part: 'play' }>;
type FailAudio = Extract<GameplayAudioClip, { part: 'fail' }>;
type Schedule = AudioSchedule;

/** What the entries of one schedule are made from. */
interface Context {
  timeline: Readonly<EditTimeline>;
  facts: Readonly<PlayFacts>;
  options: Readonly<AudioScheduleOptions>;
  places: ReturnType<typeof clipPlaces>;
  groups: Map<string, AudioGroup>;
  /** Whether the preview's solo is on (some soloed track exists). */
  soloOn: boolean;
  silent: Map<string, { at: number; duration: number }[]>;
  /** The mixed failure sounds of a known style: where the gameplay sound that ends there joins them. */
  failJoins: FailJoin[];
  /** Where the mixed gameplay sounds end (video ms): a failure sound that starts there follows one. */
  playEnds: number[];
}

/** A failure sound that the gameplay sound before it flows into. */
interface FailJoin {
  start: number;
  style: 'classic' | 'freeze';
  /** The length of the classic effect's crossfade, ms (unused by a freeze). */
  edge: number;
}

/** How long the video is: the end of its last clip. */
function videoLength(timeline: Readonly<EditTimeline>): number {
  let length = 0;
  for (const track of timeline.video) {
    for (const clip of track.clips) length = Math.max(length, clipEnd(clip, timeline.clockRate));
  }
  return length;
}

/** Whether the first enabled picture of the video is gameplay (the export fades in only then). */
function startsWithGameplay(timeline: Readonly<EditTimeline>): boolean {
  let first: Readonly<VideoClip> | null = null;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (!clip.disabled && (first === null || clip.start < first.start)) first = clip;
    }
  }
  return first?.kind === 'gameplay';
}

/** The master curve of the span `[from, to)` of the video (in the span's own time, from 0). */
function masterCurve(
  timeline: Readonly<EditTimeline>,
  options: Readonly<AudioScheduleOptions>,
  from: number,
  to: number,
): GainCurve {
  const length = to - from;
  const fadeInMs = options.fadeInMs ?? DEFAULT_AUDIO_MIX.fadeInMs;
  const fadeOutMs = options.fadeOutMs ?? DEFAULT_AUDIO_MIX.fadeOutMs;
  const fadeIn =
    from > 0 || startsWithGameplay(timeline) ? rampUp(0, Math.min(fadeInMs, length)) : [];
  return minCurve(fadeIn, rampDown(Math.max(0, length - fadeOutMs), length));
}

/** Whether `track` is mixed: not muted (itself or by its group) and, with solo on, soloed. */
function audible(ctx: Context, track: Readonly<AudioTrack>): boolean {
  if (track.muted) return false;
  if (track.group !== null && ctx.groups.get(track.group)?.muted === true) return false;
  return !ctx.soloOn || ctx.options.solo.has(track.id);
}

/** Where a clip's gains apply: its own span (for fades) and the span its sound covers. */
interface Span {
  start: number;
  end: number;
  at: number;
  last: number;
}

/**
 * The level of a clip: its track's volume × its group's × its gain × its fades × its volume line
 * (`toVideo` maps the line's source time to video time), and the `extra` curves.
 */
function clipLevel(
  ctx: Context,
  track: Readonly<AudioTrack>,
  clip: Readonly<AudioClip>,
  span: Span,
  toVideo: (sourceTime: number) => number,
  extra: readonly GainCurve[],
) {
  const group = track.group === null ? undefined : ctx.groups.get(track.group);
  const ofGroup: SpanGain =
    group === undefined ? { constant: 1, curve: [] } : groupVolumeGain(group, span.at, span.last);
  const line = volumeLineGain(clip.volume, toVideo, span.at, span.last);
  return levelOf(dbGain(track.volumeDb) * dbGain(clip.gainDb) * ofGroup.constant * line.constant, [
    ofGroup.curve,
    rampUp(span.start, span.start + clip.fadeInMs),
    rampDown(span.end - clip.fadeOutMs, span.end),
    line.curve,
    ...extra,
  ]);
}

/** The gameplay clip a gameplay audio clip plays for, by the id of the audio clip (null: it plays alone). */
function pairsOf(ctx: Context): Map<string, string> {
  const frameMs = ctx.options.frameMs;
  const pairs = new Map<string, string>();
  for (const track of ctx.timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind !== 'gameplayAudio' || clip.part !== 'play') continue;
      const picture = gameplayAudioPair(ctx.timeline, clip.id, frameMs, ctx.places);
      if (picture !== null) pairs.set(picture, clip.id);
    }
  }
  return pairs;
}

/** The joins between two gameplay clips whose sounds are both paired, by the id of each side's clip. */
function pairedJoins(ctx: Context, pairs: ReadonlyMap<string, string>) {
  const into = new Map<string, EffectiveTransition>();
  const outOf = new Map<string, EffectiveTransition>();
  const context = { facts: ctx.facts, frameMs: ctx.options.frameMs };
  for (const track of ctx.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'gameplay' || clip.transitionIn === null) continue;
      const join = effectiveTransition(ctx.timeline, clip.id, context);
      if (join === null || !pairs.has(join.left) || !pairs.has(join.right)) continue;
      into.set(join.right, join);
      outOf.set(join.left, join);
    }
  }
  return { into, outOf };
}

function addPlay(
  ctx: Context,
  out: Schedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<PlayAudio>,
  join: { into: EffectiveTransition | null; outOf: EffectiveTransition | null },
): void {
  const { facts } = ctx;
  const rate = ctx.timeline.clockRate;
  const length = (clip.outPoint - clip.inPoint) / rate;
  const end = clip.start + length;
  const roomBefore = Math.max(0, (clip.inPoint - facts.play.start) / rate);
  const roomAfter = Math.max(0, (playEnd(facts.play) - clip.outPoint) / rate);
  // Only a sound paired with a picture is shaped by that picture's joins (`join` is null otherwise).
  const lead: Edge = leadEdge(clip.start, length, join.into, roomBefore);
  // A failure's sound that starts here carries on from this one (see `failTailEdge`).
  const failing = ctx.failJoins.find((fail) => Math.abs(fail.start - end) <= TIME_EPSILON);
  const tail: Edge =
    failing === undefined
      ? tailEdge(end, length, join.outOf, roomAfter)
      : failTailEdge(end, failing.style, failing.edge);
  if (!(tail.at - lead.at > TIME_EPSILON)) return;
  const span = { start: clip.start, end, at: lead.at, last: tail.at };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) / rate;
  out.gameplay.push({
    clipId: clip.id,
    track: track.id,
    at: lead.at,
    duration: tail.at - lead.at,
    source: { from: clip.inPoint + (lead.at - clip.start) * rate, rate },
    kind: 'play',
    windDown: null,
    level: clipLevel(ctx, track, clip, span, toVideo, [...lead.curves, ...tail.curves]),
    stems: stemsOf(clip),
  });
}

function stemsOf(clip: Readonly<GameplayAudioClip>) {
  return {
    music: constantLevel(dbGain(clip.stems.musicDb)),
    hitsounds: constantLevel(dbGain(clip.stems.hitsoundsDb)),
    effects: constantLevel(dbGain(clip.stems.effectsDb)),
  };
}

/** The style of the failure effect a failure sound goes with: its link's, else one starting with it. */
function failStyle(ctx: Context, clip: Readonly<FailAudio>): 'classic' | 'freeze' | null {
  const link = ctx.timeline.links.find((candidate) => candidate.audio === clip.id);
  const linked = link === undefined ? undefined : ctx.places.get(link.video);
  if (linked?.kind === 'video' && linked.clip.kind === 'fail') return linked.clip.style;
  for (const track of ctx.timeline.video) {
    for (const candidate of track.clips) {
      if (candidate.kind === 'fail' && Math.abs(candidate.start - clip.start) <= TIME_EPSILON) {
        return candidate.style;
      }
    }
  }
  return null;
}

/** Finds the mixed failure sounds and gameplay sounds, for the joins between them. */
function collectFailJoins(ctx: Context): void {
  const rate = ctx.timeline.clockRate;
  for (const track of ctx.timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'gameplayAudio') continue;
      if (clip.part === 'play') {
        ctx.playEnds.push(clip.start + (clip.outPoint - clip.inPoint) / rate);
        continue;
      }
      const style = failStyle(ctx, clip);
      if (style === null) continue;
      const edge = Math.min(FAIL_EDGE_MS, clip.duration / 2);
      ctx.failJoins.push({ start: clip.start, style, edge });
    }
  }
}

function addFail(
  ctx: Context,
  out: Schedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<FailAudio>,
): void {
  const { facts } = ctx;
  const end = clip.start + clip.duration;
  const style = failStyle(ctx, clip);
  const edge = Math.min(style === 'classic' ? FAIL_EDGE_MS : ALONE_FADE_MS, clip.duration / 2);
  // A freeze that follows gameplay sound carries it on: no fade in, only the 500 ms fade out.
  const followsPlay = ctx.playEnds.some((at) => Math.abs(at - clip.start) <= TIME_EPSILON);
  const shape =
    style === 'freeze'
      ? [
          ...(followsPlay ? [] : [rampUp(clip.start, clip.start + edge)]),
          rampDown(clip.start, clip.start + Math.min(FREEZE_FADE_MS, clip.duration)),
        ]
      : [rampUp(clip.start, clip.start + edge), rampDown(end - edge, end)];
  const span = { start: clip.start, end, at: clip.start, last: end };
  // The volume points of a failure's sound are ms from its start.
  const toVideo = (time: number): number => clip.start + time;
  out.gameplay.push({
    clipId: clip.id,
    track: track.id,
    at: clip.start,
    duration: clip.duration,
    source: { from: facts.play.failTime ?? playEnd(facts.play), rate: ctx.timeline.clockRate },
    kind: 'fail',
    windDown: style === 'classic' ? { elapsed: 0, total: clip.duration } : null,
    level: clipLevel(ctx, track, clip, span, toVideo, shape),
    stems: stemsOf(clip),
  });
  // The skin's failsound is an effect; it follows the clip's own gains but not the music's shape.
  const plain = clipLevel(ctx, track, clip, span, toVideo, []);
  out.oneShots.push({
    at: clip.start,
    duration: 0,
    offset: 0,
    sample: 'failsound',
    level: { constant: plain.constant * dbGain(clip.stems.effectsDb), curves: plain.curves },
  });
}

function addSong(
  ctx: Context,
  out: Schedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<SongClip>,
): void {
  const rate = ctx.timeline.clockRate;
  const end = clip.start + clip.duration;
  const scale = clip.speed === 'play' ? 1 / rate : 1;
  const span = { start: clip.start, end, at: clip.start, last: end };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) * scale;
  out.songs.push({
    clipId: clip.id,
    at: clip.start,
    duration: clip.duration,
    from: clip.inPoint,
    speed: clip.speed,
    level: clipLevel(ctx, track, clip, span, toVideo, []),
  });
}

/** The windows of the track `trackId` where its picture is gone: its fast-forwards and time skips. */
function silentWindowsOf(ctx: Context, trackId: string): { at: number; duration: number }[] {
  const known = ctx.silent.get(trackId);
  if (known !== undefined) return known;
  const track = ctx.timeline.video.find((candidate) => candidate.id === trackId);
  const windows: { at: number; duration: number }[] = [];
  if (track !== undefined) {
    const joins = trackJoins(track, ctx.timeline.clockRate, ctx.options.frameMs);
    for (const join of joins.values()) {
      if (join.kind === 'fastForward' || join.kind === 'timeJump') {
        windows.push({ at: join.cut - join.duration / 2, duration: join.duration });
      }
    }
  }
  windows.sort((a, b) => a.at - b.at);
  ctx.silent.set(trackId, windows);
  return windows;
}

function addMedia(
  ctx: Context,
  out: Schedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<MediaAudioClip>,
): void {
  const { options } = ctx;
  let asset = null;
  if (clip.source.kind === 'asset') asset = clip.source.asset;
  else {
    const element = options.elements.get(clip.source.elementId);
    if (element?.type === 'video') asset = element.asset;
  }
  if (asset === null || options.offline.has(asset.sha256)) return;
  const end = clip.start + clip.duration;
  const link = ctx.timeline.links.find((candidate) => candidate.audio === clip.id);
  const partner = link === undefined ? undefined : ctx.places.get(link.video);
  const follows =
    partner?.kind === 'video' && partner.clip.kind === 'element' ? partner.clip.follows : null;
  // The windows that do not meet the clip are dropped when the schedule is cut to its span.
  const silentDuring = follows === null ? [] : silentWindowsOf(ctx, follows);
  const span = { start: clip.start, end, at: clip.start, last: end };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint);
  out.media.push({
    clipId: clip.id,
    asset,
    at: clip.start,
    duration: clip.duration,
    inPoint: clip.inPoint,
    loop: clip.loop,
    level: clipLevel(ctx, track, clip, span, toVideo, []),
    silentDuring: silentDuring.map((window) => ({ ...window })),
  });
}

/** The whoosh of a fast-forward: as loud as the track of the first of the joined sounds that is mixed. */
function addWhoosh(
  ctx: Context,
  out: Schedule,
  join: Readonly<EffectiveTransition>,
  pairs: ReadonlyMap<string, string>,
): void {
  const at = join.cut - join.duration / 2;
  for (const side of [join.left, join.right]) {
    const place = ctx.places.get(pairs.get(side)!);
    if (place?.kind !== 'audio' || place.clip.disabled || !audible(ctx, place.track)) continue;
    const group = place.track.group === null ? undefined : ctx.groups.get(place.track.group);
    const ofGroup =
      group === undefined
        ? { constant: 1, curve: [] }
        : groupVolumeGain(group, at, at + join.duration);
    out.oneShots.push({
      at,
      duration: join.duration,
      offset: 0,
      sample: 'whoosh',
      level: levelOf(dbGain(place.track.volumeDb) * ofGroup.constant, [ofGroup.curve]),
    });
    return;
  }
}

/**
 * The schedule of `timeline` for `facts`: the sounds of the enabled clips of the tracks that are
 * mixed, in the order of the tracks, then by time.
 *
 * - **Gameplay sound** of a clip paired with a gameplay clip (linked, in sync, same range)
 *   follows that picture's joins with a neighbour whose sound is paired too: a cut crosses over
 *   20 ms either side in equal power; a fade fades the left sound out over the window's first
 *   half and the right one in over its second; a crossfade crosses both in equal power across the
 *   window (a part past the play's extent is silent); a fast-forward and a time skip leave the
 *   window silent (the sounds end and start 40 ms ramps outside it), the fast-forward adds a
 *   whoosh and the time skip fades the right sound in over the window's last 500 ms or half of
 *   it. Any other gameplay sound plays alone with 20 ms fades.
 * - **Failure**: a gameplay sound that ends where a mixed failure sound (of a known style) starts
 *   flows into it without a gap or a click. `freeze`: it ends without a fade and the failure's
 *   sound, with no fade in, goes on from it (then fades out over 500 ms); `classic`: it plays on
 *   40 ms into the effect, a linear crossfade with the failure's sound fading in (the two gains
 *   sum to 1). A failure's sound with no gameplay sound before it fades in over 20 ms (a classic:
 *   40 ms).
 * - **Levels** multiply: the track, its audio group, the clip's gain, its fades, its volume line,
 *   and the shapes above; 0 dB is exactly 1 and makes no curve.
 * - **Media sound** whose linked picture is an element following a track is silent in that
 *   track's fast-forwards and time skips; one whose file is missing (`options.offline`) is left out.
 * - **Master**: the whole mix fades in and out (`fadeInMs`, `fadeOutMs`); with a `range`, at both
 *   ends of that span.
 * - Only video time `[0, length)` is scheduled; with a `range`, that span of it, as time 0 on.
 *
 * Pure: the same input gives the same schedule.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function audioSchedule(
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlayFacts>,
  options: Readonly<AudioScheduleOptions>,
): AudioSchedule {
  const total = videoLength(timeline);
  let from = 0;
  let to = total;
  if (options.range !== null) {
    const { start, end } = options.range;
    if (!(Number.isFinite(start) && Number.isFinite(end) && end > start)) {
      throw new RangeError(`Invalid range ${start}–${end}`);
    }
    from = Math.min(total, Math.max(0, start));
    to = Math.min(total, Math.max(from, end));
  }
  const groups = new Map<string, AudioGroup>();
  for (const group of timeline.groups) if (group.kind === 'audio') groups.set(group.id, group);
  const ctx: Context = {
    timeline,
    facts,
    options,
    places: clipPlaces(timeline),
    groups,
    soloOn: options.preview && timeline.audio.some((track) => options.solo.has(track.id)),
    silent: new Map(),
    failJoins: [],
    playEnds: [],
  };
  collectFailJoins(ctx);
  const pairs = pairsOf(ctx);
  const joins = pairedJoins(ctx, pairs);
  const audioOfPicture = new Map([...pairs].map(([picture, sound]) => [sound, picture]));
  const out: Schedule = {
    durationMs: total,
    master: [],
    gameplay: [],
    oneShots: [],
    songs: [],
    media: [],
  };

  for (const join of new Set(joins.into.values())) {
    if (join.kind === 'fastForward') addWhoosh(ctx, out, join, pairs);
  }
  for (const track of timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      switch (clip.kind) {
        case 'gameplayAudio':
          if (clip.part === 'fail') addFail(ctx, out, track, clip);
          else {
            const picture = audioOfPicture.get(clip.id);
            addPlay(ctx, out, track, clip, {
              into: picture === undefined ? null : (joins.into.get(picture) ?? null),
              outOf: picture === undefined ? null : (joins.outOf.get(picture) ?? null),
            });
          }
          break;
        case 'song':
          addSong(ctx, out, track, clip);
          break;
        case 'media':
          addMedia(ctx, out, track, clip);
          break;
      }
    }
  }
  // `sort` is stable: sounds that start together keep the order of their tracks.
  out.gameplay.sort((a, b) => a.at - b.at);
  out.oneShots.sort((a, b) => a.at - b.at);
  out.songs.sort((a, b) => a.at - b.at);
  out.media.sort((a, b) => a.at - b.at);
  return cutSchedule(out, from, to, timeline.clockRate, masterCurve(timeline, options, from, to));
}
