/**
 * What the `Skin` rows of the Inspector show and write for a selection of clips of several kinds:
 * the clips that have a skin among them, `Mixed` when their skins differ, the switch for the ones
 * that have it, and the mod icons never.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '@ord/core';
import { clipSkinOf, linkOf, skinClipsOf } from '@ord/core/edit';
import type { AudioClip, EditTimeline, VideoClip } from '@ord/core/edit';
import { acrossSkinOf, selectionSkinOf, skinTargetsOf } from '../src/project/skin-selection.ts';
import { FAILED, wholeProject } from './skin-project.ts';
import { newState } from './project-fixtures.ts';

const clipsOf = (timeline: EditTimeline): (AudioClip | VideoClip)[] => [
  ...timeline.video.flatMap((track) => track.clips),
  ...timeline.audio.flatMap((track) => track.clips),
];

describe('the Skin row of a selection of several kinds of clip', () => {
  const project = wholeProject();
  const all = clipsOf(project.timeline);
  const pick = (kind: string): (AudioClip | VideoClip)[] =>
    all.filter((clip) => clip.kind === kind);
  const plain = all.find(
    (clip) => clip.kind === 'element' && !skinClipsOf(project.timeline).includes(clip as never),
  )!;

  it('is there for a selection of gameplay, skin elements, game sound and plain elements', () => {
    const selection = [...pick('playfield'), ...pick('gameplayAudio'), plain, ...pick('fail')];
    const skins = acrossSkinOf(selection, BUILTIN_STYLES, false);
    expect(skins).not.toBeNull();
    // Only the clips that have a skin are written; the plain element is not.
    expect(skins!.clips.map((clip) => clip.kind).sort()).toEqual(
      ['fail', 'gameplayAudio', 'gameplayAudio', 'playfield'].sort(),
    );
    expect(skins!.clips.map((clip) => clip.id)).not.toContain(plain.id);
  });

  it('shows the shared skin, and Mixed (no value) when the clips differ', () => {
    const selection = [...pick('playfield'), ...pick('gameplayAudio')];
    expect(acrossSkinOf(selection, BUILTIN_STYLES, false)!.skinId).toBe('builtin:clean');
    const state = newState(project, FAILED);
    const [playfield] = pick('playfield');
    state.edit({
      op: 'setPlayfieldLook',
      clips: [playfield!.id],
      patch: { skinId: 'imported:neon' },
    });
    const mixed = acrossSkinOf(
      [...pick('playfield'), ...pick('gameplayAudio')].map((clip) =>
        clipsOf(state.timeline).find((now) => now.id === clip.id)!,
      ),
      BUILTIN_STYLES,
      false,
    );
    expect(mixed!.skinId).toBeNull();
  });

  it('has the switch only for the clips that have one', () => {
    const sounds = acrossSkinOf(pick('gameplayAudio'), BUILTIN_STYLES, false);
    // A selection of game sound clips only has its own section's row.
    expect(sounds).toBeNull();
    const withSound = acrossSkinOf(
      [...pick('gameplayAudio'), ...pick('playfield')],
      BUILTIN_STYLES,
      false,
    )!;
    expect(withSound.ignoreBeatmapSkin!.clips).toEqual(pick('playfield').map((clip) => clip.id));
    expect(withSound.ignoreBeatmapSkin!.value).toBe(false);
  });

  it('is not there for a selection a single section of the Inspector covers', () => {
    expect(acrossSkinOf([...pick('playfield'), ...pick('fail')], BUILTIN_STYLES, false)).toBeNull();
    expect(acrossSkinOf(pick('gameplayAudio'), BUILTIN_STYLES, false)).toBeNull();
    const elements = skinClipsOf(project.timeline).filter((clip) => clip.kind === 'element');
    expect(acrossSkinOf(elements, BUILTIN_STYLES, true)).toBeNull();
    // Elements that are not in one style section get the row.
    expect(acrossSkinOf(elements, BUILTIN_STYLES, false)).not.toBeNull();
    // Nothing with a skin: no row.
    expect(acrossSkinOf([plain, ...pick('background')], BUILTIN_STYLES, false)).toBeNull();
    expect(selectionSkinOf([plain], BUILTIN_STYLES)).toBeNull();
  });

  it('writes the skin to the clips that have one, never the mod icons, and is one step', () => {
    const state = newState(project, FAILED);
    const selection = [...pick('playfield'), ...pick('gameplayAudio'), plain, ...pick('fail')];
    const skins = acrossSkinOf(selection, BUILTIN_STYLES, false)!;
    const before = clipsOf(state.timeline);
    const outcome = state.edit({
      op: 'setClipSkin',
      clips: skins.clips.map((clip) => clip.id),
      skinId: 'imported:neon',
    });
    expect(outcome.ok).toBe(true);
    for (const clip of clipsOf(state.timeline)) {
      const was = before.find((entry) => entry.id === clip.id)!;
      if (skins.clips.some((entry) => entry.id === clip.id)) {
        expect(clipSkinOf(clip)?.skinId, `${clip.kind}`).toBe('imported:neon');
      } else {
        // The plain element, the leaderboards on mod icons and the cards: untouched.
        expect(clip, `${clip.kind} ${clip.id}`).toEqual(was);
      }
    }
    expect(state.project.thumbnail).toEqual(project.thumbnail);
    state.undo();
    expect(clipsOf(state.timeline)).toEqual(before);
  });
});

describe('the clips a Skin edit in the panel of a clicked clip writes', () => {
  const project = wholeProject();
  const all = clipsOf(project.timeline);
  const playfield = all.find((clip) => clip.kind === 'playfield')!;
  const link = linkOf(project.timeline, playfield.id);

  it('are the clips of its link that have a skin when the link is selected whole', () => {
    expect(link).toBeDefined();
    const targets = skinTargetsOf(project.timeline, link!.clips, [playfield.id], BUILTIN_STYLES);
    expect(targets.sort()).toEqual([...link!.clips].sort());
    // The game sound clip and the failure effect come with the gameplay clip.
    expect(targets.length).toBeGreaterThan(1);
  });

  it('are the clip alone when it is selected alone (Alt-click), or with clips that are no link', () => {
    expect(skinTargetsOf(project.timeline, [playfield.id], [playfield.id], BUILTIN_STYLES)).toEqual(
      [playfield.id],
    );
    const other = all.find((clip) => clip.kind === 'element')!;
    expect(
      skinTargetsOf(project.timeline, [playfield.id, other.id], [playfield.id], BUILTIN_STYLES),
    ).toEqual([playfield.id]);
  });

  it('write the skin to the whole link as one step and leave the elements as they are', () => {
    const state = newState(project, FAILED);
    const targets = skinTargetsOf(state.timeline, link!.clips, [playfield.id], BUILTIN_STYLES);
    expect(state.edit({ op: 'setClipSkin', clips: targets, skinId: 'imported:neon' }).ok).toBe(
      true,
    );
    for (const id of link!.clips) {
      expect(clipSkinOf(clipsOf(state.timeline).find((clip) => clip.id === id)!)?.skinId).toBe(
        'imported:neon',
      );
    }
    for (const clip of skinClipsOf(state.timeline).filter((c) => c.kind === 'element')) {
      expect(clipSkinOf(clip)?.skinId).toBe('builtin:clean');
    }
  });
});
