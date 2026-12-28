/** What the preview's picture and sound are made from: the playback, the project and the settings as they are now. */

import { primaryPlayfieldLook, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { assetName, hasAsset, knownAssets, layoutAssets } from '../../assets/asset-catalogue.ts';
import type { ToastKind } from '../../messages.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { PlaybackSession } from '../../playback/session.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { MixProject } from './preview-mix.ts';
import type { PreviewProject, PreviewRendererInput } from './preview-renderer.ts';
import { PreviewResult } from './preview-result.ts';

/** A loaded playback. */
export interface PreviewPlayback {
  readonly parts: PlayParts;
  readonly session: Pick<PlaybackSession, 'events' | 'widgetFeed' | 'widgetSources' | 'result'>;
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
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
  /** What the elements show on a card: the play's result, kept while it says the same. */
  private readonly result = new PreviewResult();
  /** The skin problems told already (the quick and the exact renderer find the same ones). */
  private readonly told = new Set<string>();

  constructor(config: PreviewSourceConfig) {
    this.config = config;
  }

  of(
    playback: PreviewPlayback,
  ): Omit<PreviewRendererInput, 'container' | 'size' | 'fps' | 'motionBlur'> {
    const { widgetFeed, widgetSources } = playback.session;
    return {
      play: playback.parts,
      widgets: widgetFeed ?? { sources: widgetSources },
      facts: this.config.facts,
      look: primaryPlayfieldLook(this.config.state.timeline),
      project: this.project(),
      onProblem: (message) => {
        if (this.told.has(message)) return;
        this.told.add(message);
        this.config.toast(message, 'warning');
      },
    };
  }

  project(): PreviewProject {
    const { timeline, assets, absent } = this.look();
    const { facts, state } = this.config;
    return {
      timeline,
      assets,
      absent,
      offline: new Map([...absent].map((hash) => [hash, assetName(hash)])),
      result: this.result.of(this.config.playback()?.session, facts.play.end),
      lineage: state.lineage,
    };
  }

  mix(): MixProject {
    const { timeline, absent } = this.look();
    return {
      timeline,
      facts: this.config.facts,
      frameMs: 1000 / this.config.prefs().export.video.fps,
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
