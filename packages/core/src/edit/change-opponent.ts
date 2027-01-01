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
import { extentOf, extentOfAll, factsOf, playField, playOf, playsOf } from './plays.ts';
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
  const ends = endsOf(timeline, after);
  if (ends !== null) {
    // What gets shorter makes room for the results, and what gets longer takes the room they leave.
    endAsBefore(timeline, after, ends, files);
    followEnd(timeline, after, ends, rules);
    endAsBefore(timeline, after, ends, files);
    coverPlays(timeline, after, files);
  }
  movePlaySide(timeline, after);
  endInFile(timeline, after, files);
  return after;
}

/** When the pictures of the plays are in the video: `end` of the last, `playsEnd` without a failure effect, `ends` of each. */
function shownIn(timeline: Readonly<EditTimeline>) {
  const clips = timeline.video.flatMap((track) => track.clips).filter(({ disabled }) => !disabled);
  const endsOfKind = (kind: 'playfield' | 'fail'): number[] =>
    playsOf(timeline).map((play) => {
      const own = clips.filter((clip) => clip.kind === kind && playOf(clip) === play);
      return Math.max(0, ...own.map((clip) => clipEnd(clip, timeline.clockRate)));
    });
  const fields = endsOfKind('playfield');
  const ends = [...fields, ...endsOfKind('fail')];
  return {
    first: inOrder(clips.filter((clip) => clip.kind === 'playfield'))[0],
    playsEnd: Math.max(...fields),
    end: Math.max(...ends),
    ends,
  };
}

/** The song while it goes on to the end of the plays, in step with one: the user neither cut nor moved it. */
function songToTheEnd(timeline: Readonly<EditTimeline>): PlaySound | undefined {
  const rate = timeline.clockRate;
  const originOf = ({ start, inPoint }: Readonly<PlaySound | PlayfieldClip>): number =>
    start - inPoint / rate;
  const on = clipsOf(timeline).filter(({ disabled }) => !disabled);
  const fields = on.filter((clip) => clip.kind === 'playfield');
  const { end } = extentOfAll(timeline);
  return on.find(
    (clip): clip is PlaySound =>
      clip.kind === 'gameplayAudio' &&
      clip.part === 'play' &&
      playOf(clip) === 1 &&
      at(clip.outPoint, end) &&
      fields.some((field) => at(originOf(field), originOf(clip))),
  );
}

const clipsOf = ({ video, audio }: Readonly<EditTimeline>): AnyClip[] =>
  [...video, ...audio].flatMap(({ clips }) => clips as readonly AnyClip[]);

const inOrder = <C extends AnyClip>(clips: readonly C[]): C[] =>
  clips.toSorted((a, b) => a.start - b.start);

/** Ends `clip` after `length` video ms, with the fades that fit in it. */
function lastFor(clip: AnyClip, length: number, rate: number): void {
  if ('outPoint' in clip) clip.outPoint = clip.inPoint + length * rate;
  else clip.duration = length;
  fitFades(clip, length);
}

const at = (time: number, moment: number): boolean => Math.abs(time - moment) <= TIME_EPSILON;

/** The moments at which what lasts as long as the plays may end: with the last picture, or with the song. */
function endsOfPlays(timeline: Readonly<EditTimeline>, end: number): number[] {
  const song = songToTheEnd(timeline);
  return song === undefined ? [end] : [end, Math.max(end, clipEnd(song, timeline.clockRate))];
}

type Shown = ReturnType<typeof shownIn>;

/** The end of the last picture of the plays, the failure effect included, in two videos, and what is measured from it. */
interface Ends {
  readonly was: Shown;
  readonly now: Shown;
  /** The results that are on when the plays are over, or come later. */
  readonly card: Readonly<SceneClip> | undefined;
  /** From when on what ends, or starts, belongs to the end of the plays. */
  readonly from: number;
  /**
   * Where that end, or start, is now: as far after the plays as it was, or over the picture of a
   * play by as much as it was over that one. Before `from`: the latest it may be.
   */
  readonly placeOf: (time: number) => number;
}

