/**
 * What the `Skin` rows of the Inspector show and write for a selection of clips of several kinds:
 * the clips that have a skin among them, `Mixed` when their skins differ, the switch for the ones
 * that have it, and the mod icons never.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '@ord/core';
import { applyEdit, clipSkinOf, linkOf, skinClipsOf } from '@ord/core/edit';
import type { AudioClip, EditTimeline, VideoClip } from '@ord/core/edit';
import { acrossSkinOf, panelSkinOf, selectionSkinOf } from '../src/project/skin-selection.ts';
import { FAILED, wholeProject } from './skin-project.ts';
import { editContext, newState } from './project-fixtures.ts';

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
    const skins = acrossSkinOf(selection, 'horizontal', BUILTIN_STYLES, false);
    expect(skins).not.toBeNull();
    // Only the clips that have a skin are written; the plain element is not.
    expect(skins!.clips.map((clip) => clip.kind).sort()).toEqual(
      ['fail', 'gameplayAudio', 'gameplayAudio', 'playfield'].sort(),
    );
    expect(skins!.clips.map((clip) => clip.id)).not.toContain(plain.id);
  });

  it('shows the shared skin, and Mixed (no value) when the clips differ', () => {
    const selection = [...pick('playfield'), ...pick('gameplayAudio')];
    expect(acrossSkinOf(selection, 'horizontal', BUILTIN_STYLES, false)!.skinId).toBe(
      'builtin:clean',
    );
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
      'horizontal',
      BUILTIN_STYLES,
      false,
    );
    expect(mixed!.skinId).toBeNull();
  });

  it('has the switch only for the clips that have one', () => {
    const sounds = acrossSkinOf(pick('gameplayAudio'), 'horizontal', BUILTIN_STYLES, false);
    // A selection of game sound clips only has its own section's row.
    expect(sounds).toBeNull();
    const withSound = acrossSkinOf(
      [...pick('gameplayAudio'), ...pick('playfield')],
      'horizontal',
      BUILTIN_STYLES,
      false,
    )!;
    expect(withSound.ignoreBeatmapSkin!.clips).toEqual(pick('playfield').map((clip) => clip.id));
    expect(withSound.ignoreBeatmapSkin!.value).toBe(true);
  });

  it('is not there for a selection a single section of the Inspector covers', () => {
    expect(
      acrossSkinOf([...pick('playfield'), ...pick('fail')], 'horizontal', BUILTIN_STYLES, false),
    ).toBeNull();
    expect(acrossSkinOf(pick('gameplayAudio'), 'horizontal', BUILTIN_STYLES, false)).toBeNull();
    const elements = skinClipsOf(project.timeline).filter((clip) => clip.kind === 'element');
    expect(acrossSkinOf(elements, 'horizontal', BUILTIN_STYLES, true)).toBeNull();
    // Elements that are not in one style section get the row.
    expect(acrossSkinOf(elements, 'horizontal', BUILTIN_STYLES, false)).not.toBeNull();
    // Nothing with a skin: no row.
    expect(
      acrossSkinOf([plain, ...pick('background')], 'horizontal', BUILTIN_STYLES, false),
    ).toBeNull();
    expect(selectionSkinOf([plain], 'horizontal', BUILTIN_STYLES)).toBeNull();
  });

  it('writes the skin to the clips that have one, never the mod icons, and is one step', () => {
    const state = newState(project, FAILED);
    const selection = [...pick('playfield'), ...pick('gameplayAudio'), plain, ...pick('fail')];
    const skins = acrossSkinOf(selection, 'horizontal', BUILTIN_STYLES, false)!;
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
        expect(clipSkinOf(clip, 'horizontal')?.skinId, `${clip.kind}`).toBe('imported:neon');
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

/** `timeline` with the clips of `ids` set to the skin `skinId` (and the switch, when given). */
function withSkin(
  timeline: EditTimeline,
  ids: readonly string[],
  skinId: string,
  ignoreBeatmapSkin?: boolean,
): EditTimeline {
  const made = applyEdit(
    timeline,
    {
      op: 'setClipSkin',
      clips: [...ids],
      skinId,
      ...(ignoreBeatmapSkin === undefined ? {} : { ignoreBeatmapSkin }),
    },
    editContext(FAILED),
  );
  if (!made.ok) throw new Error(made.reason);
  return made.timeline;
}

