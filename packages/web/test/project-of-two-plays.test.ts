/** A new project of two plays laid out by the user's layout preset of two plays, as `projectOf` makes it. */
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, builtinSceneLooks } from '@ord/core';
import type { LookId } from '@ord/core';
import type { LayoutPresetTracks, PlayFacts } from '@ord/core/edit';
import { DEFAULT_PLAYFIELD_SEED, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { layoutPresetLook, openProject } from '../src/project/project.ts';
import type { Beside, OpenedProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import { FACTS, PLAYER_DIM } from './project-fixtures.ts';

const SECOND: PlayFacts = { ...FACTS, play: { ...FACTS.play, start: -500, end: 8000 } };

/** A new project of the plays of `FACTS` and `SECOND` in `look`, from `tracks` when given. */
function comparison(look: LookId, tracks?: LayoutPresetTracks): OpenedProject {
  const opened = openProject(builtinSceneLooks());
  const scenes = layoutPresetLook(`builtin:${look}-of-two`)!.scenes;
  const beside: Beside = {
    replay: { kind: 'replay', hash: 'b'.repeat(32) },
    players: ['Ostrelle', 'Marlowick'],
    // A saved layout preset names no look (`comparisonStart`).
    look: tracks === undefined ? look : 'arc',
    left: 1,
    ...(tracks === undefined ? {} : { tracks }),
  };
  return { ...opened, look: { ...opened.look, scenes }, tracks: tracks ?? null, beside };
}

const made = (opened: OpenedProject) =>
  projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM, [{ play: 2, facts: SECOND }]);

/** The saved tracks of the built-in layout preset of two plays in `look`, as a user's copy of it. */
const savedTracks = (look: LookId): LayoutPresetTracks =>
  structuredClone(layoutPresetLook(`builtin:${look}-of-two`)!.tracks);

const elementClips = (tracks: LayoutPresetTracks) =>
  tracks.video.flatMap((entry) => ('clips' in entry ? entry.clips : []));

describe('a new project of two plays from a layout preset of two plays', () => {
  afterEach(() => setInstalledPacks([]));

  it('says how many of its clips could not be placed', () => {
    const tracks = savedTracks('riso');
    elementClips(tracks)[0]!.timing = {
      // It ends before it starts: there is no place for it.
      start: { to: 'sceneStart', scene: 'results', offset: 100 },
      end: { to: 'sceneStart', scene: 'beatmapCard', offset: 0 },
    };
    const { notes, project } = made(comparison('riso', tracks));
    expect(notes).toEqual(['1 clip could not be placed and is disabled']);
    const disabled = project.timeline.video.flatMap(({ clips }) =>
      clips.filter((clip) => clip.kind === 'element' && clip.disabled),
    );
    expect(disabled).toHaveLength(1);
  });

  it('is laid out as the built-in one of the same look, and says so, when its tracks do not fit', () => {
    const tracks = savedTracks('riso');
    for (const clip of elementClips(tracks)) Object.assign(clip, { opacity: 99 });
    const { notes, project } = made(comparison('riso', tracks));
    expect(notes).toEqual([
      'The layout preset’s tracks do not fit these plays, so the tracks of Riso are used',
    ]);
    expect(project.timeline).toEqual(made(comparison('riso')).project.timeline);
    expect(project.layoutPresetId).toBeNull();
  });

  it('says nothing of a layout preset whose tracks fit', () => {
    const { notes, project } = made(comparison('riso', savedTracks('riso')));
    expect(notes).toEqual([]);
    expect(project.timeline.others).toHaveLength(1);
  });

  it('gives the clips drawn in an installed style of a skin the skin of their own play', () => {
    const builtin = BUILTIN_PACKS.find(({ manifest }) => manifest.type === 'accuracy')!;
    const id = 'mine:accuracy.skinned';
    setInstalledPacks([
      { sha256: 'a'.repeat(64), manifest: { ...builtin.manifest, id }, needs: ['skin'] },
    ]);
    const tracks = savedTracks('riso');
    const accuracies = elementClips(tracks).filter(({ type }) => type === 'accuracy');
    expect(accuracies.map((clip) => clip.play ?? 1).sort()).toEqual([1, 2]);
    for (const clip of accuracies) {
      Object.assign(clip, { styleId: id, ignoreBeatmapSkin: false });
      delete clip.skinId;
    }
    const seedOf = (skinId: string) => ({
      ...DEFAULT_PLAYFIELD_SEED,
      look: { ...DEFAULT_PLAYFIELD_SEED.look, skinId },
    });
    const opened = {
      ...comparison('riso', tracks),
      seed: seedOf('builtin:classic'),
      secondSeed: seedOf('builtin:flat'),
    };
    const clips = made(opened).project.timeline.video.flatMap(({ clips }) => clips);
    const skins = clips.flatMap((clip) =>
      clip.kind === 'element' && clip.styleId === id ? [[clip.play ?? 1, clip.skinId]] : [],
    );
    expect(skins.sort()).toEqual([
      [1, 'builtin:classic'],
      [2, 'builtin:flat'],
    ]);
  });
});