function endsOf(before: Readonly<EditTimeline>, after: Readonly<EditTimeline>): Ends | null {
  const [was, now] = [shownIn(before), shownIn(after)];
  if (was.first === undefined || now.first === undefined) return null;
  const card = cardsOf(before, ['results']).find(
    ({ clip }) => clipEnd(clip, before.clockRate) >= was.end - TIME_EPSILON,
  )?.clip as SceneClip | undefined;
  const from = Math.min(was.end, card?.start ?? Infinity);
  const last =
    endsOfPlays(before, was.end)
      .filter((end) => end <= (card?.start ?? end) + TIME_EPSILON)
      .toSorted((a, b) => b - a)[0] ?? was.end;
  const placeOf = (time: number): number => {
    if (time >= was.end - TIME_EPSILON) return now.end + Math.max(0, time - last);
    return Math.max(
      ...now.ends.map((end, n) => end + Math.min(0, Math.max(time, from) - was.ends[n]!)),
    );
  };
  return { was, now, card, from, placeOf };
}

/**
 * What ended with the plays, or a while after them, does so again, and what was over before still
 * is: the fit gives it the length of the play it reads, whose picture the user may have cut short.
 */
function endAsBefore(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  ends: Ends,
  files: FileLengths,
): void {
  const rate = after.clockRate;
  const { was, now, card, from, placeOf } = ends;
  const olds = clipPlaces(before);
  const withPictures = endsOfPlays(before, was.playsEnd);
  for (const track of [...after.video, ...after.audio]) {
    const clips = track.clips as AnyClip[];
    for (const [n, clip] of clips.entries()) {
      const old = olds.get(clip.id)?.clip;
      const isUnder = isUnderPlays(clip, track);
      const later = card?.start ?? (isUnder ? was.end : Infinity);
      if (old === undefined || old.start >= later - TIME_EPSILON) continue;
      const room = {
        start: n === 0 ? 0 : clipEnd(clips[n - 1]!, rate),
        end: clips[n + 1]?.start ?? Infinity,
      };
      showWithBoth(clip, old, ends, room, rate);
      const wasOver = clipEnd(old, rate);
      const belongs = wasOver >= from - TIME_EPSILON;
      if (!isUnder && !followsPlay(clip)) continue;
      const together = withPictures.some((end) => at(wasOver, end));
      const place = together ? now.playsEnd : placeOf(wasOver);
      const isOver = clipEnd(clip, rate);
      const mayGrow = clip.kind !== 'gameplayAudio' && (together || belongs);
      const end = mayGrow
        ? Math.max(isOver, Math.min(place, room.end, fileEnd(files, clip)))
        : isOver;
      const length = Math.min(end, place) - clip.start;
      const shortest = lengthLimits(clip, rate).minVideoMs;
      if (length < shortest && !isUnder) clip.disabled = true;
      else if (!at(clip.start + length, isOver)) lastFor(clip, Math.max(shortest, length), rate);
    }
  }
}

/**
 * Closes each gap in what is under the plays, unless the user had left one in `before`. The elements
 * tell: a picture that was moved leaves them and what is under it where they were.
 */
function coverPlays(before: Readonly<EditTimeline>, after: EditTimeline, files: FileLengths): void {
  const olds = new Map([...before.video, ...before.audio].map((track) => [track.id, track]));
  for (const track of [...after.video, ...after.audio]) {
    const old = olds.get(track.id);
    if (old !== undefined && gapsUnder(before, old, ['element'], files).length > 0) continue;
    const clips = track.clips as AnyClip[];
    const shown = ['playfield', 'fail', 'element', 'gameplayAudio'];
    for (const [start, end] of gapsUnder(after, track, shown, files)) {
      const n = clips.findLastIndex((clip) => clip.start < start);
      const last = clips[n];
      if (last === undefined || last.disabled) continue;
      const over = Math.min(end, clips[n + 1]?.start ?? Infinity, fileEnd(files, last));
      if (over > start) lastFor(last, over - last.start, after.clockRate);
    }
  }
}

/** Where neither a card nor what `track` has under the plays is on, until the last of `kinds` is over. */
function gapsUnder(
  timeline: Readonly<EditTimeline>,
  track: Readonly<VideoTrack | AudioTrack>,
  kinds: readonly string[],
  files: FileLengths,
): [start: number, end: number][] {
  const endOf = (clip: Readonly<AnyClip>): number => clipEnd(clip, timeline.clockRate);
  const all = clipsOf(timeline).filter(({ disabled }) => !disabled);
  const own = new Set<AnyClip>(track.clips);
  const under = all.filter((clip) => own.has(clip) && isUnderPlays(clip, track));
  const ofPlays = all.filter((clip) => clip.kind !== 'element' || readsReplay(clip));
  const over = Math.max(...ofPlays.filter(({ kind }) => kinds.includes(kind)).map(endOf));
  const gaps: [number, number][] = [];
  let covered = under[0]?.start ?? Infinity;
  for (const clip of inOrder([...under, ...all.filter(({ kind }) => kind === 'scene')])) {
    if (clip.start > covered + TIME_EPSILON) gaps.push([covered, clip.start]);
    covered = Math.max(covered, at(endOf(clip), fileEnd(files, clip)) ? Infinity : endOf(clip));
  }
  return over > covered + TIME_EPSILON ? [...gaps, [covered, over]] : gaps;
}