describe('the clips a Skin edit in the panel of a clicked clip writes', () => {
  const project = wholeProject();
  const all = clipsOf(project.timeline);
  const playfield = all.find((clip) => clip.kind === 'playfield')!;
  const fail = all.find((clip) => clip.kind === 'fail')!;
  const link = linkOf(project.timeline, playfield.id);
  const failLink = linkOf(project.timeline, fail.id);

  it('are the clips of its link that have a skin when the link is selected whole', () => {
    expect(link).toBeDefined();
    const panel = panelSkinOf(project.timeline, link!.clips, [playfield.id], BUILTIN_STYLES);
    expect([...panel.targets].sort()).toEqual([...link!.clips].sort());
    // The game sound clip comes with the gameplay clip; the failure effect is a link of its own.
    expect(panel.targets.length).toBeGreaterThan(1);
    expect(panel.targets).not.toContain(fail.id);
  });

  it('are the failure effect and its sound for the failure effect', () => {
    expect(failLink).toBeDefined();
    const panel = panelSkinOf(project.timeline, failLink!.clips, [fail.id], BUILTIN_STYLES);
    expect([...panel.targets].sort()).toEqual([...failLink!.clips].sort());
    expect(panel.targets).not.toContain(playfield.id);
    // A Skin edit there changes the failure sound with it, and leaves the gameplay clip's link alone.
    const state = newState(project, FAILED);
    expect(
      state.edit({ op: 'setClipSkin', clips: [...panel.targets], skinId: 'imported:neon' }).ok,
    ).toBe(true);
    const now = clipsOf(state.timeline);
    for (const id of failLink!.clips) {
      expect(
        clipSkinOf(
          now.find((clip) => clip.id === id)!,
          'horizontal',
        )?.skinId,
      ).toBe('imported:neon');
    }
    for (const id of link!.clips) {
      expect(
        clipSkinOf(
          now.find((clip) => clip.id === id)!,
          'horizontal',
        )?.skinId,
      ).toBe('builtin:clean');
    }
  });

  it('are the clip alone when it is selected alone (Alt-click), or with clips that are no link', () => {
    expect(
      panelSkinOf(project.timeline, [playfield.id], [playfield.id], BUILTIN_STYLES).targets,
    ).toEqual([playfield.id]);
    const other = all.find((clip) => clip.kind === 'element')!;
    expect(
      panelSkinOf(project.timeline, [playfield.id, other.id], [playfield.id], BUILTIN_STYLES)
        .targets,
    ).toEqual([playfield.id]);
  });

  it('write the skin to the whole link as one step and leave the elements as they are', () => {
    const state = newState(project, FAILED);
    const { targets } = panelSkinOf(state.timeline, link!.clips, [playfield.id], BUILTIN_STYLES);
    expect(state.edit({ op: 'setClipSkin', clips: [...targets], skinId: 'imported:neon' }).ok).toBe(
      true,
    );
    for (const id of link!.clips) {
      expect(
        clipSkinOf(
          clipsOf(state.timeline).find((clip) => clip.id === id)!,
          'horizontal',
        )?.skinId,
      ).toBe('imported:neon');
    }
    for (const clip of skinClipsOf(state.timeline).filter((c) => c.kind === 'element')) {
      expect(clipSkinOf(clip, 'horizontal')?.skinId).toBe('builtin:clean');
    }
    // The failure effect and its sound are not in that link.
    for (const id of failLink!.clips) {
      expect(
        clipSkinOf(
          clipsOf(state.timeline).find((clip) => clip.id === id)!,
          'horizontal',
        )?.skinId,
      ).toBe('builtin:clean');
    }
  });

  it('leave out a member of the link on a locked track, as the menu does', () => {
    const sound = all.find((clip) => clip.kind === 'gameplayAudio')!;
    const timeline: EditTimeline = {
      ...project.timeline,
      audio: project.timeline.audio.map((track) =>
        track.clips.some((clip) => clip.id === sound.id) ? { ...track, locked: true } : track,
      ),
    };
    const panel = panelSkinOf(timeline, link!.clips, [playfield.id], BUILTIN_STYLES);
    expect(panel.targets).not.toContain(sound.id);
    expect(panel.targets).toContain(playfield.id);
    // What it shows is over the targets only: the locked clip's own skin does not make it Mixed.
    const odd = withSkin(project.timeline, [sound.id], 'imported:neon');
    const oddLocked: EditTimeline = {
      ...odd,
      audio: odd.audio.map((track) =>
        track.clips.some((clip) => clip.id === sound.id) ? { ...track, locked: true } : track,
      ),
    };
    expect(panelSkinOf(oddLocked, link!.clips, [playfield.id], BUILTIN_STYLES).skinId).toBe(
      'builtin:clean',
    );
  });

  it('show Mixed when the clips of the link differ, and the shared skin when they do not', () => {
    const sound = all.find((clip) => clip.kind === 'gameplayAudio')!;
    expect(panelSkinOf(project.timeline, link!.clips, [playfield.id], BUILTIN_STYLES).skinId).toBe(
      'builtin:clean',
    );
    const odd = withSkin(project.timeline, [sound.id], 'imported:neon');
    const whole = panelSkinOf(odd, link!.clips, [playfield.id], BUILTIN_STYLES);
    expect(whole.skinId).toBeNull();
    // The gameplay clip alone still shows its own skin.
    expect(panelSkinOf(odd, [playfield.id], [playfield.id], BUILTIN_STYLES).skinId).toBe(
      'builtin:clean',
    );
  });

  it('follow Ignore beatmap skin along the link, and write nothing but that switch', () => {
    const state = newState(project, FAILED);
    const panel = panelSkinOf(state.timeline, link!.clips, [playfield.id], BUILTIN_STYLES);
    // The gameplay clip has the switch; the game sound clip does not.
    expect(panel.ignoreBeatmapSkin!.clips).toEqual([playfield.id]);
    const before = clipsOf(state.timeline);
    const outcome = state.edit({
      op: 'setClipSkin',
      clips: [...panel.ignoreBeatmapSkin!.clips],
      ignoreBeatmapSkin: true,
    });
    expect(outcome.ok).toBe(true);
    for (const clip of clipsOf(state.timeline)) {
      const was = before.find((entry) => entry.id === clip.id)!;
      if (clip.id === playfield.id) {
        expect(clipSkinOf(clip, 'horizontal')?.ignoreBeatmapSkin).toBe(true);
        expect(clipSkinOf(clip, 'horizontal')?.skinId).toBe(clipSkinOf(was, 'horizontal')?.skinId);
      } else {
        expect(clip, `${clip.kind} ${clip.id}`).toEqual(was);
      }
    }
  });

  it('follow a link the user made of a gameplay clip, a failure effect and an element', () => {
    const element = skinClipsOf(project.timeline).find((clip) => clip.kind === 'element')!;
    const made = applyEdit(
      project.timeline,
      { op: 'link', clips: [playfield.id, fail.id, element.id] },
      editContext(FAILED),
    );
    expect(made.ok, JSON.stringify(made)).toBe(true);
    if (!made.ok) return;
    const joined = linkOf(made.timeline, playfield.id)!;
    expect(joined.clips).toEqual(expect.arrayContaining([playfield.id, fail.id, element.id]));
    const panel = panelSkinOf(made.timeline, joined.clips, [element.id], BUILTIN_STYLES);
    expect([...panel.targets].sort()).toEqual(
      joined.clips.filter((id) => clipsOf(made.timeline).some((c) => c.id === id)).sort(),
    );
    expect(panel.targets).toEqual(expect.arrayContaining([playfield.id, fail.id, element.id]));
    // The switch goes to the clips among them that have one, and only those.
    for (const id of panel.ignoreBeatmapSkin!.clips) {
      expect(panel.targets).toContain(id);
    }
    expect(panel.ignoreBeatmapSkin!.clips).toContain(playfield.id);
  });
});

