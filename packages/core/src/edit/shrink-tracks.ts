/**
 * The tracks of a horizontal layout preset as a vertical project takes them: every element and the
 * playfield where the horizontal picture is in the vertical one, and a text above and below it.
 */

import { copyData } from '../field-checks.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ElementClip } from './edit-timeline.ts';
import { CLIP_DEFAULTS, restingTransform, videoTrack } from './element-tracks.ts';
import { EDIT_LIMITS } from './limits.ts';
import { savedElementClips } from './preset-tracks.ts';
import type { LayoutPresetTracks, LayoutPresetVideoTrack } from './preset-tracks.ts';
import { shrunkElement, shrunkPlay } from './shrink-transform.ts';
import type { ShrinkContext } from './shrink-transform.ts';

interface AddedText {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly box: Readonly<LayoutRect>;
  readonly size: number;
}

/** The texts above and below the horizontal picture, by the tracks they are on. */
const ADDED_TEXTS: readonly AddedText[] = [
  {
    id: 'vertical-title',
    name: 'Song title',
    text: '{title}\n[{diff}]',
    box: { x: 60, y: 160, width: 960, height: 440 },
    size: 64,
  },
  {
    id: 'vertical-player',
    name: 'Player and mods',
    text: '{player}\n+{mods} · ★{stars}',
    box: { x: 60, y: 1313, width: 960, height: 220 },
    size: 52,
  },
];

export const ADDED_TEXT_TRACKS: readonly string[] = ADDED_TEXTS.map(({ id }) => id);

/** The clip of the added text track `id`. */
export function addedTextClipId(id: string): string {
  return `${id}-text`;
}

/** The added texts without their times, in the look `theme`. */
export function addedTexts(theme: Readonly<ComponentTheme> = CLASSIC_THEME): {
  readonly track: { readonly id: string; readonly name: string };
  readonly clip: Omit<ElementClip, 'start' | 'duration'>;
}[] {
  const style = BUILTIN_STYLES.get('builtin:text.plain')!;
  return ADDED_TEXTS.map(({ id, name, text, box, size }) => ({
    track: { id, name },
    clip: {
      id: addedTextClipId(id),
      kind: 'element',
      ...CLIP_DEFAULTS,
      type: 'text',
      styleId: style.id,
      options: { ...defaultOptions(style.options), text, size },
      theme: copyData(theme) as ComponentTheme,
      anchor: 'center',
      replay: null,
      media: { inPoint: 0, speed: 1 },
      transform: restingTransform(box),
    },
  }));
}

function savedTexts(theme: Readonly<ComponentTheme> | undefined): LayoutPresetVideoTrack[] {
  return addedTexts(theme).map(({ track, clip }) => ({
    ...videoTrack(track.id, track.name, []),
    clips: [
      {
        ...clip,
        replay: null,
        timing: {
          start: { to: 'gameplayStart', offset: 0 },
          end: { to: 'gameplayEnd', offset: 0 },
        },
      },
    ],
  }));
}

/**
 * `tracks` of a horizontal layout preset for a vertical project. The texts go under the cards and
 * over the play, unless a track of theirs is there already or there is no room for them.
 */
export function shrunkTracks(
  tracks: Readonly<LayoutPresetTracks>,
  context: ShrinkContext,
): LayoutPresetTracks {
  const result: LayoutPresetTracks = { ...copyData(tracks), horizontalPicture: true };
  result.video = result.video.map((entry) => {
    if ('clips' in entry) {
      return { ...entry, clips: entry.clips.map((clip) => shrunkElement(clip, context)) };
    }
    if (entry.role !== 'playfield') return entry;
    const transform = entry.transform ?? restingTransform();
    return { ...entry, transform: shrunkPlay(transform, context.playfield) };
  });
  const texts = savedTexts(savedElementClips(tracks)[0]?.theme);
  if (
    result.video.some(({ id }) => ADDED_TEXT_TRACKS.includes(id)) ||
    result.video.length + texts.length > EDIT_LIMITS.videoTracks
  ) {
    return result;
  }
  const place = (role: string): number =>
    result.video.findIndex((entry) => 'role' in entry && entry.role === role);
  result.video.splice(Math.max(place('cards'), place('playfield') + 1, 0), 0, ...texts);
  return result;
}
