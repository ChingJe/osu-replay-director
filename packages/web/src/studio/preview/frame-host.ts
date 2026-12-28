/** What saving a frame reads of the preview, each time it asks: nothing is kept from before a wait. */

import { messageNaming } from '@ord/core';
import type { CardPlaceJudge, VideoSettings, WidgetSources } from '@ord/core';
import { PerPlay } from '@ord/core/edit';
import type { WidgetFeed } from '../../playback/widget-sources.ts';
import type { PlayRun } from '../control/other-play.ts';
import type { PreviewPlayback } from './preview-source.ts';
import type { PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';

type PreviewSource = Omit<PreviewRendererInput, 'container' | 'size' | 'fps' | 'motionBlur'>;

/** What is known of a play besides its replay. */
export interface FramePlay {
  readonly feed: Readonly<WidgetFeed> | null;
  sources(): WidgetSources | null;
  /** `message` about the play, saying whose it is where the project has more than one. */
  told(message: string): string;
}

export interface FrameParts extends PreviewSource {
  readonly video: VideoSettings;
}

export interface FrameHost {
  readonly plays: PerPlay<FramePlay>;
  gone(): boolean;
  /** What the frame is drawn from now; null once the playback was let go of (`gone`). */
  read(): FrameParts | null;
  scenes(): Promise<PreviewScenes | null>;
  cardPlaces(): CardPlaceJudge | undefined;
  waiting(): void;
}

interface FrameConfig {
  playback(): PreviewPlayback | null;
  /** As an export of the project has them now. */
  video(): VideoSettings;
  scenes(): Promise<PreviewScenes | null>;
  cardPlaces(): CardPlaceJudge | undefined;
  toast(message: string): void;
}

function framePlay(session: PlayRun, told: FramePlay['told']): FramePlay {
  return { feed: session.widgetFeed, sources: () => session.widgetSources ?? null, told };
}

/** Reads what `playback`, the one open now, is drawn from; null once another took its place. */
export function frameHostOf(
  config: FrameConfig,
  playback: PreviewPlayback,
  sourceOf: (playback: PreviewPlayback) => PreviewSource,
  disposed: () => boolean,
): FrameHost {
  const { session, parts, others } = playback;
  const current = (): PreviewPlayback | null => {
    const playback = disposed() ? null : config.playback();
    return playback?.session === session ? playback : null;
  };
  return {
    plays: new PerPlay(
      framePlay(session, (message) =>
        others.length === 0 ? message : messageNaming(1, message, parts.replay?.playerName),
      ),
      others.map((other) => [
        other.play,
        framePlay(other.session, (message) => messageNaming(other.play, message, other.player)),
      ]),
    ),
    gone: () => current() === null,
    read: () => {
      const playback = current();
      return playback && { ...sourceOf(playback), video: config.video() };
    },
    scenes: () => config.scenes(),
    cardPlaces: () => config.cardPlaces(),
    waiting: () => config.toast('Preparing online data…'),
  };
}
