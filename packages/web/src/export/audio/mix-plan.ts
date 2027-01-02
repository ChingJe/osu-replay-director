/**
 * The offline mix of an export as data (`MixPlan`), made from the audio schedule of the edit
 * time line (`audioSchedule`) and the play's sounds (`planMix`), then rendered sample by sample
 * by our own mixer (`mixer.ts`) into 48 kHz stereo, normalised (`loudness.ts`) and encoded. Our
 * own mixer, not an `OfflineAudioContext`: the result is the same on every computer, it runs in
 * tests without a browser, and it reuses the player's time-stretching (`MusicRenderer`) so the
 * video sounds as the preview did.
 *
 * What the schedule says and this adds:
 * - **gameplay**: each item plays the song from `source.from` at `source.rate` (and the pitch of
 *   the play's mods), and the hit sounds of the beatmap time it covers: the object sounds and
 *   slider loops on the hit sounds' level, the skin's other sounds and the spinner's spin loop
 *   on the effects' level. A failure item (`kind: 'fail'`) plays the song only, winding down
 *   when the schedule says so.
 * - **songs** play the song from their `from` at rate 1 (`normal`) or the play's speed.
 * - the song's online offset (`songOffsetMs`) moves where in its file each of these plays it from,
 *   and nothing else: no other sound, no edge, no fade.
 * - **one-shots**: the failsound plays the skin's file; a storyboard's sample the file it names
 *   (`storyboardSample`), at the schedule's rate (its pitch moving with it).
 * - **media**: a file's sound from `inPoint`, ramping over 40 ms (`MEDIA_FADE_MS`) at its own
 *   start and stop, inside the part that sounds.
 *
 * Volumes: the schedule's levels (the time line's own: clips, tracks, master) × the
 * stems; a sample's own volume for the hit sounds and skin sounds. The volumes of the player's sliders are not applied: the mix
 * is the project's.
 */

import { gainAt, minCurve, rampDown, rampUp } from '@ord/core';
import type { GainCurve } from '@ord/core';
import { playOf } from '@ord/core/edit';
import type { AudioSchedule, Level, PerPlay } from '@ord/core/edit';
import type { MusicSpeed } from '../../audio/music-render.ts';
import type { TimedSound } from '../../playback/sounds.ts';
import type { LoopSpan } from './loops.ts';
import type { MediaCue, MixPlan, MusicCue, SoundCue } from './mix-types.ts';
import type { MixSoundAction } from './samples.ts';

/** Fade at the edges of a media sound, ms. */
export const MEDIA_FADE_MS = 40;

/** What one skin's samples give the mix: which files its sounds play, and the loops it decides. */
export interface SampleSet {
  /**
   * The slide loops of sliders and the spin loops of spinners (the spin's rates follow the skin's
   * `SpinnerFrequencyModulate`).
   */
  loops: readonly LoopSpan[];
  /**
   * Resolves a sound to its sample files and gains (the `HitSoundPlayer`'s lookup, without
   * playing; `mixSampleLookup`): the sounds of `sounds`, the slide loop of a slider (`slide`) and
   * the spinner's spin loop (the skin sound `spinnerspin`). A sound it has no sample for gives
   * an empty list.
   */
  samplesOf(sound: MixSoundAction): readonly { url: string; gain: number }[];
  /** The URL of the `failsound`, or null. */
  failSound: string | null;
  /**
   * The URL of the file a storyboard's sample (its path as the storyboard writes it) plays: the
   * beatmap folder's, else this skin's or the built-in skin's (`storyboardSampleUrl`); null when
   * none has it. "Ignore beatmap hitsounds" does not touch it.
   */
  storyboardSample(path: string): string | null;
  /**
   * The same two with the beatmap folder's samples left out (the skin's only): what a game sound
   * clip that ignores the beatmap's hit sounds plays.
   */
  skinOnly: {
    samplesOf(sound: MixSoundAction): readonly { url: string; gain: number }[];
    failSound: string | null;
  };
}

/**
 * What the plan needs about one play besides the schedule. The sample set it has itself (`loops`,
 * `samplesOf`, `failSound`, `skinOnly`) is the play's own skin's, which a clip that stores no skin,
 * or one whose skin is not in `skins`, plays.
 */
