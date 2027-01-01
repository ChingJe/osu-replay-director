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
type AnyTrack = Readonly<VideoTrack | AudioTrack>;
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
    dropRests(timeline, after);
    coverGaps(timeline, after, ends, files);
  }
  movePlaySide(timeline, after);
  endInFile(timeline, after, files);
  return after;
}

/** When the pictures of the plays are over; `playsEnd` leaves out the failure effects. */
function shownIn(timeline: Readonly<EditTimeline>) {
  const on = clipsOf(timeline).filter(isOn);
  const endsOfKind = (kind: 'playfield' | 'fail'): number[] =>
    playsOf(timeline).map((play) =>
      lastEnd(
        on.filter((clip) => clip.kind === kind && playOf(clip) === play),
        timeline.clockRate,
      ),
    );
  const fields = endsOfKind('playfield');
  const ends = [...fields, ...endsOfKind('fail')];
  return {
    first: inOrder(on.filter((clip) => clip.kind === 'playfield'))[0],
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
  const on = clipsOf(timeline).filter(isOn);
  const fields = on.filter((clip) => clip.kind === 'playfield');
  return on.find(
    (clip): clip is PlaySound =>
      clip.kind === 'gameplayAudio' &&
      clip.part === 'play' &&
      playOf(clip) === 1 &&
      at(clip.outPoint, extentOfAll(timeline).end) &&
      fields.some((field) => at(originOf(field), originOf(clip))),
  );
}

const tracksOf = ({ video, audio }: Readonly<EditTimeline>): AnyTrack[] => [...video, ...audio];

const clipsOf = (timeline: Readonly<EditTimeline>): AnyClip[] =>
  tracksOf(timeline).flatMap(({ clips }) => clips as readonly AnyClip[]);

const isOn = ({ disabled }: Readonly<AnyClip>): boolean => !disabled;

const hasRoom = (clips: readonly AnyClip[], start: number, end: number, rate: number): boolean =>
  clips.every(
    (clip) => clip.start >= end - TIME_EPSILON || clipEnd(clip, rate) <= start + TIME_EPSILON,
  );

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
  for (const track of tracksOf(after)) {
    const clips = track.clips as AnyClip[];
    for (const [n, clip] of clips.entries()) {
      const old = olds.get(clip.id)?.clip;
      const isUnder = isUnderPlays(clip, track);
      const later = card?.start ?? (isUnder ? was.end : Infinity);
      if (old === undefined || old.start >= later - TIME_EPSILON) continue;
      const next = clips[n + 1]?.start ?? Infinity;
      const room = { start: n === 0 ? 0 : clipEnd(clips[n - 1]!, rate), end: next };
      showWithBoth(clip, old, ends, room, rate);
      if (!isUnder && !followsPlay(clip)) continue;
      const wasOver = clipEnd(old, rate);
      const together = withPictures.some((end) => at(wasOver, end));
      const place = together ? now.playsEnd : placeOf(wasOver);
      const isOver = clipEnd(clip, rate);
      const mayGrow = clip.kind !== 'gameplayAudio' && (together || wasOver >= from - TIME_EPSILON);
      const upTo = mayGrow ? Math.min(place, next, fileEnd(files, clip)) : 0;
      const length = Math.min(place, Math.max(isOver, upTo)) - clip.start;
      const shortest = lengthLimits(clip, rate).minVideoMs;
      if (length < shortest && !isUnder) clip.disabled = true;
      else if (!at(clip.start + length, isOver)) lastFor(clip, Math.max(shortest, length), rate);
    }
  }
}

/** Switches off what is under the plays and alone after all else, unless it was last to end before. */
function dropRests(before: Readonly<EditTimeline>, after: EditTimeline): void {
  const olds = clipPlaces(before);
  const [wereOver, areOver] = [othersEnd(before), othersEnd(after)];
  for (const clip of tracksOf(after).flatMap(underIn)) {
    const old = olds.get(clip.id)?.clip;
    if (old === undefined || clip.start < areOver - TIME_EPSILON) continue;
    if (clipEnd(old, before.clockRate) <= wereOver + TIME_EPSILON) clip.disabled = true;
  }
}

/**
 * Closes the gaps under the plays; one under the elements too is the user's own, and stays. What was
 * under all there was goes on to the end of it, and anything else to the end of the plays.
 */
