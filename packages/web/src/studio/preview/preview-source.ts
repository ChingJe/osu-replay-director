/** What the preview's picture and sound are made from: the playback, the project and the settings as they are now. */

import { PerPlay, primaryPlayfieldLook, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayFacts, PlayNumber } from '@ord/core/edit';
import { assetName, hasAsset, knownAssets, layoutAssets } from '../../assets/asset-catalogue.ts';
import type { ToastKind } from '../../messages.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { OtherPlayLoaded, PlayRun } from '../control/other-play.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { HudState } from '../../render/types.ts';
import type { MixProject } from './preview-mix.ts';
import type { PreviewProject, PreviewRendererInput } from './preview-renderer.ts';
import { PreviewResult } from './preview-result.ts';

/** A loaded playback. */
export interface PreviewPlayback {
  readonly parts: PlayParts;
  readonly session: PlayRun;
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
  /** The plays of the project besides the first, which the rest is of. */
  readonly others: readonly Pick<
    OtherPlayLoaded,
    'play' | 'player' | 'parts' | 'session' | 'facts'
  >[];
}

/** One play of a loaded playback. */
export interface PreviewPlay {
  readonly parts: PlayParts;
  readonly session: PlayRun;
  readonly facts: Readonly<PlayFacts>;
}

export interface PreviewSourceConfig {
  readonly state: StudioState;
  readonly facts: Readonly<PlayFacts>;
  /** The playback to draw; null until it is loaded. */
  playback(): PreviewPlayback | null;
  /** The player's settings now. */
  prefs(): Prefs;
  /** The audio tracks soloed in the timeline. */
  solo(): ReadonlySet<string>;
  toast(message: string, kind?: ToastKind): void;
}

export class PreviewSource {
  private readonly config: PreviewSourceConfig;
  /** What the elements show on a card: the result of each play, kept while it says the same. */
  private readonly made = new Map<PlayNumber, PreviewResult>();
  private results: PerPlay<HudState> | null = null;
  /** The skin problems told already (the quick and the exact renderer find the same ones). */
  private readonly told = new Set<string>();

  constructor(config: PreviewSourceConfig) {
    this.config = config;
  }

  of(
    playback: PreviewPlayback,
  ): Omit<PreviewRendererInput, 'container' | 'size' | 'fps' | 'motionBlur'> {
    const { timeline } = this.config.state;
    return {
      plays: this.playsOf(playback).map(({ parts, session, facts }, play) => ({
        play: parts,
        widgets: session.widgetFeed ?? { sources: session.widgetSources },
        facts,
        look: primaryPlayfieldLook(timeline, play),
      })),
      project: this.project(playback),
      onProblem: (message) => {
        if (this.told.has(message)) return;
        this.told.add(message);
        this.config.toast(message, 'warning');
      },
    };
  }

  /** Every play of `playback`, each whole. */
  playsOf({ parts, session, others }: PreviewPlayback): PerPlay<PreviewPlay> {
    return new PerPlay<PreviewPlay>(
      { parts, session, facts: this.config.facts },
      others.map((other) => [other.play, other] as const),
    );
  }

  /** Another object only when a play's result says something else. */
  private resultsOf(playback: PreviewPlayback): PerPlay<HudState> {
    const results = this.playsOf(playback).map(({ session, facts }, play) => {
      const kept = this.made.get(play) ?? new PreviewResult();
      this.made.set(play, kept);
      return kept.of(session, facts.play.end);
    });
    const before = this.results?.all() ?? [];
    const same = results.all().every((result, index) => result === before[index]);
    if (this.results === null || !same) this.results = results;
    return this.results;
  }

  project(playback: PreviewPlayback): PreviewProject {
    const { timeline, assets, absent } = this.look();
    const { state } = this.config;
    return {
      timeline,
      assets,
      absent,
      offline: new Map([...absent].map((hash) => [hash, assetName(hash)])),
      results: this.resultsOf(playback),
      lineage: state.lineage,
    };
  }

  mix(playback: PreviewPlayback): MixProject {
    const { timeline, absent } = this.look();
    return {
      timeline,
      facts: this.playsOf(playback).map(({ facts }) => facts),
      frameMs: 1000 / this.config.prefs().export.video.fps,
      songOffsetMs: this.config.state.project.songOffsetMs,
      offline: absent,
      solo: this.config.solo(),
      normalize: timeline.master.normalize ? timeline.master.targetLufs : null,
    };
  }

  /** The video's look and the files of its elements, and which of them the library lacks. */
  private look(): {
    timeline: EditTimeline;
    assets: ReturnType<typeof layoutAssets>;
    absent: Set<string>;
  } {
    const { timeline } = this.config.state;
    const assets = layoutAssets({ clips: styledClipsOf(timeline) }, knownAssets(), timeline);
    const absent = new Set(assets.filter((asset) => !hasAsset(asset.sha256)).map((a) => a.sha256));
    return { timeline, assets, absent };
  }
}
