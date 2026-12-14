/**
 * The two parts a storyboard is drawn in, each by a clip of its own: the part behind the objects
 * (Background, Pass, Foreground and the numbered layers, which osu!lazer puts between the
 * Foreground and the Overlay, behind the objects) and the part in front of them (the Overlay).
 * The video is drawn by neither. The Fail layer is in the part behind the objects, shown only
 * while the play is failing (`layerShown`).
 */

import { layerShown, passingAt } from './passing.ts';
import type { FailingSpan } from './passing.ts';
import type { Storyboard } from './types.ts';

/** The parts of a storyboard a clip can draw. */
export const STORYBOARD_PARTS = ['back', 'front'] as const;

export type StoryboardPart = (typeof STORYBOARD_PARTS)[number];

/** The part layer `name` is drawn in; null for the layer no clip draws (the video). */
export function drawnPartOf(name: string): StoryboardPart | null {
  switch (name) {
    case 'Video':
      return null;
    case 'Overlay':
      return 'front';
    default:
      return 'back';
  }
}

/** A sound the storyboard plays, as the time line reads it. */
export interface StoryboardSampleFact {
  /** Beatmap ms. */
  readonly time: number;
  /** The file as written, with `/` separators. */
  readonly path: string;
  /** 0 to 100. */
  readonly volume: number;
  /** The layer it is in (see `StoryboardLayer.name`). */
  readonly layer: string;
}

/** What a storyboard holds for the clips of a time line. */
export interface StoryboardContents {
  /**
   * Whether anything can be drawn behind the objects. The Fail layer counts here: its clip is the
   * one that will draw it, and a storyboard without an Overlay is counted as it always was.
   */
  readonly back: boolean;
  /** Whether anything can be drawn in front of the objects (the Overlay). */
  readonly front: boolean;
  /** Every sample of every layer, in time order (those of one time in the order read). */
  readonly samples: readonly StoryboardSampleFact[];
  /**
   * The storyboard asks for the skin's pictures (`UseSkinSprites: 1`) and has pictures to look up:
   * its clips keep a skin of their own. Absent otherwise.
   */
  readonly skinSprites?: true;
  /**
   * A picture of the storyboard has a trigger group that waits for something in the play (the
   * clips' facts then carry what the play did). Absent otherwise.
   */
  readonly triggers?: true;
}

/** What `storyboard` holds for the clips. */
export function storyboardContents(storyboard: Storyboard): StoryboardContents {
  let back = false;
  let front = false;
  let triggers = false;
  for (const object of storyboard.objects) {
    // `objects` holds only what is drawn; the video is not a picture of a clip.
    if (object.kind === 'video') continue;
    if (object.layer === 'Overlay') front = true;
    else back = true;
    if (object.triggers.length > 0 && object.triggers.some((group) => group.hasCommands)) {
      triggers = true;
    }
  }
  const samples: StoryboardSampleFact[] = [];
  for (const layer of storyboard.layers) {
    for (const element of layer.elements) {
      if (element.kind !== 'sample') continue;
      const { time, path, volume } = element;
      samples.push({ time, path, volume, layer: element.layer });
    }
  }
  // A stable sort: samples of one time keep the order they were read in.
  samples.sort((a, b) => a.time - b.time);
  return {
    back,
    front,
    samples,
    ...(storyboard.useSkinSprites && (back || front) ? { skinSprites: true as const } : {}),
    ...(triggers ? { triggers: true as const } : {}),
  };
}

/**
 * The samples of `contents` a storyboard's sound clip plays: those of every layer a clip draws
 * (not the video's) that is shown in the play's state at the sample's time, in time order. As in
 * osu!lazer, a layer that is not shown plays nothing: without `failing` the play is taken to pass
 * throughout, so the Fail layer is silent.
 */
export function playedSamples(
  contents: StoryboardContents | undefined,
  failing?: readonly FailingSpan[],
): readonly StoryboardSampleFact[] {
  return (contents?.samples ?? []).filter(
    (sample) =>
      drawnPartOf(sample.layer) !== null &&
      layerShown(sample.layer, passingAt(failing, sample.time)),
  );
}