function coverGaps(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  { was, now }: Ends,
  files: FileLengths,
): void {
  const rate = after.clockRate;
  const isElement = (clip: AnyClip): boolean => clip.kind === 'element' && readsReplay(clip);
  const elementsOver = lastEnd(clipsOf(before).filter(isElement), before.clockRate) || was.playsEnd;
  const ofPlays = clipsOf(after).filter((clip) => clip.kind === 'gameplayAudio' || isElement(clip));
  const playsOver = Math.max(now.end, lastEnd(ofPlays, rate));
  const [wereOver, areOver] = [othersEnd(before) - MIN_CLIP_MS, othersEnd(after)];
  for (const track of tracksOf(after)) {
    const old = tracksOf(before).find(({ id }) => id === track.id) ?? track;
    const left = gapsUnder(before, old, elementsOver, files);
    if (left.some(([from]) => from < elementsOver - TIME_EPSILON && !at(from, was.end))) continue;
    const wasUnderAll = gapsUnder(before, old, wereOver).length === 0;
    const clips = track.clips as AnyClip[];
    for (const [start, end] of gapsUnder(after, track, wasUnderAll ? areOver : playsOver, files)) {
      const last = clips.findLast((clip) => clip.start < start);
      if (last === undefined || last.disabled) continue;
      const next = clips.find((clip) => clip.start >= start)?.start ?? Infinity;
      const over = wasUnderAll ? end : Math.min(end, playsOver);
      const to = Math.min(over, next, fileEnd(files, last));
      if (to > start) lastFor(last, to - last.start, rate);
    }
  }
}

/** When all but what is under the plays is over. */
function othersEnd(timeline: Readonly<EditTimeline>): number {
  const under = new Set(tracksOf(timeline).flatMap(underIn));
  const isOther = (clip: AnyClip): boolean => !under.has(clip);
  return lastEnd(clipsOf(timeline).filter(isOther), timeline.clockRate);
}

const lastEnd = (clips: readonly AnyClip[], rate: number): number =>
  Math.max(0, ...clips.filter(isOn).map((clip) => clipEnd(clip, rate)));

/**
 * Where neither a card nor what `track` has under the plays is on, up to `over`. With `files`, a
 * clip that plays to the end of its file leaves no gap after it.
 */
function gapsUnder(
  timeline: Readonly<EditTimeline>,
  track: AnyTrack,
  over: number,
  files?: FileLengths,
): [start: number, end: number][] {
  const cards = clipsOf(timeline).filter(({ kind }) => kind === 'scene');
  const gaps: [number, number][] = [];
  let covered = underIn(track).find(isOn)?.start ?? Infinity;
  for (const clip of inOrder([...underIn(track), ...cards].filter(isOn))) {
    if (clip.start > covered + TIME_EPSILON) gaps.push([covered, clip.start]);
    const end = clipEnd(clip, timeline.clockRate);
    const isPlayedOut = files !== undefined && at(end, fileEnd(files, clip));
    covered = Math.max(covered, isPlayedOut ? Infinity : end);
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
  for (const track of tracksOf(timeline)) {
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
  const track = timeline.audio.find(({ id }) => id === structureTracks(timeline).cardMusic);
  const rate = timeline.clockRate;
  if (track === undefined || !hasRoom(track.clips, song.start, clipEnd(song, rate), rate)) return;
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
const isUnderPlays = (clip: Readonly<AnyClip>, track: AnyTrack): boolean =>
  clip.kind === 'background' ||
  clip.kind === 'storyboard' ||
  clip.kind === 'storyboardAudio' ||
  (clip.kind === 'element' && clip.type === 'video' && isBeatmapVideoTrack(track));

const underIn = (track: AnyTrack): AnyClip[] =>
  (track.clips as AnyClip[]).filter((clip) => isUnderPlays(clip, track));

/** Keeps the name of the song on as long as the plays, where it was. */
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
  const isFailure = (clip: AnyClip): boolean =>
    clip.kind === 'fail' || (clip.kind === 'gameplayAudio' && clip.part === 'fail');
  const gone = clipsOf(timeline).filter((clip) => isFailure(clip) && playOf(clip) === SECOND);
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
  const track = timeline.video.find(({ clips }) => clips.some(isLast));
  const field = track?.clips.find((clip) => clip.kind === 'playfield' && isLast(clip)) as
    PlayfieldClip | undefined;
  if (track === undefined || field === undefined) return;
  const start = clipEnd(field, rate);
  if (!hasRoom(track.clips, start, start + effectMs, rate)) return;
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
  if (sound === undefined || soundTrack === undefined) return;
  if (!hasRoom(soundTrack.clips, start, start + effectMs, rate)) return;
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
