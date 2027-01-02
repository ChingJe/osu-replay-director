/**
 * The skins a project names, and the project with some of them replaced: a clip that has a skin
 * of its own takes the default skin, and mod icons go back to text badges. Pure.
 */

import { DEFAULT_SKIN_ID, clipDrawsSkin, withThumbnailSkin } from '@ord/core';
import type { FrameShape, SceneChoice, StyleRegistry } from '@ord/core';
import { clipSkinOf, shapeOf, skinClipsOf, styledOwnerOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioProject } from './project.ts';

export type SkinnedProject = Pick<StudioProject, 'timeline' | 'thumbnail' | 'scenes'>;

type Clip = EditTimeline['video'][number]['clips'][number];
type SoundClip = EditTimeline['audio'][number]['clips'][number];

/** The skin `clip` takes its mod icons from; undefined on text badges and for any other clip. */
function modIconSkin(
  clip: Readonly<Clip>,
  styles: StyleRegistry,
  shape: FrameShape,
): string | undefined {
  if (clip.kind !== 'element' && clip.kind !== 'scene') return;
  return clip.kind === 'element' && clipDrawsSkin(styles, styledOwnerOf(clip, shape))
    ? undefined
    : clip.skinId;
}

/** The skins the clips of `timeline` name, for what they draw and play and for their mod icons. */
function clipSkinsNamed(timeline: Readonly<EditTimeline>, styles: StyleRegistry): string[] {
  const shape = shapeOf(timeline);
  return [
    ...skinClipsOf(timeline, styles).flatMap(
      (clip) => clipSkinOf(clip, shape, styles)?.skinId ?? [],
    ),
    ...timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) => modIconSkin(clip, styles, shape) ?? []),
    ),
  ];
}

/** Every skin `project` names but the default one, which the application brings. */
export function skinsNamedBy(project: Readonly<SkinnedProject>, styles: StyleRegistry): string[] {
  const { timeline, thumbnail, scenes } = project;
  const named = [
    ...clipSkinsNamed(timeline, styles),
    ...(thumbnail.skinId === undefined ? [] : [thumbnail.skinId]),
    ...Object.values(scenes).flatMap((looks: readonly SceneChoice[]) =>
      looks.flatMap((look) => look.skinId ?? []),
    ),
  ];
  return [...new Set(named)].filter((id) => id !== DEFAULT_SKIN_ID);
}

/** `timeline` with only the clips its video shows and plays (`on`), or only the others. */
function clipsOf(timeline: Readonly<EditTimeline>, on: boolean): EditTimeline {
  const kept =
    (off: boolean) =>
    (clip: Clip | SoundClip): boolean =>
      on !== (off || clip.disabled);
  return {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.filter(kept(track.disabled)),
    })),
    audio: timeline.audio.map((track) => ({
      ...track,
      clips: track.clips.filter(kept(track.muted)),
    })),
  };
}

/** The skins the video of `timeline` is drawn and heard with. */
export function skinsOfVideo(
  timeline: Readonly<EditTimeline>,
  styles: StyleRegistry,
): ReadonlySet<string> {
  return new Set(clipSkinsNamed(clipsOf(timeline, true), styles));
}

/** The skins the sounds of `timeline` are taken from. */
export function soundSkinsOf(timeline: Readonly<EditTimeline>): string[] {
  const shape = shapeOf(timeline);
  return timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) => clipSkinOf(clip, shape)?.skinId ?? []),
  );
}

export interface SkinReplacement {
  /** What of the project changes. */
  readonly changes: Partial<SkinnedProject>;
  /** How many clips took the default skin. */
  readonly skinClips: number;
  /** What went back to text badges. */
  readonly icons: {
    readonly clips: number;
    readonly thumbnail: boolean;
    readonly newCards: boolean;
  };
}

function withDefaultSkin<C extends Clip | SoundClip>(clip: C): C {
  return clip.kind === 'playfield' || clip.kind === 'fail'
    ? { ...clip, look: { ...clip.look, skinId: DEFAULT_SKIN_ID } }
    : { ...clip, skinId: DEFAULT_SKIN_ID };
}

