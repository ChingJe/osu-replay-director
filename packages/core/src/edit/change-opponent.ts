import { copyData } from '../field-checks.ts';
import type { ReplayPlay } from '../library/project-play.ts';
import { atItsEnd } from './at-its-end.ts';
import { isBeatmapVideoTrack } from './beatmap-video.ts';
import { elementClipsOf } from './element-look.ts';
import { songOfCard } from './card-clips.ts';
import { fileLimit, hasSpeed } from './clip-speed.ts';
import type { FileLengths } from './clip-speed.ts';
import { clipEnd, clipPlaces, fitFades, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  FailClip,
  GameplayAudioClip,
  PlayfieldClip,
  SceneClip,
  SongClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { joinFailSounds, partFailSounds } from './fail-sound-track.ts';
import { fitTimelineToPlay } from './fit-play.ts';
import { takenIds, uniqueId } from './ids.ts';
import { linkOf, withoutClips } from './links.ts';
import { lengthLimits } from './length-limits.ts';
import { MIN_CLIP_MS } from './limits.ts';
import { failClip, gameplayAudioClip } from './media-clips.ts';
import { linkOfNew, sortLinksById } from './play-clips.ts';
import { movePlaySide } from './play-side.ts';
import { extentOf, extentOfAll, factsOf, playField, playOf } from './plays.ts';
import type { PlaysFacts } from './plays.ts';
import { playfieldTimeAt, readsReplay } from './replay.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';
import { cardsOf } from './rule-transitions.ts';
import type { TimelineRules } from './rules.ts';
import { settleTimelineTransitions } from './settle-transitions.ts';
import { structureTracks } from './structure-tracks.ts';
import { transitionWriter } from './transition-writer.ts';
import { renamePlays } from './two-plays-names.ts';
import type { PlayNames } from './two-plays-names.ts';

type AnyClip = VideoClip | AudioClip;
type PlaySound = Extract<GameplayAudioClip, { part: 'play' }>;

const SECOND = 2;

export interface OpponentChange {
  readonly replay: ReplayPlay;
  readonly facts: { readonly was: PlaysFacts; readonly now: PlaysFacts };
  readonly names: { readonly was: PlayNames; readonly now: PlayNames };
  /** How the new play fails, if it does, and whether the song runs on under the results. */
  readonly rules: Readonly<TimelineRules>;
  readonly files: FileLengths;
}

/**
 * `timeline`, of two plays, with another replay as the second. Everything keeps its place and look
 * and is fitted to the new play as when the range of a replay changes.
 */
export function withOpponent(
  timeline: Readonly<EditTimeline>,
  { replay, facts, names, rules, files }: OpponentChange,
): EditTimeline {
  const before = copyData(timeline) as EditTimeline;
  for (const other of before.others ?? []) other.replay = { ...replay };
  renamePlays(before, names.was, names.now);
  const failed = (plays: PlaysFacts): boolean => factsOf(plays, SECOND).play.failTime !== null;
  if (!failed(facts.now)) removeFailure(before);
  partFailSounds(before, names.now);
  const after = fitTimelineToPlay(before, facts.now);
  joinFailSounds(after, names.now);
  if (failed(facts.now) && !failed(facts.was)) addFailure(after, rules.failure);
  keepVideoInStep(timeline, after);
  endWithPictures(timeline, after, files);
  followEnd(timeline, after, rules);
  coverBoth(timeline, after, files);
  endWithRest(timeline, after, files);
  movePlaySide(timeline, after);
  endInFile(timeline, after, files);
  return after;
}

/** When the pictures of the plays are in the video: `end` of the last, `playsEnd` without a failure effect. */
function shownIn(timeline: Readonly<EditTimeline>) {
  const clips = timeline.video.flatMap((track) => track.clips).filter(({ disabled }) => !disabled);
  const ends = (kinds: readonly string[]): number =>
    Math.max(
      ...clips
        .filter(({ kind }) => kinds.includes(kind))
        .map((clip) => clipEnd(clip, timeline.clockRate)),
    );
  const fields = clips.filter((clip) => clip.kind === 'playfield');
  return {
    first: fields.toSorted((a, b) => a.start - b.start)[0],
    playsEnd: ends(['playfield']),
    end: ends(['playfield', 'fail']),
  };
}

/** The song while it goes on to the end of the plays, in step with one: the user neither cut nor moved it. */
function songToTheEnd(timeline: Readonly<EditTimeline>): PlaySound | undefined {
  const rate = timeline.clockRate;
  const originOf = ({ start, inPoint }: Readonly<PlaySound | PlayfieldClip>): number =>
    start - inPoint / rate;
  const fields = timeline.video
    .flatMap(({ clips }) => clips)
    .filter((clip) => clip.kind === 'playfield' && !clip.disabled) as PlayfieldClip[];
  const { end } = extentOfAll(timeline);
  return timeline.audio
    .flatMap(({ clips }) => clips)
    .find(
      (clip): clip is PlaySound =>
        clip.kind === 'gameplayAudio' &&
        clip.part === 'play' &&
        playOf(clip) === 1 &&
        !clip.disabled &&
        at(clip.outPoint, end) &&
        fields.some((field) => at(originOf(field), originOf(clip))),
    );
}

const inOrder = <C extends AnyClip>(clips: readonly C[]): C[] =>
  clips.toSorted((a, b) => a.start - b.start);

/** Ends `clip` after `length` video ms, with the fades that fit in it. */
function lastFor(clip: AnyClip, length: number, rate: number): void {
  if ('outPoint' in clip) clip.outPoint = clip.inPoint + length * rate;
  else clip.duration = length;
  fitFades(clip, length);
}

const at = (time: number, moment: number): boolean => Math.abs(time - moment) <= TIME_EPSILON;

/** When what lasts as long as the plays in `timeline` is over: with their pictures, at `end`, or with {@link songToTheEnd}. */
function endsOfPlays(timeline: Readonly<EditTimeline>, end: number): number[] {
  const song = songToTheEnd(timeline);
  return song === undefined ? [end] : [end, clipEnd(song, timeline.clockRate)];
}

/** {@link endsOfPlays} for what ends with the last picture of a play: where the failure effect starts, too, though the user cut the picture before it. */
function endsOfPictures(timeline: Readonly<EditTimeline>): number[] {
  const { playsEnd, end } = shownIn(timeline);
  const failures = timeline.video
    .flatMap(({ clips }) => clips)
    .filter((clip) => clip.kind === 'fail' && !clip.disabled)
    .filter((clip) => at(clipEnd(clip, timeline.clockRate), end));
  return [...endsOfPlays(timeline, playsEnd), ...failures.map(({ start }) => start)];
}

/**
 * What ended with the last picture of the plays ends with the last picture now, and what was over
 * by then still is: the fit gives it the length of the play it reads, whose picture the user may
 * have cut short.
 */
function endWithPictures(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  files: FileLengths,
): void {
  const now = shownIn(after);
  if (now.first === undefined) return;
  const by = shownIn(before).playsEnd;
  endAsBefore(before, after, files, { with: endsOfPictures(before), by, now: now.playsEnd });
}

/** The same for what lasted up to the results, or as long as the last background without them. */
function endWithRest(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  files: FileLengths,
): void {
  const rate = after.clockRate;
  const results = cardsOf(before, ['results'])[0]?.clip;
  const last =
    results ??
    before.video
      .flatMap(({ clips }) => clips)
      .filter(({ kind, disabled }) => kind === 'background' && !disabled)
      .toSorted((a, b) => clipEnd(b, rate) - clipEnd(a, rate))[0];
  const kept = last && clipPlaces(after).get(last.id)?.clip;
  if (last === undefined || kept === undefined || shownIn(after).first === undefined) return;
  const overAt = (clip: Readonly<AnyClip>): number =>
    results === undefined ? clipEnd(clip, rate) : clip.start;
  const by = overAt(last);
  const withPictures = endsOfPictures(before).some((end) => at(by, end));
  endAsBefore(before, after, files, { with: withPictures ? [] : [by], by, now: overAt(kept) });
}

/** Whether `clip` lasts as the plays do: their sound, what shows a play or is under them. */
function followsPlays(clip: Readonly<AnyClip>, track: Readonly<VideoTrack | AudioTrack>): boolean {
  if (clip.kind === 'gameplayAudio') return clip.part === 'play';
  return (clip.kind === 'element' && readsReplay(clip)) || isUnderPlays(clip, track);
}

/** A moment of the video before, and the one it is `now`. */
interface Moment {
  /** What ended at one of these ends at `now`. */
  readonly with: readonly number[];
  /** What was over by this is over by `now`. */
  readonly by: number;
  readonly now: number;
}

/** Ends what {@link followsPlays} where it ended in `before`, as `moment` says. */
function endAsBefore(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  files: FileLengths,
  { with: ends, by, now }: Moment,
): void {
  const rate = after.clockRate;
  const olds = clipPlaces(before);
  for (const track of [...after.video, ...after.audio]) {
    const clips = track.clips as AnyClip[];
    for (const [n, clip] of clips.entries()) {
      const old = olds.get(clip.id)?.clip;
      if (old === undefined || !followsPlays(clip, track)) continue;
      const wasOver = clipEnd(old, rate);
      const together = ends.some((end) => at(wasOver, end));
      const late = clipEnd(clip, rate) - now;
      if (together && late < 0 && clip.kind === 'element') {
        const next = clips[n + 1]?.start ?? Infinity;
        const end = Math.min(now, next, fileEnd(files, clip));
        clip.duration = Math.max(clip.duration, end - clip.start);
      }
      if (late <= TIME_EPSILON || (!together && wasOver > by + TIME_EPSILON)) continue;
      const length = now - clip.start;
      if (length < lengthLimits(clip, rate).minVideoMs) clip.disabled = true;
      else lastFor(clip, length, rate);
    }
  }
}

/**
 * The results, with all that comes with them or later, stay where the plays are over, or after it:
 * the fit knows nothing of a failure effect that came or went. The song goes on under them from a
 * play that was passed, and not after a failure effect.
 */
function followEnd(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  rules: Readonly<TimelineRules>,
): void {
  const [was, now] = [shownIn(before), shownIn(after)];
  const ends = endsOfPlays(before, was.end);
  const wasOver = (time: number): boolean => ends.some((end) => at(time, end));
  const old = cardsOf(before, ['results']).find(
    ({ clip }) => clip.start >= was.end - TIME_EPSILON || wasOver(clip.start),
  )?.clip;
  const card = old && (clipPlaces(after).get(old.id)?.clip as SceneClip | undefined);
  if (old === undefined || card === undefined || now.first === undefined) return;
  const start = wasOver(old.start) ? now.end : Math.max(card.start, now.end);
  shiftFrom(after, card.start, start, (clip, track) => {
    const own = clipPlaces(before).get(clip.id)?.clip;
    const covers =
      own !== undefined && isUnderPlays(clip, track) && wasOver(clipEnd(own, before.clockRate));
    return covers ? Math.max(clip.start + MIN_CLIP_MS, now.end) : clipEnd(clip, after.clockRate);
  });

  const [heard, hears] = [songOver(before), songOver(after)];
  const songs = after.audio.flatMap(({ clips }) => clips).filter((clip) => clip.kind === 'song');
  const underCard = songs.filter((clip) => at(clip.start, card.start));
  const goesOnFrom = (beatmapTime: number): SongClip | undefined =>
    underCard.find(({ speed, inPoint }) => speed === 'play' && at(inPoint, beatmapTime));
  const passed = now.end - now.playsEnd <= TIME_EPSILON;
  const wentOn = was.end - was.playsEnd <= TIME_EPSILON || heard.end > was.end + TIME_EPSILON;
  if (wentOn) {
    const fromSong = goesOnFrom(heard.beatmapTime);
    const on = fromSong ?? goesOnFrom(extentOfAll(before).end);
    if (on === undefined) return;
    if (!passed) dropSong(after, on);
    else on.inPoint = fromSong === undefined ? extentOfAll(after).end : hears.beatmapTime;
  } else if (passed && underCard.length === 0 && rules.outro.music === 'continue') {
    addSong(after, card, hears.beatmapTime, rules);
  }
}

/** Where the song of the plays stops: `end` in the video, or the end of the plays where it is not heard. */
function songOver(timeline: Readonly<EditTimeline>): { end: number; beatmapTime: number } {
  const rate = timeline.clockRate;
  const last = timeline.audio
    .flatMap(({ clips }) => clips)
    .filter((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play')
    .filter((clip) => playOf(clip) === 1 && !clip.disabled)
    .toSorted((a, b) => clipEnd(b, rate) - clipEnd(a, rate))[0] as PlaySound | undefined;
  return last === undefined
    ? { end: 0, beatmapTime: extentOfAll(timeline).end }
    : { end: clipEnd(last, rate), beatmapTime: last.outPoint };
}

/**
 * Moves what starts at `from` or later, and shows no play that is on before `to`, by as much as
 * brings `from` to `to`; earlier only as far as what stays on each track lets it, which ends at
 * `endOf`.
 */
function shiftFrom(
  timeline: EditTimeline,
  from: number,
  to: number,
  endOf: (clip: Readonly<AnyClip>, track: Readonly<VideoTrack | AudioTrack>) => number,
): void {
  const goes = (clip: Readonly<AnyClip>): boolean => {
    const ofPlay = ['playfield', 'fail', 'gameplayAudio'].includes(clip.kind);
    return clip.start >= (ofPlay ? Math.max(from, to) : from) - TIME_EPSILON;
  };
  const moved: AnyClip[] = [];
  let by = to - from;
  for (const track of [...timeline.video, ...timeline.audio]) {
    const clips = track.clips as AnyClip[];
    const first = clips.findIndex(goes);
    if (first === -1) continue;
    moved.push(...clips.filter(goes));
    if (first > 0) by = Math.max(by, endOf(clips[first - 1]!, track) - clips[first]!.start);
  }
  for (const clip of moved) clip.start += by;
}

function dropSong(timeline: EditTimeline, song: Readonly<SongClip>): void {
  timeline.links = withoutClips(timeline.links, new Set([song.id]));
  for (const track of timeline.audio) {
    track.clips = track.clips.filter(({ id }) => id !== song.id);
  }
}

/** The song from the beatmap time `from` under `card`, where a new video has it, if its track has room. */
function addSong(
  timeline: EditTimeline,
  card: Readonly<SceneClip>,
  from: number,
  rules: Readonly<TimelineRules>,
): void {
  const song = songOfCard(card, from, rules);
  const end = clipEnd(song, timeline.clockRate);
  const track = timeline.audio.find(({ id }) => id === structureTracks(timeline).cardMusic);
  const taken = track?.clips.some(
    (clip) =>
      clip.start < end - TIME_EPSILON &&
      clipEnd(clip, timeline.clockRate) > song.start + TIME_EPSILON,
  );
  if (track === undefined || taken) return;
  song.id = uniqueId(takenIds(timeline), song.id);
  track.clips = inOrder([...track.clips, song]);
  const link = linkOf(timeline, card.id);
  if (link === undefined) timeline.links.push(linkOfNew(card, song));
  else link.clips = [...link.clips, song.id].sort();
  sortLinksById(timeline.links);
}

/** The beatmap's video shows the frames it showed at each beatmap time, wherever the plays start now. */
function keepVideoInStep(before: Readonly<EditTimeline>, after: EditTimeline): void {
  const momentAt = (timeline: Readonly<EditTimeline>, t: number): number | null =>
    playfieldTimeAt(timeline, t, 1) ?? playfieldTimeAt(timeline, t, SECOND);
  const rate = after.clockRate;
  const olds = new Map(before.video.flatMap(({ clips }) => clips.map((clip) => [clip.id, clip])));
  for (const clip of after.video.filter(isBeatmapVideoTrack).flatMap(({ clips }) => clips)) {
    const old = olds.get(clip.id);
    if (clip.kind !== 'element' || clip.type !== 'video' || clip.media.speed !== rate) continue;
    if (old?.kind !== 'element') continue;
    const [was, now] = [momentAt(before, old.start), momentAt(after, clip.start)];
    if (was === null || now === null) continue;
    const inPoint = old.media.inPoint + now - was;
    clip.media.inPoint = Math.max(0, inPoint);
    const late = Math.max(0, -inPoint) / rate;
    clip.start += late;
    lastFor(clip, Math.max(MIN_CLIP_MS, clip.duration - late), rate);
  }
}

/** The video time the file of `clip` ends at; Infinity for a clip without an end of its own. */
function fileEnd(files: FileLengths, clip: Readonly<AnyClip>): number {
  if (clip.kind !== 'element' || !hasSpeed(clip)) return Infinity;
  const length = fileLimit(files, clip) ?? Infinity;
  return clip.start + (length - clip.media.inPoint) / clip.media.speed;
}

/**
 * Cuts the beatmap's video at the end of its file, unless the user held its last frame. One that
 * has nothing left to show is taken away, as a new video has none then.
 */
function endInFile(before: Readonly<EditTimeline>, after: EditTimeline, files: FileLengths): void {
  const olds = new Map(elementClipsOf(before).map((clip) => [clip.id, clip]));
  const gone = new Set<string>();
  for (const clip of elementClipsOf({ video: after.video.filter(isBeatmapVideoTrack) })) {
    const old = olds.get(clip.id);
    const length = fileEnd(files, clip) - clip.start;
    if (old === undefined || clip.duration <= length) continue;
    if (old.duration > fileEnd(files, old) - old.start + TIME_EPSILON) continue;
    if (length < MIN_CLIP_MS) gone.add(clip.id);
    else lastFor(clip, length, after.clockRate);
  }
  removeClipsAndEmptyTracks(after, gone);
  settleTimelineTransitions(after);
}

/** What a new video has under the plays from the first start to the last end. */
const isUnderPlays = (clip: Readonly<AnyClip>, track: Readonly<VideoTrack | AudioTrack>): boolean =>
  clip.kind === 'background' ||
  clip.kind === 'storyboard' ||
  clip.kind === 'storyboardAudio' ||
  (clip.kind === 'element' && clip.type === 'video' && isBeatmapVideoTrack(track));

/**
 * What is under the plays and the name of the song are of both plays. Where they lasted as long as
 * the plays in `before` (or as their file), they do in `after`; the fit has only moved them with
 * the play they read.
 */
function coverBoth(before: Readonly<EditTimeline>, after: EditTimeline, files: FileLengths): void {
  const [was, now] = [shownIn(before), shownIn(after)];
  const ends = endsOfPlays(before, was.end);
  if (was.first === undefined || now.first === undefined) return;
  const rate = after.clockRate;
  const olds = new Map(
    [...before.video, ...before.audio].flatMap(({ clips }) =>
      (clips as readonly AnyClip[]).map((clip) => [clip.id, clip]),
    ),
  );
  for (const track of [...after.video, ...after.audio]) {
    const clips = track.clips as AnyClip[];
    for (const [n, clip] of clips.entries()) {
      const old = olds.get(clip.id);
      if (old === undefined) continue;
      const earlier = clips[n - 1];
      const room = {
        start: earlier === undefined ? 0 : clipEnd(earlier, rate),
        end: clips[n + 1]?.start ?? Infinity,
      };
      if (
        isUnderPlays(clip, track) &&
        ends.some((end) => at(clipEnd(old, rate), Math.min(end, fileEnd(files, old))))
      ) {
        const length = Math.max(MIN_CLIP_MS, Math.min(now.end, room.end) - clip.start);
        lastFor(clip, length, rate);
      } else if (
        clip.kind === 'element' &&
        clip.type === 'mapInfo' &&
        at(old.start, was.first.start) &&
        at(clipEnd(old, rate), was.playsEnd)
      ) {
        const start = Math.max(now.first.start, room.start);
        const length = Math.min(now.playsEnd, room.end) - start;
        if (length < MIN_CLIP_MS) continue;
        delete clip.play;
        Object.assign(clip, playField(playOf(now.first)), { start });
        lastFor(clip, length, rate);
        clip.replay = { inPoint: now.first.inPoint + (start - now.first.start) * rate };
      }
    }
  }
}

function removeFailure(timeline: EditTimeline): void {
  const gone = [...timeline.video, ...timeline.audio]
    .flatMap((track) => track.clips as AnyClip[])
    .filter(
      (clip) => clip.kind === 'fail' || (clip.kind === 'gameplayAudio' && clip.part === 'fail'),
    )
    .filter((clip) => playOf(clip) === SECOND);
  removeClipsAndEmptyTracks(timeline, new Set(gone.map(({ id }) => id)));
}

/** Puts the failure effect and its sound after the picture that lasts to the end of the second play. */
function addFailure(
  timeline: EditTimeline,
  { effectMs, out }: Readonly<TimelineRules['failure']>,
): void {
  const rate = timeline.clockRate;
  const { end } = extentOf(timeline, SECOND);
  const isLast = (clip: Readonly<AnyClip>): clip is PlayfieldClip | PlaySound =>
    (clip.kind === 'playfield' || (clip.kind === 'gameplayAudio' && clip.part === 'play')) &&
    playOf(clip) === SECOND &&
    !clip.disabled &&
    clip.outPoint >= end - TIME_EPSILON;
  const hasRoom = (clips: readonly AnyClip[], start: number): boolean =>
    clips.every(
      (clip) =>
        clip.start >= start + effectMs - TIME_EPSILON ||
        clipEnd(clip, rate) <= start + TIME_EPSILON,
    );
  const track = timeline.video.find(({ clips }) => clips.some(isLast));
  const field = track?.clips.find((clip) => clip.kind === 'playfield' && isLast(clip)) as
    PlayfieldClip | undefined;
  if (track === undefined || field === undefined) return;
  const start = clipEnd(field, rate);
  if (!hasRoom(track.clips, start)) return;
  const taken = takenIds(timeline);
  const fail: FailClip = {
    id: uniqueId(taken, 'fail-2'),
    ...failClip(start, effectMs, field.look),
    ...playField(SECOND),
    transform: atItsEnd(field.transform),
  };
  track.clips = inOrder([...track.clips, fail]);
  transitionWriter(timeline).edge({ track, clip: fail }, 'end', out, 'failure-out');

  const link = linkOf(timeline, field.id);
  const heard = timeline.audio.flatMap(({ clips }) => clips).filter(isLast) as PlaySound[];
  const sound = heard.find(({ id }) => link?.clips.includes(id)) ?? heard[0];
  const soundTrack = timeline.audio.find(({ clips }) => clips.some((clip) => clip === sound));
  if (sound === undefined || soundTrack === undefined || !hasRoom(soundTrack.clips, start)) return;
  const failSound = {
    id: uniqueId(taken, 'fail-audio-2'),
    ...gameplayAudioClip(
      start,
      { part: 'fail', duration: effectMs },
      sound.stems,
      sound.ignoreBeatmapHitsounds,
      sound.skinId ?? field.look.skinId,
    ),
    ...playField(SECOND),
  } as GameplayAudioClip;
  soundTrack.clips = inOrder([...soundTrack.clips, failSound]);
  timeline.links.push(linkOfNew(fail, failSound));
  sortLinksById(timeline.links);
}
