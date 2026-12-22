/** What saving a frame reads of the preview, each time it asks: nothing is kept from before a wait. */

import type { CardPlaceJudge, VideoSettings, WidgetSources } from '@ord/core';
import type { PlaybackSession } from '../../playback/session.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';

type PreviewSource = Omit<PreviewRendererInput, 'container' | 'size' | 'fps' | 'motionBlur'>;

export interface FrameParts extends PreviewSource {
  readonly video: VideoSettings;
}

export interface FrameHost {
  readonly feed: Readonly<WidgetFeed> | null;
  sources(): WidgetSources | null;
  /** Whether the playback was let go of. */
  gone(): boolean;
  /** What the frame is drawn from now; null once `gone`. */
  read(): FrameParts | null;
  scenes(): Promise<PreviewScenes | null>;
  cardPlaces(): CardPlaceJudge | undefined;
  /** Tells that the website's data is waited for. */
  waiting(): void;
}

interface FrameConfig<Playback> {
  playback(): Playback | null;
  prefs(): Prefs;
  scenes(): Promise<PreviewScenes | null>;
  cardPlaces(): CardPlaceJudge | undefined;
  toast(message: string): void;
}

/** The host of a frame of the playback `config` has now. */
export function frameHostOf<
  Playback extends { readonly session: Pick<PlaybackSession, 'widgetFeed' | 'widgetSources'> },
>(
  config: FrameConfig<Playback>,
  sourceOf: (playback: Playback) => PreviewSource,
  disposed: () => boolean,
): FrameHost {
  const session = config.playback()?.session ?? null;
  const current = (): Playback | null => {
    const playback = disposed() ? null : config.playback();
    return playback?.session === session ? playback : null;
  };
  return {
    feed: session?.widgetFeed ?? null,
    sources: () => session?.widgetSources ?? null,
    gone: () => current() === null,
    read: () => {
      const playback = current();
      return playback && { ...sourceOf(playback), video: config.prefs().export.video };
    },
    scenes: () => config.scenes(),
    cardPlaces: () => config.cardPlaces(),
    waiting: () => config.toast('Preparing online data…'),
  };
}
