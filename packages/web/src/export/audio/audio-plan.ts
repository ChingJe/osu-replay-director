/**
 * The mix plan of a time line, in the two steps both the export and the studio's preview take.
 * What the play makes of its own (`playSounds`: which sounds play when, the loops, which sample
 * files they are) is worked out once for a play; the plan of a time line (`mixPlanOf`: the audio
 * schedule through `planMix`) every time the time line or the span wanted changes. So the preview
 * hears the plan the export mixes, cut to where it plays from.
 */

import { clockRate, framesWithUpdates, musicPitch } from '@ord/core';
import type { GameEvent } from '@ord/core';
import { audioSchedule } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { createSampleSources, skinSoundUrl } from '../../audio/hitsounds.ts';
import type { MusicSpeed } from '../../audio/music-render.ts';
import { playedSampleFolder } from '../../playback/beatmap-overrides.ts';
import { createPlayGame } from '../../playback/playback-setup.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import { soundTimeline } from '../../playback/sounds.ts';
import type { TimedSound } from '../../playback/sounds.ts';
import { loopSpans } from './loops.ts';
import type { LoopSpan } from './loops.ts';
import type { MixedMedia } from './media-sources.ts';
import { planMix } from './mix-plan.ts';
import type { MixSources } from './mix-plan.ts';
import type { MixPlan } from './mix-types.ts';
import { mixSampleLookup } from './samples.ts';

const KEEP_BEATMAP_SOUNDS = { ignoreBeatmapHitsounds: false } as const;
const IGNORE_BEATMAP_SOUNDS = { ignoreBeatmapHitsounds: true } as const;

/** What a play sounds like, whatever time line is made of it. */
export interface PlaySounds {
  readonly sounds: readonly TimedSound[];
  readonly loops: readonly LoopSpan[];
  readonly samplesOf: MixSources['samplesOf'];
  readonly failSound: string | null;
  /** The same with the beatmap folder's samples left out (see `MixSources.skinOnly`). */
  readonly skinOnly: MixSources['skinOnly'];
  /** The music's speed in gameplay. */
  readonly speed: MusicSpeed;
}

/**
 * The sounds of `play` (`events`: one run of the whole play): its hit sounds and loops, and the
 * sample files of the skin and the beatmap's folder, and those of the skin alone (a game sound
 * clip chooses which it plays).
 */
export function playSounds(play: PlayParts, events: readonly GameEvent[]): PlaySounds {
  const { data, rules, frames } = play;
  const beatmap = data.beatmap;
  const sources = createSampleSources(
    playedSampleFolder(data.manifest, KEEP_BEATMAP_SOUNDS),
    data.skin,
  );
  const skinSources = createSampleSources(
    playedSampleFolder(data.manifest, IGNORE_BEATMAP_SOUNDS),
    data.skin,
  );
  // The loops are worked out by a fresh engine, as a session's frame loop would decide them.
  const game = createPlayGame(play);
  const loops = loopSpans(game, framesWithUpdates(frames, game.rules.updates), beatmap, {
    spinnerFrequencyModulate: data.skin.ini.general.spinnerFrequencyModulate,
  });
  return {
    sounds: soundTimeline(events, beatmap),
    loops,
    samplesOf: mixSampleLookup(sources),
    failSound: skinSoundUrl('failsound', sources),
    skinOnly: {
      samplesOf: mixSampleLookup(skinSources),
      failSound: skinSoundUrl('failsound', skinSources),
    },
    speed: { rate: clockRate(rules.mods), pitch: musicPitch(rules.mods) },
  };
}

/** What the plan of a time line is made from besides the play's sounds. */
export interface MixPlanInput {
  readonly timeline: Readonly<EditTimeline>;
  readonly facts: Readonly<PlayFacts>;
  /** The project's frame length, ms. */
  readonly frameMs: number;
  /** The hashes of the files the library lacks: their clips are silent. */
  readonly offline: ReadonlySet<string>;
  readonly sounds: PlaySounds;
  readonly media: Pick<MixedMedia, 'files'>;
  /** Preview: the user's solo applies. The export never has it. */
  readonly solo: { readonly preview: boolean; readonly tracks: ReadonlySet<string> };
  /** Only video ms `[start, end)`, as time 0 on; null for the whole video. */
  readonly range: { readonly start: number; readonly end: number } | null;
}

/** The plan of the time line for `input`. Pure. */
export function mixPlanOf(input: MixPlanInput): MixPlan {
  const schedule = audioSchedule(input.timeline, input.facts, {
    preview: input.solo.preview,
    solo: input.solo.tracks,
    range: input.range,
    offline: input.offline,
    frameMs: input.frameMs,
  });
  const { sounds } = input;
  return planMix({
    schedule,
    sounds: sounds.sounds,
    loops: sounds.loops,
    samplesOf: sounds.samplesOf,
    speed: sounds.speed,
    failSound: sounds.failSound,
    skinOnly: sounds.skinOnly,
    files: input.media.files,
  });
}