/** Whether `clip` is heard or shown of a play while it is played. */
const followsPlay = (clip: Readonly<AnyClip>): boolean =>
  clip.kind === 'gameplayAudio'
    ? clip.part === 'play'
    : clip.kind === 'element' && readsReplay(clip);

/**
 * The results, with all that comes with them or later, are as far from the end of the plays as they
 * were: the fit knows nothing of a failure effect that came or went. The song goes on under them
 * from a play that was passed, and not after a failure effect.
 */
function followEnd(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  { was, now, card: old, placeOf }: Ends,
  rules: Readonly<TimelineRules>,
): void {
  const card = old && (clipPlaces(after).get(old.id)?.clip as SceneClip | undefined);
  if (old === undefined || card === undefined) return;
  shiftFrom(after, card.start, placeOf(old.start));

  const [heard, hears] = [songOver(before), songOver(after)];
  const underCard = clipsOf(after)
    .filter((clip) => clip.kind === 'song')
    .filter((clip) => at(clip.start, card.start));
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
  } else if (
    passed &&
    underCard.length === 0 &&
    !card.disabled &&
    rules.outro.music === 'continue'
  ) {
    addSong(after, card, hears.beatmapTime, rules);
  }
}

/** Where the song of the plays stops: `end` in the video, or the end of the plays where it is not heard. */
function songOver(timeline: Readonly<EditTimeline>): { end: number; beatmapTime: number } {
  const rate = timeline.clockRate;
  const last = clipsOf(timeline)
    .filter((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play')
    .filter((clip) => playOf(clip) === 1 && !clip.disabled)
    .toSorted((a, b) => clipEnd(b, rate) - clipEnd(a, rate))[0] as PlaySound | undefined;
  return last === undefined
    ? { end: 0, beatmapTime: extentOfAll(timeline).end }
    : { end: clipEnd(last, rate), beatmapTime: last.outPoint };
}

/**
 * Moves what starts at `from` or later, but for the plays and their sounds, by as much as
 * brings `from` to `to`; earlier only as far as what stays on each track lets it.
 */
function shiftFrom(timeline: EditTimeline, from: number, to: number): void {
  const goes = ({ kind, start }: Readonly<AnyClip>): boolean =>
    !['playfield', 'fail', 'gameplayAudio'].includes(kind) && start >= from - TIME_EPSILON;
  const moved: AnyClip[] = [];
  let by = to - from;
  for (const track of [...timeline.video, ...timeline.audio]) {
    const clips = track.clips as AnyClip[];
    const first = clips.findIndex(goes);
    if (first === -1) continue;
    moved.push(...clips.filter(goes));
    if (first > 0)
      by = Math.max(by, clipEnd(clips[first - 1]!, timeline.clockRate) - clips[first]!.start);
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

/** Shows the name of the song, `clip`, from the first start to the last end, as far as its track has `room`, where `old` was on as long as the plays. */
function showWithBoth(
  clip: AnyClip,
  old: Readonly<AnyClip>,
  { was, now }: Ends,
  room: { readonly start: number; readonly end: number },
  rate: number,
): void {
  if (clip.kind !== 'element' || clip.type !== 'mapInfo') return;
  if (!at(old.start, was.first!.start) || !at(clipEnd(old, rate), was.playsEnd)) return;
  const first = now.first!;
  const start = Math.max(first.start, room.start);
  const length = Math.min(now.playsEnd, room.end) - start;
  if (length < MIN_CLIP_MS) return;
  delete clip.play;
  Object.assign(clip, playField(playOf(first)), { start });
  lastFor(clip, length, rate);
  clip.replay = { inPoint: first.inPoint + (start - first.start) * rate };
}

function removeFailure(timeline: EditTimeline): void {
  const gone = clipsOf(timeline)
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
