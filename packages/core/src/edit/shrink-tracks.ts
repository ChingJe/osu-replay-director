import { copyData } from '../field-checks.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ElementClip, VideoClip } from './edit-timeline.ts';
import type { ElementLook } from './element-look.ts';
import { CLIP_DEFAULTS, restingTransform, videoTrack } from './element-tracks.ts';
import { EDIT_LIMITS } from './limits.ts';
import { savedElementClips } from './preset-tracks.ts';
import type { LayoutPresetTracks, LayoutPresetVideoTrack } from './preset-tracks.ts';
import { SHRUNK_FRAME } from './shrink-frame.ts';
import { shrunkElement, shrunkPlay } from './shrink-transform.ts';
import type { ShrinkContext } from './shrink-transform.ts';

interface AddedText {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly box: Readonly<LayoutRect>;
  readonly size: number;
}

const ADDED_TEXTS: readonly AddedText[] = [
  {
    id: 'vertical-title',
    name: 'Song title',
    text: '{title}\n[{diff}]',
    box: { x: 72, y: 230, width: 936, height: 370 },
    size: 64,
  },
  {
    id: 'vertical-player',
    name: 'Player and mods',
    text: '{player}\n+{mods} · ★{stars}',
    box: { x: 192, y: 1313, width: 696, height: 220 },
    size: 52,
  },
];

/** What a vertical style of an element already says, of the same as the text says. */
const SAID_BY: Readonly<Record<string, ElementClip['type']>> = {
  'vertical-title': 'mapInfo',
  'vertical-player': 'playerInfo',
};

export function seenClips<T extends Pick<VideoClip, 'disabled'>>(track: {
  readonly disabled: boolean;
  readonly clips: readonly T[];
}): T[] {
  return track.disabled ? [] : track.clips.filter(({ disabled }) => !disabled);
}

const CLEARANCE = 16;
/** A text in a lower box than this would be a line of a few words. */
const LEAST_HEIGHT = 180;

/** The highest box from `box.y` down to `bottom` that is clear of `taken`; null when there is none. */
function clearBox(
  box: Readonly<LayoutRect>,
  bottom: number,
  taken: readonly Readonly<LayoutRect>[],
): LayoutRect | null {
  const beside = taken
    .filter(({ x, width }) => x < box.x + box.width && x + width > box.x)
    .toSorted((a, b) => a.y - b.y);
  let y = box.y;
  for (const other of [...beside, null]) {
    const end = other === null ? bottom : Math.min(bottom, other.y - CLEARANCE);
    const height = Math.min(box.height, end - y);
    if (height >= Math.min(box.height, LEAST_HEIGHT)) return { ...box, y, height };
    if (other !== null) y = Math.max(y, other.y + other.height + CLEARANCE);
  }
  return null;
}

/**
 * The texts to add over and under a picture whose elements are `elements`: those that a vertical
 * style among them does not say already, clear of where these styles stand.
 */
export function textsBeside(
  elements: readonly Readonly<ElementLook & Pick<ElementClip, 'transform'>>[],
  { styles, verticalBoxOf }: Pick<ShrinkContext, 'styles' | 'verticalBoxOf'>,
): ReadonlyMap<string, LayoutRect> {
  const vertical = elements.filter(
    ({ styleId }) => styles.get(styleId)?.orientation === 'vertical',
  );
  const taken = vertical.flatMap((clip) => clip.transform.rect ?? verticalBoxOf(clip) ?? []);
  return new Map(
    ADDED_TEXTS.flatMap(({ id, box }): [string, LayoutRect][] => {
      if (vertical.some(({ type }) => type === SAID_BY[id])) return [];
      const over = box.y < SHRUNK_FRAME.y;
      const free = clearBox(box, over ? SHRUNK_FRAME.y : REFERENCE_FRAMES.vertical.height, taken);
      return free === null ? [] : [[id, free]];
    }),
  );
}

export const ADDED_TEXT_TRACKS: readonly string[] = ADDED_TEXTS.map(({ id }) => id);

/** Whether `clip` still says what was added on the track `trackId`: with other words it is the user's. */
export function isAddedText(trackId: string, clip: Readonly<VideoClip>): boolean {
  const added = ADDED_TEXTS.find(({ id }) => id === trackId);
  if (added === undefined || clip.kind !== 'element' || clip.type !== 'text') return false;
  return (clip.options as { text?: unknown }).text === added.text;
}

export function addedTextClipId(id: string): string {
  return `${id}-text`;
}

export function addedTexts(
  places: ReadonlyMap<string, LayoutRect>,
  theme: Readonly<ComponentTheme> = CLASSIC_THEME,
): {
  readonly track: { readonly id: string; readonly name: string };
  readonly clip: Omit<ElementClip, 'start' | 'duration'>;
}[] {
  const style = BUILTIN_STYLES.get('builtin:text.plain')!;
  return ADDED_TEXTS.filter(({ id }) => places.has(id)).map(({ id, name, text, size }) => ({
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
      transform: restingTransform(places.get(id)!),
    },
  }));
}

function savedTexts(
  places: ReadonlyMap<string, LayoutRect>,
  theme: Readonly<ComponentTheme> | undefined,
): LayoutPresetVideoTrack[] {
  return addedTexts(places, theme).map(({ track, clip }) => ({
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
  const places = textsBeside(
    result.video.flatMap((entry) => ('clips' in entry ? seenClips(entry) : [])),
    context,
  );
  const texts = savedTexts(places, savedElementClips(tracks)[0]?.theme);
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
