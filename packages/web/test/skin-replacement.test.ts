import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import { applyEdit, clipSkinOf, playfieldClipsOf, skinClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import {
  skinUsesOf,
  skinsNamedBy,
  skinsOfVideo,
  soundSkinsOf,
  withoutSkins,
} from '../src/project/skin-replacement.ts';
import type { SkinnedProject } from '../src/project/skin-replacement.ts';
import { FAILED, wholeProject } from './skin-project.ts';
import { editContext, loadProject } from './project-fixtures.ts';

const replace = (project: SkinnedProject, ...lost: string[]) =>
  withoutSkins(project, new Set(lost), BUILTIN_STYLES);

/** The whole project with every clip that has a skin of its own on `skinId`. */
function projectIn(skinId: string): SkinnedProject {
  const project = wholeProject();
  const named = applyEdit(
    project.timeline,
    { op: 'setClipSkin', clips: skinClipsOf(project.timeline).map((clip) => clip.id), skinId },
    editContext(FAILED),
  );
  if (!named.ok) throw new Error(named.reason);
  return { ...project, timeline: named.timeline };
}

const ownSkins = (timeline: EditTimeline) => [
  ...new Set(skinClipsOf(timeline).map((clip) => clipSkinOf(clip, 'horizontal')?.skinId)),
];

describe('the skins a project names', () => {
  it('are those of its clips, its mod icons, its thumbnail and its new cards, each once', () => {
    const project = projectIn('stable:Mine');
    const scenes = structuredClone(project.scenes);
    scenes.results[0] = { ...scenes.results[0]!, skinId: 'lazer:cards' };
    expect(skinsNamedBy({ ...project, scenes }, BUILTIN_STYLES).sort()).toEqual([
      'imported:icons',
      'lazer:cards',
      'stable:Mine',
    ]);
    expect(new Set(soundSkinsOf(project.timeline))).toEqual(new Set(['stable:Mine']));
  });

  it('leave out the default skin, which is always there', () => {
    const project = loadProject('replay:1', builtinSceneLooks());
    expect(ownSkins(project.timeline)).toEqual(['builtin:clean']);
    expect(skinsNamedBy(project, BUILTIN_STYLES)).toEqual([]);
  });
});

describe('what uses some skins of a project', () => {
  const uses = (project: SkinnedProject, ...ids: string[]) =>
    skinUsesOf(project, new Set(ids), BUILTIN_STYLES);
  const inVideo = (project: SkinnedProject) =>
    [...skinsOfVideo(project.timeline, BUILTIN_STYLES)].sort();
  const NONE = { skin: false, icons: false };

  it('is the video, the thumbnail and the new cards', () => {
    const project = projectIn('stable:Mine');
    expect(inVideo(project)).toEqual(['imported:icons', 'stable:Mine']);
    expect(uses(project, 'stable:Mine')).toEqual({
      video: { skin: true, icons: false },
      offClips: NONE,
      thumbnail: false,
      newCards: false,
    });
    expect(uses(project, 'imported:icons')).toMatchObject({
      video: { skin: false, icons: true },
      thumbnail: true,
    });
  });

  it.each(['clips', 'tracks'])('is not the video when the %s are off', (what) => {
    const project = projectIn('stable:Mine');
    const timeline = structuredClone(project.timeline);
    for (const track of [...timeline.video, ...timeline.audio]) {
      if (what === 'clips') for (const clip of track.clips) clip.disabled = true;
      else if ('muted' in track) track.muted = true;
      else track.disabled = true;
    }
    const off = { ...project, timeline };
    expect(inVideo(off)).toEqual([]);
    expect(uses(off, 'stable:Mine', 'imported:icons')).toEqual({
      video: NONE,
      offClips: { skin: true, icons: true },
      thumbnail: true,
      newCards: false,
    });
  });
});

describe('a project without some of its skins', () => {
  it('is as it is when it names none of them', () => {
    expect(replace(projectIn('imported:there'), 'imported:gone')).toBeNull();
  });

  it('has the default skin in every kind of clip that had the skin, and its mod icons as they were', () => {
    const project = projectIn('imported:gone');
    const before = structuredClone(project);
    const made = replace(project, 'imported:gone')!;
    expect(ownSkins(made.changes.timeline!)).toEqual(['builtin:clean']);
    expect(made.skinClips).toBe(skinClipsOf(project.timeline).length);
    expect(made.icons).toEqual({ clips: 0, thumbnail: false, newCards: false });
    expect(Object.keys(made.changes)).toEqual(['timeline']);
    expect(skinsNamedBy({ ...project, ...made.changes }, BUILTIN_STYLES)).toEqual([
      'imported:icons',
    ]);
    expect(project).toEqual(before);
  });

  it('has text badges where the mod icons were the skin’s: clips, thumbnail and new cards', () => {
    const project = projectIn('stable:Mine');
    const scenes = structuredClone(project.scenes);
    scenes.results[0] = { ...scenes.results[0]!, skinId: 'imported:icons' };
    const made = replace({ ...project, scenes }, 'imported:icons')!;
    expect(made).toMatchObject({
      skinClips: 0,
      icons: { clips: 2, thumbnail: true, newCards: true },
    });
    expect(made.changes.thumbnail!.skinId).toBeUndefined();
    expect(Object.hasOwn(made.changes.scenes!.results[0]!, 'skinId')).toBe(false);
    expect(ownSkins(made.changes.timeline!)).toEqual(['stable:Mine']);
    expect(JSON.stringify(made.changes)).not.toContain('imported:icons');
  });

  it('is put right on a locked track too, and only where the skin is', () => {
    const project = projectIn('imported:there');
    const [playfield] = playfieldClipsOf(project.timeline);
    const timeline: EditTimeline = {
      ...project.timeline,
      video: project.timeline.video.map((track) => ({
        ...track,
        locked: true,
        clips: track.clips.map((clip) =>
          clip.id === playfield!.id
            ? { ...playfield!, look: { ...playfield!.look, skinId: 'imported:gone' } }
            : clip,
        ),
      })),
    };
    const made = replace({ ...project, timeline }, 'imported:gone')!;
    expect(made.skinClips).toBe(1);
    expect(playfieldClipsOf(made.changes.timeline!)[0]!.look).toEqual({
      ...playfield!.look,
      skinId: 'builtin:clean',
    });
    expect(ownSkins(made.changes.timeline!).sort()).toEqual(['builtin:clean', 'imported:there']);
  });
});
