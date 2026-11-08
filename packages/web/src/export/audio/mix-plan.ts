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
 * - **one-shots**: the whoosh is synthesised over its window (the part of it a range cut off is
 *   skipped); the failsound plays the skin's file.
 * - **media**: a file's sound from `inPoint`, silent where the schedule says (a fast-forward or a
 *   time skip of the picture it goes with), ramping over 40 ms (`MEDIA_FADE_MS`) at its own start
 *   and stop and at each silent stretch, inside the part that sounds.
 *
 * Volumes: the schedule's levels (the time line's own: clips, tracks, groups, master) × the
 * stems; a sample's own volume for the hit sounds and skin sounds; a video element's sound × its
 * own volume (the caller's `gainOf`). The volumes of the player's sliders are not applied: the mix
 * is the project's.
 */

import { gainAt, minCurve, rampDown, rampUp } from '@ord/core';
import type { GainCurve } from '@ord/core';
import type { AudioSchedule, Level } from '@ord/core/edit';
import type { MusicSpeed } from '../../audio/music-render.ts';
import type { TimedSound } from '../../playback/sounds.ts';
import type { LoopSpan } from './loops.ts';
import type { MediaCue, MixPlan, MusicCue, SoundCue, WhooshCue } from './mix-types.ts';
import type { MixSoundAction } from './samples.ts';

/** Fade at the edges of a media sound and around its silent stretches, ms. */
export const MEDIA_FADE_MS = 40;

/** What the plan needs about the play and its audio besides the schedule. */
export interface MixSources {
  schedule: AudioSchedule;
  /** The play's sounds in beatmap time (`soundTimeline` of one run of the whole play). */
  sounds: readonly TimedSound[];
  loops: readonly LoopSpan[];
  /**
   * Resolves a sound to its sample files and gains (the `HitSoundPlayer`'s lookup, without
   * playing; `mixSampleLookup`): the sounds of `sounds`, the slide loop of a slider (`slide`) and
   * the spinner's spin loop (the skin sound `spinnerspin`). A sound it has no sample for gives
   * an empty list.
   */
  samplesOf(sound: MixSoundAction): readonly { url: string; gain: number }[];
  /** The music's speed in gameplay (rate = clock rate, pitch = `musicPitch`). */
  speed: MusicSpeed;
  /** The URL of the skin's `failsound`, or null. */
  failSound: string | null;
  /**
   * The sound files of the time line's media clips (by hash): the key of the decoded sound and
   * the file's duration, ms (where a looping file's time wraps). A file without one is silent.
   */
  files: ReadonlyMap<string, { sample: string; durationMs: number }>;
  /** The base volume of a media clip, linear (a video element's volume option; 1 for a sound clip). */
  mediaGain(clipId: string): number;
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
function planGameplaySounds(item: Gameplay, sources: MixSources, out: SoundCue[]): void {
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

/** The dip to 0 around one silent stretch, ramping over `MEDIA_FADE_MS` outside it. */
function silentCurve(window: { at: number; duration: number }): GainCurve {
  const end = window.at + window.duration;
  return [
    { at: window.at - MEDIA_FADE_MS, gain: 1 },
    { at: window.at, gain: 0 },
    { at: end, gain: 0 },
    { at: end + MEDIA_FADE_MS, gain: 1 },
  ];
}

/** The cue of one media item of the schedule, or null when its file has no sound or nothing sounds. */
function planMedia(item: AudioSchedule['media'][number], sources: MixSources): MediaCue | null {
  const file = sources.files.get(item.asset.sha256);
  if (file === undefined) return null;
  let { duration } = item;
  // Not looping, nothing sounds past the file's end.
  if (!item.loop) duration = Math.min(duration, file.durationMs - item.inPoint);
  if (!(duration > 0)) return null;
  const fade = Math.min(MEDIA_FADE_MS, duration / 2);
  let edges = minCurve(
    rampUp(item.at, item.at + fade),
    rampDown(item.at + duration - fade, item.at + duration),
  );
  for (const window of item.silentDuring) edges = minCurve(edges, silentCurve(window));
  return {
    track: item.track,
    at: item.at,
    duration,
    sample: file.sample,
    from: item.inPoint,
    ...(item.loop && file.durationMs > 0 ? { period: file.durationMs } : {}),
    level: scaled(
      item.level,
      { constant: sources.mediaGain(item.clipId), curves: [] },
      { constant: 1, curves: [edges] },
    ),
  };
}

/** The mix plan of `sources.schedule`, by the rules above. Pure. */
export function planMix(sources: MixSources): MixPlan {
  const { schedule } = sources;
  const music: MusicCue[] = [];
  const sounds: SoundCue[] = [];
  const whooshes: WhooshCue[] = [];

  for (const item of schedule.gameplay) {
    music.push({
      track: item.track,
      at: item.at,
      duration: item.duration,
      from: item.source.from,
      speed: { rate: item.source.rate, pitch: sources.speed.pitch },
      ...(item.windDown === null ? {} : { windDown: { ...item.windDown } }),
      level: scaled(item.level, item.stems.music),
    });
    if (item.kind === 'play') planGameplaySounds(item, sources, sounds);
  }
  for (const song of schedule.songs) {
    music.push({
      track: song.track,
      at: song.at,
      duration: song.duration,
      from: song.from,
      speed: song.speed === 'play' ? sources.speed : { rate: 1, pitch: 1 },
      level: scaled(song.level),
    });
  }
  for (const shot of schedule.oneShots) {
    if (shot.sample === 'whoosh') {
      whooshes.push({
        track: shot.track,
        at: shot.at,
        duration: shot.duration,
        offset: shot.offset,
        level: scaled(shot.level),
      });
    } else if (sources.failSound !== null) {
      sounds.push({
        track: shot.track,
        at: shot.at,
        sample: sources.failSound,
        level: scaled(shot.level),
        ...(shot.offset > 0 ? { offset: shot.offset } : {}),
      });
    }
  }
  const media = schedule.media.flatMap((item) => {
    const cue = planMedia(item, sources);
    return cue === null ? [] : [cue];
  });
  return {
    durationMs: schedule.durationMs,
    music,
    // `Array.prototype.sort` is stable: sounds of the same instant keep their order.
    sounds: sounds.sort((a, b) => a.at - b.at),
    master: schedule.master,
    whooshes,
    media,
  };
}