export interface MixPlay extends SampleSet {
  /** The play's sounds in beatmap time (`soundTimeline` of one run of the whole play). */
  readonly sounds: readonly TimedSound[];
  /** The music's speed in gameplay (rate = clock rate, pitch = `musicPitch`). */
  readonly speed: MusicSpeed;
  /** The sample sets of the skins game sound clips chose, by skin id: each clip plays its own skin's. */
  readonly skins?: ReadonlyMap<string, SampleSet>;
}

export interface MixSources {
  readonly schedule: AudioSchedule;
  readonly plays: PerPlay<MixPlay>;
  /** `StudioProject.songOffsetMs`; absent: none. */
  readonly songOffsetMs?: number | undefined;
  /**
   * The sound tracks of the time line's media clips (by `mediaKey`): the key of the decoded sound
   * and the file's duration, ms (where a looping file's time wraps). A track without one is silent.
   */
  readonly files: ReadonlyMap<string, { sample: string; durationMs: number }>;
}

/** The sample set of the skin `skinId` (the play's own for none, or a skin that has no set of its own). */
function sampleSetOf(play: MixPlay, skinId: string | null): SampleSet {
  return (skinId === null ? undefined : play.skins?.get(skinId)) ?? play;
}

/** `level` times each of `extra` (the constants multiplied, the curves after its own). */
function scaled(level: Level, ...extra: readonly Level[]): Level {
  let product = level.constant;
  const curves: GainCurve[] = [...level.curves];
  for (const other of extra) {
    product *= other.constant;
    curves.push(...other.curves);
  }
  return { constant: product, curves };
}

/** Whether a sound of a gameplay item is an effect (the skin's other sounds, the spin loop) and not a hit sound. */
function isEffect(action: MixSoundAction): boolean {
  return action.type === 'skin';
}

/** The spin loop's rate over the part `start`–`end` (beatmap ms) of `span`, in video time. */
function spinRateCurve(
  span: Extract<LoopSpan, { kind: 'spin' }>,
  start: number,
  end: number,
  toVideo: (time: number) => number,
): number | GainCurve {
  const steps: GainCurve = span.rates.map((step) => ({ at: step.time, gain: step.rate }));
  const points = [
    { at: toVideo(start), gain: gainAt(steps, start) },
    ...steps
      .filter((step) => step.at > start && step.at < end)
      .map((step) => ({ at: toVideo(step.at), gain: step.gain })),
  ];
  return points.every((point) => point.gain === points[0]!.gain) ? points[0]!.gain : points;
}

type Gameplay = AudioSchedule['gameplay'][number];

/** The hit sounds and loops of one gameplay item, on its levels. */
function planGameplaySounds(item: Gameplay, play: MixPlay, out: SoundCue[]): void {
  // Each game sound clip chooses its skin, and whether the beatmap folder's samples play.
  const set = sampleSetOf(play, item.skinId);
  const sources = {
    sounds: play.sounds,
    loops: set.loops,
    samplesOf: item.ignoreBeatmapHitsounds ? set.skinOnly.samplesOf : set.samplesOf,
  };
  const { rate } = item.source;
  const from = item.source.from;
  const to = from + item.duration * rate;
  const toVideo = (time: number): number => item.at + (time - from) / rate;
  const levelOf = (action: MixSoundAction, gain: number): Level =>
    scaled(
      item.level,
      { constant: gain, curves: [] },
      isEffect(action) ? item.stems.effects : item.stems.hitsounds,
    );
  const track = item.track;

  for (const sound of sources.sounds) {
    if (sound.time < from || sound.time >= to) continue;
    // The failure's sound belongs to the failure item, which plays it at the fail.
    if (sound.action.type === 'skin' && sound.action.name === 'failsound') continue;
    const at = toVideo(sound.time);
    for (const sample of sources.samplesOf(sound.action)) {
      out.push({ track, at, sample: sample.url, level: levelOf(sound.action, sample.gain) });
    }
  }

  for (const span of sources.loops) {
    const start = Math.max(span.start, from);
    const end = Math.min(span.end, to);
    if (!(end > start)) continue;
    const at = toVideo(start);
    const loopUntil = toVideo(end);
    if (span.kind === 'slide') {
      const action: MixSoundAction = { type: 'slide', info: span.info };
      for (const sample of sources.samplesOf(action)) {
        out.push({
          track,
          at,
          sample: sample.url,
          level: levelOf(action, sample.gain),
          loopUntil,
        });
      }
    } else {
      const action: MixSoundAction = { type: 'skin', name: 'spinnerspin' };
      const rateCurve = spinRateCurve(span, start, end, toVideo);
      for (const sample of sources.samplesOf(action)) {
        out.push({
          track,
          at,
          sample: sample.url,
          level: levelOf(action, sample.gain),
          loopUntil,
          rate: rateCurve,
        });
      }
    }
  }
}

