/**
 * The skin of a clip's mod icons (`setModIcons`, `skinId`): each clip's own, offered by a style
 * that draws mod icons, kept through a split and through a change of style, stored in a shape the
 * check accepts, and absent from every clip that never chose one.
 */
import { describe, expect, it } from 'vitest';
import { lookKey } from '../src/edit/clip-look.ts';
import { skinEnvironmentsOf } from '../src/edit/clip-skins.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { withSkinIds } from '../src/edit/preset-tracks-skins.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';

const SKIN = 'imported:Some skin';
const OTHER = 'builtin:flat';

/** Two leaderboards in the Arc look, a player box in it (it draws no icons), a pp counter and a results card. */
function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('boards', [
        element('a', 'leaderboard', 0, 4000, { styleId: 'builtin:leaderboard.arc' }),
        element('b', 'leaderboard', 4000, 4000, { styleId: 'builtin:leaderboard.arc' }),
      ]),
      videoTrack('plain', [
        element('c', 'playerInfo', 0, 8000, { styleId: 'builtin:playerInfo.arc' }),
      ]),
      videoTrack('counter', [element('pp', 'pp', 0, 8000)]),
      videoTrack('cards', [scene('card', 9000, 3000, { scene: 'results' })]),
    ],
  });
}

/** The clip `id` of `tl`, which the test knows is there. */
const clipIn = (tl: EditTimeline, id: string): ElementClip | SceneClip =>
  clipOf(tl, id) as ElementClip | SceneClip;

const skinOf = (tl: EditTimeline, id: string): string | undefined => clipIn(tl, id).skinId;

describe('setModIcons', () => {
  it('sets the skin on the clips named and on no other', () => {
    const result = ok(scenario(), { op: 'setModIcons', clips: ['a'], skinId: SKIN });
    expect(skinOf(result.timeline, 'a')).toBe(SKIN);
    expect(skinOf(result.timeline, 'b')).toBeUndefined();
    expect(Object.hasOwn(clipIn(result.timeline, 'b'), 'skinId')).toBe(false);
    expect(result.label).toBe('Mod icons of Leaderboard');
  });

  it('adds no skin environment to the time line: the icons are not the playfield’s skin', () => {
    const before = skinEnvironmentsOf(scenario(), 'horizontal').all.length;
    const after = ok(scenario(), { op: 'setModIcons', clips: ['a', 'b', 'card'], skinId: SKIN });
    expect(skinEnvironmentsOf(after.timeline, 'horizontal').all).toHaveLength(before);
  });

  it('keeps the other half of a split clip as it was, and the two halves apart afterwards', () => {
    const split = ok(ok(scenario(), { op: 'setModIcons', clips: ['a'], skinId: SKIN }).timeline, {
      op: 'split',
      clips: ['a'],
      at: 2000,
      alone: false,
    });
    const halves = split.timeline.video[0]!.clips.filter(
      (clip) => clip.kind === 'element' && clip.type === 'leaderboard' && clip.start < 4000,
    ) as ElementClip[];
    expect(halves).toHaveLength(2);
    expect(halves.map((half) => half.skinId)).toEqual([SKIN, SKIN]);
    // Changing one half changes no other clip, the other half included.
    const [first, second] = halves;
    const changed = ok(split.timeline, { op: 'setModIcons', clips: [first!.id], skinId: OTHER });
    expect(skinOf(changed.timeline, first!.id)).toBe(OTHER);
    expect(skinOf(changed.timeline, second!.id)).toBe(SKIN);
    expect(skinOf(changed.timeline, 'b')).toBeUndefined();
  });

  it('is part of the look a part is shared by: another skin is another look', () => {
    const tl = ok(scenario(), { op: 'setModIcons', clips: ['a'], skinId: SKIN }).timeline;
    expect(lookKey(clipOf(tl, 'a') as ElementClip)).not.toBe(
      lookKey(clipOf(tl, 'b') as ElementClip),
    );
    const same = ok(tl, { op: 'setModIcons', clips: ['b'], skinId: SKIN }).timeline;
    expect(lookKey(clipOf(same, 'a') as ElementClip)).toBe(
      lookKey(clipOf(same, 'b') as ElementClip),
    );
  });

  it('takes the skin off with null, leaving no `skinId` at all', () => {
    const set = ok(scenario(), { op: 'setModIcons', clips: ['a'], skinId: SKIN }).timeline;
    const off = ok(set, { op: 'setModIcons', clips: ['a'], skinId: null }).timeline;
    expect(Object.hasOwn(clipIn(off, 'a'), 'skinId')).toBe(false);
    expect(JSON.stringify(off)).toBe(JSON.stringify(scenario()));
  });

  it('leaves a clip whose style draws no mod icons as it is, and refuses when none does', () => {
    const result = ok(scenario(), {
      op: 'setModIcons',
      clips: ['a', 'c', 'pp', 'card'],
      skinId: SKIN,
    });
    expect(skinOf(result.timeline, 'a')).toBe(SKIN);
    // The results card draws mod icons too (its chips and its best scores).
    expect(skinOf(result.timeline, 'card')).toBe(SKIN);
    for (const id of ['c', 'pp']) expect(skinOf(result.timeline, id), id).toBeUndefined();
    expect(refused(scenario(), { op: 'setModIcons', clips: ['c', 'pp'], skinId: SKIN })).toContain(
      'does not draw mod icons',
    );
  });

  it('refuses a clip that draws no mods, and a skin that is not a library id', () => {
    const tl = scenario();
    expect(refused(tl, { op: 'setModIcons', clips: ['a'], skinId: 'no such skin' })).toContain(
      'Not a skin of the library',
    );
    expect(refused(tl, { op: 'setModIcons', clips: ['a'], skinId: '' })).toContain('skin');
  });

  it('is kept when the style changes, and through a style that draws no icons and back', () => {
    const set = ok(scenario(), { op: 'setModIcons', clips: ['a'], skinId: SKIN }).timeline;
    const block = ok(set, { op: 'setLook', clips: ['a'], styleId: 'builtin:leaderboard.block' });
    expect(skinOf(block.timeline, 'a')).toBe(SKIN);
    // The classic player box draws the play's mods as icons; the Arc one does not.
    const classic = ok(block.timeline, {
      op: 'setLook',
      clips: ['c'],
      styleId: 'builtin:playerInfo.classic',
    }).timeline;
    const icons = ok(classic, { op: 'setModIcons', clips: ['c'], skinId: SKIN }).timeline;
    const arc = ok(icons, { op: 'setLook', clips: ['c'], styleId: 'builtin:playerInfo.arc' });
    expect(skinOf(arc.timeline, 'c')).toBe(SKIN);
    // A style that draws no mod icons has no row, and so no way to change it.
    expect(refused(arc.timeline, { op: 'setModIcons', clips: ['c'], skinId: OTHER })).toContain(
      'does not draw mod icons',
    );
    const back = ok(arc.timeline, {
      op: 'setLook',
      clips: ['c'],
      styleId: 'builtin:playerInfo.classic',
    });
    expect(skinOf(back.timeline, 'c')).toBe(SKIN);
    const reset = ok(back.timeline, { op: 'setLook', clips: ['a'], resetOptions: true });
    expect(skinOf(reset.timeline, 'a')).toBe(SKIN);
  });
});

