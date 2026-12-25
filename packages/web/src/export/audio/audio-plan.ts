/**
 * The mix plan of a time line, in the two steps both the export and the studio's preview take.
 * What the play makes of its own (`playSounds`: which sounds play when, the loops, which sample
 * files they are) is worked out once for a play; the plan of a time line (`mixPlanOf`: the audio
 * schedule through `planMix`) every time the time line or the span wanted changes. So the preview
 * hears the plan the export mixes, cut to where it plays from.
 */

import { clockRate, framesWithUpdates, musicPitch } from '@ord/core';
import type { BeatmapSetManifest, GameEvent } from '@ord/core';
import { audioSchedule, onePlay } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { createSampleSources, skinSoundUrl } from '../../audio/hitsounds.ts';
import { storyboardSampleUrl } from '../../audio/storyboard-samples.ts';
import type { SkinResolver } from '../../skin/types.ts';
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
import type { SampleSet } from './mix-plan.ts';
import type { MixPlan } from './mix-types.ts';
import { mixSampleLookup } from './samples.ts';

const KEEP_BEATMAP_SOUNDS = { ignoreBeatmapHitsounds: false } as const;
const IGNORE_BEATMAP_SOUNDS = { ignoreBeatmapHitsounds: true } as const;

/** What a play sounds like, whatever time line is made of it. */
export interface PlaySounds extends SampleSet {
  readonly sounds: readonly TimedSound[];
  /** The music's speed in gameplay. */
  readonly speed: MusicSpeed;
  /**
   * The sample sets of the skins a game sound clip chose, by skin id (`ensureSkins`); a clip whose
   * skin is not here, or that stores none, plays the play's own (this object's own fields).
   */
  readonly skins: ReadonlyMap<string, SampleSet>;
  /**
   * Makes the sample sets of the skins `skinIds` that are not made yet. The play's own skin
   * (`data.skinId`) has one already and is not loaded again, and a skin that failed to load is not
   * tried again by this object (it is told once, to `onProblem`; its clips play the play's own
   * set). A set is the skin's samples and settings only, never its images, so a skin that only a
   * game sound clip uses costs a manifest and a few lookups. `load` gives the skin's samples (see
   * `loadSoundSkin`).
   */
  ensureSkins(
    skinIds: Iterable<string>,
    load: (skinId: string) => Promise<SkinResolver>,
    onProblem?: (skinId: string, error: unknown) => void,
  ): Promise<void>;
}

/** What a play's hit sounds and loops are made of in one skin (see `PlaySounds`). */
function sampleSetOf(
  manifest: BeatmapSetManifest,
  skin: SkinResolver,
  loops: readonly LoopSpan[],
): SampleSet {
  const sources = createSampleSources(playedSampleFolder(manifest, KEEP_BEATMAP_SOUNDS), skin);
  const skinSources = createSampleSources(
    playedSampleFolder(manifest, IGNORE_BEATMAP_SOUNDS),
    skin,
  );
  const storyboard = new Map<string, string | null>();
  return {
    loops,
    samplesOf: mixSampleLookup(sources),
    failSound: skinSoundUrl('failsound', sources),
    storyboardSample(path) {
      let url = storyboard.get(path);
      if (url === undefined) {
        // The folder's samples play whatever "Ignore beatmap hitsounds" says.
        url = storyboardSampleUrl(path, manifest, skin);
        storyboard.set(path, url);
      }
      return url;
    },
    skinOnly: {
      samplesOf: mixSampleLookup(skinSources),
      failSound: skinSoundUrl('failsound', skinSources),
    },
  };
}

/**
 * The sounds of `play` (`events`: one run of the whole play): its hit sounds and loops, and the
 * sample files of the skin and the beatmap's folder, and those of the skin alone (a game sound
 * clip chooses which it plays). The skins other game sound clips chose are added by `ensureSkins`.
 */
export function playSounds(play: PlayParts, events: readonly GameEvent[]): PlaySounds {
  const { data, rules, frames } = play;
  const beatmap = data.beatmap;
  // The loops are worked out by a fresh engine, as a session's frame loop would decide them. A
  // skin changes them only through whether its spin sound rises in pitch, so each of the two
  // answers is worked out once, when a skin first asks.
  const loopsBy = new Map<boolean, readonly LoopSpan[]>();
  const loopsOf = (spinnerFrequencyModulate: boolean): readonly LoopSpan[] => {
    let loops = loopsBy.get(spinnerFrequencyModulate);
    if (loops === undefined) {
      const game = createPlayGame(play);
      loops = loopSpans(game, framesWithUpdates(frames, game.rules.updates), beatmap, {
        spinnerFrequencyModulate,
      });
      loopsBy.set(spinnerFrequencyModulate, loops);
    }
    return loops;
  };
  const own = sampleSetOf(
    data.manifest,
    data.skin,
    loopsOf(data.skin.ini.general.spinnerFrequencyModulate),
  );
  const skins = new Map<string, SampleSet>();
  const loading = new Map<string, Promise<void>>();
  const failed = new Set<string>();
  return {
    ...own,
    sounds: soundTimeline(events, beatmap),
    speed: { rate: clockRate(rules.mods), pitch: musicPitch(rules.mods) },
    skins,
    async ensureSkins(skinIds, load, onProblem) {
      const waiting: Promise<void>[] = [];
      for (const skinId of new Set(skinIds)) {
        if (skinId === data.skinId || skins.has(skinId) || failed.has(skinId)) continue;
        let started = loading.get(skinId);
        if (started === undefined) {
          started = load(skinId)
            .then((skin) => {
              skins.set(
                skinId,
                sampleSetOf(
                  data.manifest,
                  skin,
                  loopsOf(skin.ini.general.spinnerFrequencyModulate),
                ),
              );
            })
            .catch((error: unknown) => {
              failed.add(skinId);
              onProblem?.(skinId, error);
            })
            .finally(() => loading.delete(skinId));
          loading.set(skinId, started);
        }
        waiting.push(started);
      }
      await Promise.all(waiting);
    },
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
  const schedule = audioSchedule(input.timeline, onePlay(input.facts), {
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
    storyboardSample: sounds.storyboardSample,
    skinOnly: sounds.skinOnly,
    skins: sounds.skins,
    files: input.media.files,
  });
}