/** The key of sound track `stream` of the file `sha256` in `MixSources.files`: the hash alone for the first track. */
export function mediaKey(sha256: string, stream: number): string {
  return stream === 0 ? sha256 : `${sha256}:${stream}`;
}

/** The cue of one sound track of a media item of the schedule, or null when it has no sound or nothing sounds. */
function planMedia(
  item: AudioSchedule['media'][number],
  stream: number,
  sources: Pick<MixSources, 'files'>,
): MediaCue | null {
  const file = sources.files.get(mediaKey(item.asset.sha256, stream));
  if (file === undefined) return null;
  let { duration } = item;
  // Not looping, nothing sounds past the file's end.
  if (!item.loop) duration = Math.min(duration, (file.durationMs - item.inPoint) / item.speed);
  if (!(duration > 0)) return null;
  const fade = Math.min(MEDIA_FADE_MS, duration / 2);
  const edges = minCurve(
    rampUp(item.at, item.at + fade),
    rampDown(item.at + duration - fade, item.at + duration),
  );
  return {
    track: item.track,
    at: item.at,
    duration,
    sample: file.sample,
    from: item.inPoint,
    speed: item.speed,
    keepPitch: item.keepPitch,
    ...(item.loop && file.durationMs > 0 ? { period: file.durationMs } : {}),
    level: scaled(item.level, { constant: 1, curves: [] }, { constant: 1, curves: [edges] }),
  };
}

/**
 * How far into the song's file beatmap time `time` is heard. osu! counts the online offset in
 * real time, so a faster song moves by more of its file (osu!lazer's `OffsetCorrectionClock`).
 */
const songPosition = (time: number, rate: number, songOffsetMs: number): number =>
  time + songOffsetMs * rate;

/** The mix plan of `sources.schedule`, by the rules above. Pure. */
export function planMix(sources: MixSources): MixPlan {
  const { schedule, plays, songOffsetMs = 0 } = sources;
  // Every play of a video is of one song at one speed; its pitch may differ from play to play.
  const { speed } = plays.first;
  const music: MusicCue[] = [];
  const sounds: SoundCue[] = [];

  for (const item of schedule.gameplay) {
    // The song sounds once however many plays there are: in the first one's sound.
    if (playOf(item) === 1) {
      music.push({
        track: item.track,
        at: item.at,
        duration: item.duration,
        from: songPosition(item.source.from, item.source.rate, songOffsetMs),
        speed: { rate: item.source.rate, pitch: speed.pitch },
        ...(item.windDown === null ? {} : { windDown: { ...item.windDown } }),
        level: scaled(item.level, item.stems.music),
      });
    }
    if (item.kind === 'play') planGameplaySounds(item, plays.of(playOf(item)), sounds);
  }
  for (const song of schedule.songs) {
    const songSpeed = song.speed === 'play' ? speed : { rate: 1, pitch: 1 };
    music.push({
      track: song.track,
      at: song.at,
      duration: song.duration,
      from: songPosition(song.from, songSpeed.rate, songOffsetMs),
      speed: songSpeed,
      level: scaled(song.level),
    });
  }
  for (const shot of schedule.oneShots) {
    const set = sampleSetOf(plays.of(playOf(shot)), shot.skinId);
    const url =
      shot.sample === 'failsound'
        ? shot.ignoreBeatmapHitsounds
          ? set.skinOnly.failSound
          : set.failSound
        : set.storyboardSample(shot.sample.storyboard);
    if (url !== null) {
      sounds.push({
        track: shot.track,
        at: shot.at,
        sample: url,
        level: scaled(shot.level),
        ...(shot.offset > 0 ? { offset: shot.offset } : {}),
        ...(shot.rate !== undefined && shot.rate !== 1 ? { rate: shot.rate } : {}),
        ...(shot.sample === 'failsound' ? {} : { storyboard: true as const }),
      });
    }
  }
  const media = schedule.media.flatMap((item) =>
    item.streams.flatMap((stream) => {
      const cue = planMedia(item, stream, sources);
      return cue === null ? [] : [cue];
    }),
  );
  return {
    durationMs: schedule.durationMs,
    music,
    // `Array.prototype.sort` is stable: sounds of the same instant keep their order.
    sounds: sounds.sort((a, b) => a.at - b.at),
    media,
  };
}