describe('the skin of a clip in a stored time line', () => {
  it('passes the check as a library id and not as anything else', () => {
    const tl = scenario();
    (clipOf(tl, 'a') as ElementClip).skinId = SKIN;
    expect(problemOf(tl)).toBeNull();
    (clipOf(tl, 'a') as ElementClip).skinId = 'nonsense';
    expect(problemOf(tl)).toContain('skinId');
    (clipOf(tl, 'a') as unknown as { skinId: unknown }).skinId = 5;
    expect(problemOf(tl)).toContain('skinId');
  });

  it('is saved by the skin’s name in a layout preset’s tracks, never by its library id', () => {
    const tl = scenario();
    (clipOf(tl, 'a') as ElementClip).skinId = SKIN;
    const named = layoutPresetTracksOf(tl, 20, (id) => (id === SKIN ? 'Some skin' : null));
    const saved = savedElementClips(named);
    expect(saved.find((clip) => clip.id === 'a')!.skinName).toBe('Some skin');
    expect(
      Object.hasOwn(
        saved.find((clip) => clip.id === 'a')!,
        'skinId',
      ),
    ).toBe(false);
    expect(JSON.stringify(named)).not.toContain(SKIN);
    // Clips that chose no skin save no name at all.
    expect(
      Object.hasOwn(
        saved.find((clip) => clip.id === 'b')!,
        'skinName',
      ),
    ).toBe(false);
    // A skin the library cannot name is saved as text badges.
    const unknown = layoutPresetTracksOf(tl, 20, () => null);
    expect(JSON.stringify(unknown)).not.toContain('skinName');
    expect(JSON.stringify(layoutPresetTracksOf(tl, 20))).not.toContain(SKIN);
  });

  it('is turned from a name into this library’s id when the saved tracks are laid, each missing name told once', () => {
    const tl = scenario();
    (clipOf(tl, 'a') as ElementClip).skinId = SKIN;
    (clipOf(tl, 'b') as ElementClip).skinId = SKIN;
    const named = layoutPresetTracksOf(tl, 20, () => 'Some skin');
    const here = withSkinIds(
      named,
      (name) => (name === 'Some skin' ? 'imported:Mine' : null),
      'horizontal',
    );
    expect(savedElementClips(here.tracks).map((clip) => clip.skinId)).toEqual([
      'imported:Mine',
      'imported:Mine',
      undefined,
      undefined,
    ]);
    expect(here.missing).toEqual([]);
    expect(savedElementClips(here.tracks).some((clip) => 'skinName' in clip)).toBe(false);
    const gone = withSkinIds(named, () => null, 'horizontal');
    expect(savedElementClips(gone.tracks).every((clip) => clip.skinId === undefined)).toBe(true);
    expect(gone.missing).toEqual(['Some skin']);
  });
});

describe('the catalogue of what an inspector changes', () => {
  const property = clipProperties(BUILTIN_STYLES).find((entry) => entry.id === 'modIcons')!;

  it('lists the choice of mod icons for the clips whose style draws them', () => {
    expect(property).toBeDefined();
    expect(property.row).toBe('modIcons');
    const tl = scenario();
    const drawn = ['a', 'b', 'card'].map((id) =>
      property.applies(clipIn(tl, id), BUILTIN_STYLES, 'horizontal'),
    );
    expect(drawn).toEqual([true, true, true]);
    for (const id of ['c', 'pp']) {
      expect(property.applies(clipIn(tl, id), BUILTIN_STYLES, 'horizontal'), id).toBe(false);
    }
  });

  it('gives samples that differ from the clip’s own and an edit that applies', () => {
    const tl = scenario();
    const clip = clipIn(tl, 'a');
    for (const value of property.samples(clip, BUILTIN_STYLES)) {
      const edit = property.edit({ clip, track: tl.video[0]! }, value);
      const result = ok(tl, edit);
      expect(skinOf(result.timeline, 'a')).toBe(value);
    }
  });
});