describe("a selection with a skin element and a leaderboard on a skin's mod icons", () => {
  const project = wholeProject();
  const all = clipsOf(project.timeline);
  const element = skinClipsOf(project.timeline).find((clip) => clip.kind === 'element')!;
  const board = all.find(
    (clip) =>
      clip.kind === 'element' &&
      clip.styleId === 'builtin:leaderboard.arc' &&
      clip.skinId !== undefined,
  )!;

  it('writes the element and leaves the leaderboard as it is, with one step', () => {
    const state = newState(project, FAILED);
    const skins = selectionSkinOf([element, board], 'horizontal', BUILTIN_STYLES)!;
    expect(skins.clips.map((clip) => clip.id)).toEqual([element.id]);
    const was = clipsOf(state.timeline).find((clip) => clip.id === board.id);
    expect(
      state.edit({
        op: 'setClipSkin',
        clips: skins.clips.map((clip) => clip.id),
        skinId: 'imported:neon',
      }).ok,
    ).toBe(true);
    expect(
      clipSkinOf(
        clipsOf(state.timeline).find((clip) => clip.id === element.id)!,
        'horizontal',
      )?.skinId,
    ).toBe('imported:neon');
    expect(clipsOf(state.timeline).find((clip) => clip.id === board.id)).toEqual(was);
    const rows = state.edit({
      op: 'setClipSkin',
      clips: [...(skins.ignoreBeatmapSkin?.clips ?? [])],
      ignoreBeatmapSkin: true,
    });
    expect(rows.ok).toBe(true);
    expect(clipsOf(state.timeline).find((clip) => clip.id === board.id)).toEqual(was);
  });

  it('has no common value for the switch when the clips that have it differ', () => {
    const playfield = all.find((clip) => clip.kind === 'playfield')!;
    const fail = all.find((clip) => clip.kind === 'fail')!;
    const timeline = withSkin(project.timeline, [fail.id], 'builtin:clean', false);
    const now = clipsOf(timeline);
    const skins = selectionSkinOf(
      [playfield, fail, board].map((clip) => now.find((c) => c.id === clip.id)!),
      'horizontal',
      BUILTIN_STYLES,
    )!;
    expect([...skins.ignoreBeatmapSkin!.clips].sort()).toEqual([fail.id, playfield.id].sort());
    expect(skins.ignoreBeatmapSkin!.value).toBeNull();
  });
});
