/**
 * The skins a project names, and the project with some of them replaced: a clip that has a skin
 * of its own takes the default skin, and mod icons go back to text badges. Pure.
 */

import { DEFAULT_SKIN_ID, clipDrawsSkin, withThumbnailSkin } from '@ord/core';
import type { SceneChoice, StyleRegistry } from '@ord/core';
import { clipSkinOf, skinClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioProject } from './project.ts';

export type SkinnedProject = Pick<StudioProject, 'timeline' | 'thumbnail' | 'scenes'>;

type Clip = EditTimeline['video'][number]['clips'][number];
type SoundClip = EditTimeline['audio'][number]['clips'][number];

/** The skin `clip` takes its mod icons from; undefined on text badges and for any other clip. */
function modIconSkin(clip: Readonly<Clip>, styles: StyleRegistry): string | undefined {
  if (clip.kind !== 'element' && clip.kind !== 'scene') return;
  return clip.kind === 'element' && clipDrawsSkin(styles, clip) ? undefined : clip.skinId;
}

/** Every skin `project` names but the default one, which the application brings. */
export function skinsNamedBy(project: Readonly<SkinnedProject>, styles: StyleRegistry): string[] {
  const { timeline, thumbnail, scenes } = project;
  const named = [
    ...skinClipsOf(timeline, styles).map((clip) => clipSkinOf(clip, styles)?.skinId),
    ...timeline.video.flatMap((track) => track.clips.map((clip) => modIconSkin(clip, styles))),
    thumbnail.skinId,
    ...Object.values(scenes).flatMap((looks: readonly SceneChoice[]) =>
      looks.map((look) => look.skinId),
    ),
  ];
  return [...new Set(named)].filter((id) => id !== undefined && id !== DEFAULT_SKIN_ID) as string[];
}

/** The skins the sounds of `timeline` are taken from. */
export function soundSkinsOf(timeline: Readonly<EditTimeline>): string[] {
  return timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) => clipSkinOf(clip)?.skinId ?? []),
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
  const own = <C extends Clip | SoundClip>(clip: C): C => {
    const skinId = clipSkinOf(clip, styles)?.skinId;
    if (skinId === undefined || !lost.has(skinId)) return clip;
    skinClips++;
    return withDefaultSkin(clip);
  };
  const icons = (clip: Clip): Clip => {
    const skinId = modIconSkin(clip, styles);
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
