/**
 * What the studio's preview mixes: the plan of the time line as it is now, cut at the video time
 * to play from (`mixPlanOf` with a range: the same plan the export mixes, from that time on), with
 * the decoded sound the plans refer to handed to the mix worker once. It makes the mixing that the
 * worker is told to begin (`FeedStart`), for a seek, an edit or a loop.
 *
 * The preview's mix is the export's, with two differences: the user's solo applies, and the
 * loudness normalisation does not (it is one gain over the whole mix, which only a whole mix can
 * measure).
 */

import type { AssetRef, GameEvent, VideoLayout } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { mixPlanOf, playSounds } from '../../export/audio/audio-plan.ts';
import type { PlaySounds } from '../../export/audio/audio-plan.ts';
import { mixMediaOf } from '../../export/audio/media-sources.ts';
import type { MediaDecodeCache } from '../../export/audio/media-sources.ts';
import type { MixPlan, Pcm } from '../../export/audio/mix-types.ts';
import { decode } from '../../export/export-audio.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import { frameOfMs } from './mix-feeder.ts';
import { PREVIEW_RATE } from './preview-stream.ts';
import type { FeedPlan, FeedStart } from './mix-feeder.ts';
import type { PreviewSound } from './preview-audio.ts';

/** The play the sound is of. */
export interface MixPlay {
  readonly play: PlayParts;
  /** One run of the whole play (`PlaybackSession.events`). */
  readonly events: readonly GameEvent[];
  readonly look: { readonly ignoreBeatmapHitsounds: boolean };
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
}

/** The project as the sound reads it now. */
export interface MixProject {
  readonly timeline: Readonly<EditTimeline>;
  readonly facts: Readonly<PlayFacts>;
  readonly layout: Readonly<VideoLayout>;
  readonly assets: readonly AssetRef[];
  readonly frameMs: number;
  /** The hashes of the files the library lacks. */
  readonly offline: ReadonlySet<string>;
  readonly volume: { readonly music: number; readonly effects: number };
  readonly fades: { readonly inMs: number; readonly outMs: number };
  /** The audio tracks soloed in the timeline. */
  readonly solo: ReadonlySet<string>;
}

/** A loop of the video, ms. */
export interface MixLoop {
  readonly in: number;
  readonly out: number;
}

/** The shortest loop the sound loops: under this the turns would be most of it. */
export const MIN_LOOP_MS = 100;

export class PreviewMix {
  private readonly sound: PreviewSound;
  private readonly play: MixPlay;
  private readonly project: () => MixProject;
  private sounds: PlaySounds | null = null;
  private songSent = false;
  /** The samples the worker has, by key. */
  private readonly sent = new Set<string>();
  private readonly media: MediaDecodeCache = new Map();
  private generation = 0;

  constructor(sound: PreviewSound, play: MixPlay, project: () => MixProject) {
    this.sound = sound;
    this.play = play;
    this.project = project;
  }

  /** The mixing of the plan from video `ms` on (looping when `loop` is given and the start is inside it), handed to the worker. */
  async begin(ms: number, mode: FeedStart['mode'], loop: MixLoop | null): Promise<void> {
    const gen = ++this.generation;
    const project = this.project();
    const total = timelineEnd(project.timeline);
    this.sounds ??= playSounds(this.play.play, this.play.events, this.play.look);
    const sounds = this.sounds;
    const media = await mixMediaOf(
      { timeline: project.timeline, look: { layout: project.layout, assets: project.assets } },
      project.offline,
      this.media,
    );
    if (gen !== this.generation) return;
    const planFrom = (start: number): FeedPlan | null => {
      // On the sound's own frame grid, so that the plan's time 0 is a whole sample of the video.
      const fromFrame = frameOfMs(Math.max(0, start));
      const from = (fromFrame * 1000) / PREVIEW_RATE;
      // A cut that starts at the end has nothing to say; the master fades are the export's, at the video's own ends.
      if (!(from < total)) return null;
      const plan = mixPlanOf({
        timeline: project.timeline,
        facts: project.facts,
        layout: project.layout,
        assets: project.assets,
        frameMs: project.frameMs,
        offline: project.offline,
        sounds,
        media,
        volume: project.volume,
        // A cut in the middle has no fade of its own: the stream ramps where the sound joins.
        fades: { inMs: from > 0 ? 0 : project.fades.inMs, outMs: project.fades.outMs },
        solo: { preview: true, tracks: project.solo },
        range: from > 0 ? { start: from, end: total } : null,
      });
      return { plan, fromFrame };
    };
    // The span is on the frame grid of the sound, so that the plan's time 0 is a whole sample.
    const first = planFrom(ms);
    const turn = loop !== null && ms < loop.out && loop.out - loop.in >= MIN_LOOP_MS ? loop : null;
    const lap = turn === null ? null : planFrom(turn.in);
    const assets = await this.assetsFor(
      [first, lap].flatMap((entry) => (entry === null ? [] : [entry.plan])),
      media.sounds,
    );
    if (gen !== this.generation) return;
    this.sound.addAssets(assets.music, assets.samples);
    if (first === null) return;
    this.sound.begin({
      gen,
      mode,
      first,
      loop:
        turn === null || lap === null
          ? null
          : { inFrame: frameOfMs(turn.in), outFrame: frameOfMs(turn.out), plan: lap },
    });
  }

  /** The song (once) and the samples the plans use that the worker does not have yet, decoded. */
  private async assetsFor(
    plans: readonly MixPlan[],
    media: ReadonlyMap<string, Pcm>,
  ): Promise<{ music: Pcm | null | undefined; samples: [string, Pcm][] }> {
    let music: Pcm | null | undefined;
    if (!this.songSent) {
      music = this.play.songUrl === null ? null : await decode(this.play.songUrl);
      this.songSent = true;
    }
    const wanted = new Set(plans.flatMap((plan) => plan.sounds.map((cue) => cue.sample)));
    const samples: [string, Pcm][] = [];
    for (const key of wanted) {
      if (this.sent.has(key) || media.has(key)) continue;
      const pcm = await decode(key);
      this.sent.add(key);
      if (pcm !== null) samples.push([key, pcm]);
    }
    for (const [key, pcm] of media) {
      if (this.sent.has(key)) continue;
      this.sent.add(key);
      samples.push([key, pcm]);
    }
    return { music, samples };
  }
}
