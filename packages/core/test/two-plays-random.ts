import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { clipDuration, clipEnd } from '../src/edit/clips.ts';
import type { AudioClip, EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay, fitTimelineToPlayWithMap } from '../src/edit/fit-play.ts';
import { MIN_SEGMENT_MS } from '../src/edit/play-facts.ts';
import { playOf, soundExtentOf } from '../src/edit/plays.ts';
import type { PlayNumber, PlaysFacts } from '../src/edit/plays.ts';
import type { Rng } from '../../../test-support/random.ts';
import {
  audioTrack,
  background,
  element,
  facts,
  gameplay,
  playAudio,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';
import { ofSecond, second, twoPlays } from './two-plays-fixtures.ts';

type AnyClip = VideoClip | AudioClip;

/** Where a clip is in the video and in the beatmap. */
export interface Shown {
  id: string;
  play: PlayNumber;
  playfield: boolean;
  /** Whether the song of the video is heard in it. */
  song: boolean;
  start: number;
  end: number;
  /** The beatmap time that is at video time 0. */
  origin: number;
}

const everyClip = (value: EditTimeline): AnyClip[] =>
  [...value.video, ...value.audio].flatMap((track) => track.clips as AnyClip[]);

const readFrom = (clip: AnyClip): number | null => {
  if (clip.kind === 'element') return clip.replay?.inPoint ?? null;
  if (clip.kind === 'playfield') return clip.inPoint;
  return clip.kind === 'gameplayAudio' && clip.part === 'play' ? clip.inPoint : null;
};

/** The enabled clips of `value` that read a play. */
export function shown(value: EditTimeline): Shown[] {
  const rate = value.clockRate;
  return everyClip(value).flatMap((clip) => {
    const from = readFrom(clip);
    if (from === null || clip.disabled) return [];
    return [
      {
        id: clip.id,
        play: playOf(clip),
        playfield: clip.kind === 'playfield',
        song: clip.kind === 'gameplayAudio' && playOf(clip) === 1,
        start: clip.start,
        end: clipEnd(clip, rate),
        origin: from - clip.start * rate,
      },
    ];
  });
}

export const problemWithPlays = (value: EditTimeline): string | null =>
  editTimelineProblem(value, { looks: 'stored', assets: [], severalPlays: true });

const factsOf = (rate: number, ranges: readonly (readonly [number, number])[]): PlaysFacts => {
  const [first, other] = ranges.map(([start, end]) => facts({ start, end, clockRate: rate }));
  return twoPlays(first!, other!);
};

/**
 * A time line of two plays in step, cut at random, and the facts it is to be fitted to; with
 * `apart`, every clip of the second play is that many ms of video later.
 */
export function randomRound(r: Rng, apart = 0): { value: EditTimeline; now: PlaysFacts } {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const half = (from: number, count: number): number => from + Math.floor(r() * count) * 500;
  const starts = [half(5000, 9)];
  starts.push(r() < 0.4 ? starts[0]! : half(5000, 9));
  const ends = [half(40_000, 20), half(40_000, 20)];
  const origin = Math.min(...starts) - pick([0, 3000, 6000]);
  const longest = Math.max(...ends);
  const cuts = Array.from({ length: Math.floor(r() * 4) }, () => half(10_000, 60));
  const edges = [...new Set([Math.min(...starts), ...cuts, longest])].sort((a, b) => a - b);
  // Each block may begin some time after the one before it, or later in the beatmap.
  let gone = 0;
  const blocks = edges.slice(1).map((end, n) => {
    const skipped = n > 0 && r() < 0.3 ? 1500 : 0;
    if (n > 0) gone += r() < 0.4 ? half(500, 6) : 0;
    return { from: edges[n]! + skipped, end, origin: origin - gone };
  });
  // Half of the time lines are whole; in the others a block may lack a kind of clip.
  const holes = r() < 0.5;
  // The song of the first play may be there as long as either play.
  const songEnd = r() < 0.5 ? longest : ends[0]!;
  const songStart = r() < 0.7 ? Math.min(...starts) : starts[0]!;
  const sides = ([1, 2] as const).map((play) => {
    const own = play === 1 ? <C>(clip: C): C => clip : ofSecond;
    const later = play === 1 ? 0 : apart;
    const pieces = <C>(
      start: number,
      end: number,
      make: (at: number, from: number, to: number, n: number) => C,
    ) =>
      blocks.flatMap((block, n): C[] => {
        const from = Math.max(block.from, start);
        const to = Math.min(block.end, end);
        if (to - from < 1000 || (holes && r() < 0.2)) return [];
        const clip = make(from - block.origin + later, from, to, n);
        return [holes && r() < 0.15 ? { ...clip, disabled: true } : clip];
      });
    const [start, end] = [starts[play - 1]!, ends[play - 1]!];
    const hud = pieces(start, end, (at, from, to, n) =>
      own(element(`e${play}-${n}`, 'score', at, to - from, { replay: { inPoint: from } })),
    );
    return {
      field: videoTrack(
        `field-${play}`,
        pieces(start, end, (at, from, to, n) => own(gameplay(`g${play}-${n}`, at, from, to))),
      ),
      hud: videoTrack(`hud-${play}`, hud),
      sound: audioTrack(
        `sound-${play}`,
        pieces(play === 1 ? songStart : start, play === 1 ? songEnd : end, (at, from, to, n) =>
          own(playAudio(`s${play}-${n}`, at, from, to)),
        ),
      ),
    };
  });
  const last = longest - blocks.at(-1)!.origin + apart;
  const fields = sides.map(({ field }) => field);
  if (r() < 0.5) fields.reverse();
  const text = (id: string) =>
    videoTrack(`over-${id}`, [element(id, 'text', half(0, 80), half(500, 20))]);
  const card = scene('card', last, 5000, { scene: 'results', replay: { inPoint: ends[0]! } });
  let value = timeline({
    playExtent: { start: starts[0]!, end: ends[0]! },
    others: second(starts[1]!, ends[1]!),
    video: [
      videoTrack('back', [background('b', 0, last + 5000)]),
      ...fields,
      ...sides.map(({ hud }) => hud),
      videoTrack('cards', [card]),
      ...['t1', 't2', 't3'].map(text),
    ],
    audio: sides.map(({ sound }) => sound),
  });
  const was = [0, 1].map((n) => [starts[n]!, ends[n]!] as const);
  const context = { ...CTX, facts: factsOf(1, was) };
  for (let step = 0; step < 5; step++) {
    const clip = pick(everyClip(value).filter((one) => readFrom(one) !== null));
    if (clip === undefined) break;
    const near = Math.round((r() * (r() < 0.5 ? 8000 : clipDuration(clip, 1))) / 20) * 20;
    const at = clip.start + near;
    const [clips, alone] = [[clip.id], r() < 0.5];
    const edit = pick<() => TimelineEdit>([
      () => ({ op: 'split', clips, at, alone }),
      () => ({ op: 'split', clips, at, alone }),
      () => ({ op: 'splitAll', at }),
      () => ({ op: 'trim', clips, edge: 'start', to: at, alone }),
      () => ({ op: 'trim', clips, edge: 'end', to: clipEnd(clip, 1) - near, alone }),
      () => ({ op: 'setEnabled', clips, enabled: false, alone }),
      () => ({ op: 'rippleDelete', clips, alone }),
      () => ({ op: 'move', clips, delta: Math.round(r() * 100 - 50) * 20, alone }),
    ])();
    const result = applyEdit(value, edit, context);
    if (result.ok) value = result.timeline;
  }
  const by = Math.max(half(-5000, 25), 500 - Math.min(...starts));
  const alike = r() < 0.6;
  const rate = r() < 0.7 ? 1 : pick([0.75, 1.3, 1.5]);
  const to = was.map(([start, end]) => {
    const move = alike ? by : pick([0, half(-4000, 21)]);
    return [start + move, r() < 0.5 ? end : half(30_000, 60)] as const;
  });
  return { value, now: factsOf(rate, to) };
}

const overlap = (a: Shown, b: Shown): boolean =>
  a !== b && Math.min(a.end, b.end) - Math.max(a.start, b.start) > 0.01;

const inStep = (a: Shown, b: Shown): boolean => Math.abs(a.origin - b.origin) < 0.01;

/** Whether at every moment every playfield there shows the same moment of the beatmap. */
export function playfieldsInStep(clips: readonly Shown[]): boolean {
  const fields = clips.filter((clip) => clip.playfield);
  return fields.every((a) => fields.every((b) => !overlap(a, b) || inStep(a, b)));
}

/** Whether whatever is on together, of any kind, shows and plays the same moment. */
const allInStep = (clips: readonly Shown[]): boolean =>
  clips.every((a) => clips.every((b) => !overlap(a, b) || inStep(a, b)));

/** The beatmap range of the pieces of the song that go on from one another around video time `t`. */
function songAround(clips: readonly Shown[], t: number, rate: number): [number, number] {
  const songs = clips.filter(({ song }) => song).sort((a, b) => a.start - b.start);
  const at = songs.findIndex(({ start, end }) => t > start && t < end);
  let [first, last] = [at, at];
  const meet = (n: number): boolean =>
    songs[n] !== undefined &&
    songs[n + 1] !== undefined &&
    songs[n + 1]!.start - songs[n]!.end < 0.01 &&
    inStep(songs[n]!, songs[n + 1]!);
  while (meet(first - 1)) first--;
  while (meet(last)) last++;
  const { origin } = songs[at]!;
  return [origin + songs[first]!.start * rate, origin + songs[last]!.end * rate];
}

/**
 * Where the song is not heard once while a playfield is there: `within` is the beatmap range it
 * has. What was silent, or heard twice, before may be so.
 */
function lostSong(
  before: readonly Shown[],
  after: readonly Shown[],
  within: { start: number; end: number },
  rates: { from: number; to: number },
): string[] {
  const songsAt = (clips: readonly Shown[], t: number): number =>
    clips.filter(({ song, start, end }) => song && t > start && t < end).length;
  const edges = after
    .filter(({ playfield, song }) => playfield || song)
    .flatMap(({ id, start, end, origin }) => {
      const was = before.find((clip) => clip.id === id)!;
      const now = (t: number): number => (was.origin + t * rates.from - origin) / rates.to;
      return [start, end, now(was.start), now(was.end)];
    })
    .sort((a, b) => a - b);
  return edges.slice(1).flatMap((edge, n) => {
    const t = (edges[n]! + edge) / 2;
    const field = after.find((clip) => clip.playfield && t > clip.start && t < clip.end);
    if (edge - edges[n]! < 0.01 || field === undefined) return [];
    const moment = field.origin + t * rates.to;
    if (moment < within.start || moment > within.end) return [];
    const was = before.find(({ id }) => id === field.id)!;
    const then = (moment - was.origin) / rates.from;
    if (then < was.start || then > was.end || songsAt(before, then) !== 1) return [];
    const [from, to] = songAround(before, then, rates.from);
    // Less than the shortest sound is left of it.
    if (Math.min(to, within.end) - Math.max(from, within.start) < MIN_SEGMENT_MS) return [];
    const count = songsAt(after, t);
    return count === 1 ? [] : [`the song is heard ${count} times at ${t} (${moment})`];
  });
}

/** What the fit of `before` to `after` did to clips that were in step, or at one distance, before. */
function lostSteps(before: readonly Shown[], after: readonly Shown[]): string[] {
  const lost: string[] = [];
  if (playfieldsInStep(before) && !playfieldsInStep(after)) lost.push('the playfields are apart');
  for (const clip of before) {
    const now = after.find(({ id }) => id === clip.id);
    if (now === undefined) continue;
    const beside = before.filter((other) => other.playfield && overlap(clip, other));
    const distances = beside.map((other) => clip.origin - other.origin);
    if (distances.length === 0) continue;
    const [least, most] = [Math.min(...distances), Math.max(...distances)];
    if (most - least > 0.01) continue;
    for (const { id } of beside) {
      const other = after.find((one) => one.id === id);
      if (other === undefined || !overlap(now, other)) continue;
      const by = now.origin - other.origin - least;
      if (Math.abs(by) > 0.01) lost.push(`${clip.id} is ${by} ms off ${id}`);
    }
  }
  return lost;
}

/** `value` without the clips that are off. */
function withoutOff(value: EditTimeline): EditTimeline {
  const kept = structuredClone(value);
  const off = new Set(everyClip(kept).flatMap((clip) => (clip.disabled ? [clip.id] : [])));
  for (const track of kept.video) {
    track.clips = track.clips.filter(({ id }) => !off.has(id));
    track.transitions = [];
  }
  for (const track of kept.audio) track.clips = track.clips.filter(({ id }) => !off.has(id));
  kept.links = kept.links.filter((link) => !link.clips.some((id) => off.has(id)));
  return kept;
}

const places = (value: EditTimeline, only: ReadonlySet<string>): string[] =>
  everyClip(value)
    .filter(({ id }) => only.has(id))
    .map((clip) =>
      [clip.id, clip.disabled, clip.start, readFrom(clip) ?? 0, clipDuration(clip, value.clockRate)]
        .map((part) => (typeof part === 'number' ? part.toFixed(3) : part))
        .join(' '),
    );

/** Where the moment of the beatmap at `t` of `before` is in `after`: null where it is not shown. */
function momentIn(before: readonly Shown[], after: readonly Shown[], rate: number, t: number) {
  const inside = (clip: Shown, at: number): boolean =>
    clip.playfield && at > clip.start + 0.01 && at < clip.end - 0.01;
  for (const clip of before) {
    const now = after.find(({ id }) => id === clip.id);
    if (!inside(clip, t) || now === undefined) continue;
    const at = (clip.origin + t - now.origin) / rate;
    if (inside(now, at)) return at;
  }
  return null;
}

/**
 * Where the song was heard once at the moment a playfield of the first play shows, for a second on
 * either side, and that moment is still shown and in the song's range after the fit: whether the
 * song is heard there once, at that moment.
 */
export function songOffItsPlay(
  before: readonly Shown[],
  after: readonly Shown[],
  rates: { from: number; to: number },
  within: { start: number; end: number },
): string[] {
  const songsAt = (clips: readonly Shown[], t: number): Shown[] =>
    clips.filter(({ song, start, end }) => song && t > start + 0.01 && t < end - 0.01);
  const lost: string[] = [];
  for (const field of after.filter(({ playfield, play }) => playfield && play === 1)) {
    const was = before.find(({ id }) => id === field.id)!;
    for (let t = field.start + 25; t < field.end - 25; t += 50) {
      const moment = field.origin + t * rates.to;
      const then = (moment - was.origin) / rates.from;
      if (moment < within.start + 1000 || moment > within.end - 1000) continue;
      if (then < was.start + 25 || then > was.end - 25) continue;
      const old = songsAt(before, then);
      if (old.length !== 1 || !inStep(old[0]!, was)) continue;
      if (then - old[0]!.start < 1000 || old[0]!.end - then < 1000) continue;
      const now = songsAt(after, t);
      if (now.length !== 1 || !inStep(now[0]!, field)) {
        lost.push(`${field.id} at ${t} has ${now.length} songs, none of its moment`);
        break;
      }
    }
  }
  return lost;
}

/** Playfields of the two plays that came to lie further on each other, at another distance. */
export function fieldsOnOthers(before: readonly Shown[], after: readonly Shown[]): string[] {
  const together = (a: Shown, b: Shown): number =>
    Math.min(a.end, b.end) - Math.max(a.start, b.start);
  const fields = after.filter(({ playfield }) => playfield);
  return fields.flatMap((a) =>
    fields.flatMap((b) => {
      if (a.play !== 1 || b.play !== 2 || together(a, b) <= 0.01) return [];
      const [was, other] = [a, b].map(({ id }) => before.find((one) => one.id === id)!);
      if (together(a, b) <= together(was!, other!) + 1) return [];
      if (Math.abs(a.origin - b.origin - (was!.origin - other!.origin)) < 0.01) return [];
      return [`${a.id} lies ${together(a, b)} ms on ${b.id}`];
    }),
  );
}

/**
 * Fits `value` to `now` and says which promise about two plays does not hold: in step, at a
 * distance put on purpose, not moved by what is off, texts and marks at the moment they were at.
 */
export function brokenPromises(value: EditTimeline, now: PlaysFacts): string[] {
  const { timeline: fitted, map } = fitTimelineToPlayWithMap(value, now);
  const [before, after] = [shown(value), shown(fitted)];
  const broken = lostSteps(before, after);
  if (allInStep(before)) {
    const within = soundExtentOf(fitted, 1);
    const rates = { from: value.clockRate, to: fitted.clockRate };
    broken.push(...lostSong(before, after, within, rates));
  }
  const problem = problemWithPlays(fitted);
  if (problem !== null) broken.push(problem);

  const kept = withoutOff(value);
  const on = new Set(everyClip(fitted).flatMap(({ id, disabled }) => (disabled ? [] : [id])));
  const ids = new Set(everyClip(kept).flatMap(({ id }) => (on.has(id) ? [id] : [])));
  const [withThem, without] = [places(fitted, ids), places(fitTimelineToPlay(kept, now), ids)];
  const moved = withThem.find((line, index) => line !== without[index]);
  if (moved !== undefined) broken.push(`a clip that is off moves another: ${moved}`);

  if (playfieldsInStep(before)) {
    const rate = fitted.clockRate;
    // A text that follows another on its track can be pushed on by it.
    const texts = value.video.filter(({ id }) => id.startsWith('over-'));
    for (const { id, start } of texts.flatMap(({ clips }) => clips.slice(0, 1))) {
      const at = momentIn(before, after, rate, start);
      if (at === null) continue;
      const text = everyClip(fitted).find((clip) => clip.id === id)!;
      if (Math.abs(text.start - at) > 0.01) broken.push(`${id} is at ${text.start}, not ${at}`);
      if (rate !== 1 && Math.abs(map(start) - at) > 0.01)
        broken.push(`a mark is at ${map(start)}, not ${at}`);
    }
  }
  return broken;
}