function withoutSkin<T extends { skinId?: string | undefined }>(value: T): T {
  const { skinId: _skin, ...rest } = value;
  return rest as T;
}

/** `project` without the skins `lost`; null when it names none of them. */
export function withoutSkins(
  project: Readonly<SkinnedProject>,
  lost: ReadonlySet<string>,
  styles: StyleRegistry,
): SkinReplacement | null {
  const { timeline, thumbnail, scenes } = project;
  let skinClips = 0;
  let iconClips = 0;
  const shape = shapeOf(timeline);
  const own = <C extends Clip | SoundClip>(clip: C): C => {
    const skinId = clipSkinOf(clip, shape, styles)?.skinId;
    if (skinId === undefined || !lost.has(skinId)) return clip;
    skinClips++;
    return withDefaultSkin(clip);
  };
  const icons = (clip: Clip): Clip => {
    const skinId = modIconSkin(clip, styles, shape);
    if (skinId === undefined || !lost.has(skinId)) return clip;
    iconClips++;
    return withoutSkin(clip as Extract<Clip, { kind: 'element' | 'scene' }>);
  };
  const replaced: EditTimeline = {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => icons(own(clip))),
    })),
    audio: timeline.audio.map((track) => ({ ...track, clips: track.clips.map(own) })),
  };
  const lostLook = (look: SceneChoice): boolean =>
    look.skinId !== undefined && lost.has(look.skinId);
  const newCards = Object.values(scenes).some((looks: readonly SceneChoice[]) =>
    looks.some(lostLook),
  );
  const lostThumbnail = thumbnail.skinId !== undefined && lost.has(thumbnail.skinId);
  if (skinClips + iconClips === 0 && !lostThumbnail && !newCards) return null;
  return {
    changes: {
      ...(skinClips + iconClips === 0 ? {} : { timeline: replaced }),
      ...(lostThumbnail ? { thumbnail: withThumbnailSkin(thumbnail, null) } : {}),
      ...(newCards
        ? {
            scenes: Object.fromEntries(
              Object.entries(scenes).map(([kind, looks]: [string, readonly SceneChoice[]]) => [
                kind,
                looks.map((look) => (lostLook(look) ? withoutSkin(look) : look)),
              ]),
            ) as unknown as SkinnedProject['scenes'],
          }
        : {}),
    },
    skinClips,
    icons: { clips: iconClips, thumbnail: lostThumbnail, newCards },
  };
}

/** `project` with only its thumbnail without the skins `lost`; null when it has none of them. */
export function withoutThumbnailSkin(
  { thumbnail }: Readonly<Pick<SkinnedProject, 'thumbnail'>>,
  lost: ReadonlySet<string>,
): SkinReplacement | null {
  if (thumbnail.skinId === undefined || !lost.has(thumbnail.skinId)) return null;
  return {
    changes: { thumbnail: withThumbnailSkin(thumbnail, null) },
    skinClips: 0,
    icons: { clips: 0, thumbnail: true, newCards: false },
  };
}

export interface ClipUses {
  /** Clips that draw or play with the skins themselves. */
  readonly skin: boolean;
  /** Clips that draw their mod icons. */
  readonly icons: boolean;
}

/** What of a project uses some skins. */
export interface SkinUses {
  readonly video: ClipUses;
  /** The clips the video does not show: disabled, or on a hidden or muted track. */
  readonly offClips: ClipUses;
  readonly thumbnail: boolean;
  readonly newCards: boolean;
}

/** What of `project` uses the skins `ids`. */
export function skinUsesOf(
  project: Readonly<SkinnedProject>,
  ids: ReadonlySet<string>,
  styles: StyleRegistry,
): SkinUses {
  const usesOf = (timeline: EditTimeline): ClipUses => {
    const made = withoutSkins({ ...project, timeline }, ids, styles);
    return { skin: (made?.skinClips ?? 0) > 0, icons: (made?.icons.clips ?? 0) > 0 };
  };
  const all = withoutSkins(project, ids, styles)?.icons;
  return {
    video: usesOf(clipsOf(project.timeline, true)),
    offClips: usesOf(clipsOf(project.timeline, false)),
    thumbnail: all?.thumbnail ?? false,
    newCards: all?.newCards ?? false,
  };
}
