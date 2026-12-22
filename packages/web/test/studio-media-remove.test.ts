/**
 * Taking a file out of the project from the Media tab: the project without the file, and the
 * step with its toast that offers to undo it, and what the confirmation says of a clip that
 * shows the file as a picture. (The dialog itself is the end-to-end test's.)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateStylePack, CLASSIC_THEME } from '@ord/core';
import type { AssetRef, StylePackManifest } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK, withElement } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const SPARE = 'd'.repeat(64);

const shown: { message: string; kind: string; options: { action?: { run(): void } } }[] = [];

vi.mock('../src/ui/toast.ts', () => ({
  UNDO_OFFER_MS: 6000,
  showToast: (message: string, kind: string, options: { action?: { run(): void } } = {}) => {
    shown.push({ message, kind, options });
    return { dismiss: () => {} };
  },
}));

const { commitRemoval, pictureUseText, projectWithout, projectWithoutAll, removeFromProject } =
  await import('../src/studio/media/media-remove.ts');

const ref = (sha256: string, name: string): AssetRef => ({ sha256, type: 'png', name });

function project(media: AssetRef[]): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: withElement(newTimeline(), 'image', PICTURE).timeline,
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media,
    youtube: {} as StudioProject['youtube'],
  };
}

describe('commitRemoval', () => {
  it('gives the reason of a project that refuses the change', () => {
    const state = newState(project([ref(PICTURE, 'logo.png')]));
    vi.spyOn(state, 'commit').mockReturnValue({ ok: false, reason: 'No room' });
    expect(commitRemoval(state, [ref(PICTURE, 'logo.png')])).toBe('No room');
  });
});

describe('projectWithout', () => {
  it('takes the clips that use the file and its place in the media list', () => {
    const base = project([ref(SPARE, 'spare.png'), ref(PICTURE, 'logo.png')]);
    const result = projectWithout(base, PICTURE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses.clips).toHaveLength(1);
    expect(result.change.media).toEqual([ref(SPARE, 'spare.png')]);
    expect(
      elementClipsOf(result.change.timeline).some((clip) => clip.options.file === PICTURE),
    ).toBe(false);
  });

  it('only drops a listed file that nothing uses, leaving the time line as it is', () => {
    const base = project([ref(SPARE, 'spare.png')]);
    const result = projectWithout(base, SPARE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.change.timeline).toBe(base.timeline);
    expect(result.change.media).toEqual([]);
  });

  it('is refused when a clip to delete is on a locked track', () => {
    const base = project([ref(PICTURE, 'logo.png')]);
    for (const track of base.timeline.video) {
      if (track.clips.some((clip) => clip.kind === 'element')) track.locked = true;
    }
    const result = projectWithout(base, PICTURE);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/^V\d+ is locked$/);
  });
});

describe('projectWithout with a card that shows the file', () => {
  const CARD_PICTURE = 'e'.repeat(64);

  function withCard(): StudioProject {
    const manifest = scenePackManifest('playerCard', {
      picture: true,
    }) as unknown as StylePackManifest;
    const checked = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json']);
    if (!checked.ok) throw new Error('the pack is not sound');
    setInstalledPacks([{ sha256: 'c'.repeat(64), manifest, needs: checked.pack.needs }]);
    const choice = {
      styleId: 'example:playerCard.plain',
      options: { bar: true, colour: '#ff5050', size: 96, picture: CARD_PICTURE },
      theme: CLASSIC_THEME,
    };
    const base = {
      ...project([ref(CARD_PICTURE, 'card.png')]),
      scenes: {
        playerCard: [choice],
        beatmapCard: [{ styleId: 'builtin:beatmapCard.arc', options: {}, theme: CLASSIC_THEME }],
        results: [{ styleId: 'builtin:results.arc', options: {}, theme: CLASSIC_THEME }],
      },
    };
    // The card clip is in the style too (the look new cards take is a copy of it).
    const [card] = cardClipsOf(base.timeline).filter((clip) => clip.scene === 'playerCard');
    card!.styleId = choice.styleId;
    card!.options = structuredClone(choice.options);
    return base;
  }

  afterEach(() => setInstalledPacks([]));

  it('keeps the card with the option emptied, and says so among the uses', () => {
    const base = withCard();
    const result = projectWithout(base, CARD_PICTURE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses.cards.map((use) => use.kind)).toEqual(['playerCard']);
    const emptied = { bar: true, colour: '#ff5050', size: 96, picture: '' };
    // The card clip stays, with the option emptied; so does the look new cards take.
    const cards = cardClipsOf(result.change.timeline).filter((c) => c.scene === 'playerCard');
    expect(cards.map((card) => card.options)).toEqual([emptied]);
    expect(result.change.scenes.playerCard[0]!.options).toEqual(emptied);
    // The other scenes are the ones given, and no clip went.
    expect(result.change.scenes.results).toBe(base.scenes.results);
    expect(cardClipsOf(result.change.timeline)).toHaveLength(cardClipsOf(base.timeline).length);
    expect(result.change.media).toEqual([]);
  });

  it('leaves the scenes as they are when no card names the file', () => {
    const base = withCard();
    const result = projectWithout(base, SPARE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.change.scenes).toBe(base.scenes);
  });

  it('counts a card among the uses of several files', () => {
    const base = withCard();
    // The card's picture is the only use: no clip goes, but the card is edited.
    const result = projectWithoutAll(base, [CARD_PICTURE, SPARE]);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses).toEqual({ clips: 0, cards: 1, pictures: 0 });
    expect(cardClipsOf(result.change.timeline)).toHaveLength(cardClipsOf(base.timeline).length);
    const untouched = projectWithoutAll(base, [SPARE]);
    expect(untouched.ok && untouched.change.scenes).toBe(base.scenes);
    expect(untouched.ok && untouched.change.timeline).toBe(base.timeline);
  });
});

describe('commitRemoval', () => {
  it('makes no step for an empty list', () => {
    const state = newState(project([ref(SPARE, 'spare.png')]), FACTS);
    expect(commitRemoval(state, [])).toBeNull();
    expect(state.undoLabel).toBeNull();
    expect(state.project.media).toEqual([ref(SPARE, 'spare.png')]);
  });
});

describe('removeFromProject', () => {
  it('removes a file nothing uses as one step, and offers to undo it', async () => {
    shown.length = 0;
    const state = newState(project([ref(SPARE, 'spare.png')]), FACTS);
    expect(await removeFromProject(state, ref(SPARE, 'spare.png'))).toBe(true);
    expect(state.project.media).toEqual([]);
    expect(state.undoLabel).toBe('Remove ‘spare.png’ from the project');
    expect(shown.at(-1)).toMatchObject({ message: 'Removed “spare.png” from the project' });
    shown.at(-1)!.options.action!.run();
    expect(state.project.media).toEqual([ref(SPARE, 'spare.png')]);
    expect(state.undoLabel).toBeNull();
  });

  it('does not undo what is not its own step', async () => {
    shown.length = 0;
    const state = newState(project([ref(SPARE, 'spare.png')]), FACTS);
    await removeFromProject(state, ref(SPARE, 'spare.png'));
    const undo = shown.at(-1)!.options.action!.run;
    state.commit({ inOut: { in: 1, out: null } }, 'Another edit');
    undo();
    expect(state.undoLabel).toBe('Another edit');
    expect(state.project.media).toEqual([]);
  });

  it('does not undo a later step that has the same label', async () => {
    shown.length = 0;
    const state = newState(project([ref(SPARE, 'spare.png')]), FACTS);
    await removeFromProject(state, ref(SPARE, 'spare.png'));
    const first = shown.at(-1)!.options.action!.run;
    state.undo();
    await removeFromProject(state, ref(SPARE, 'spare.png'));
    first();
    expect(state.project.media).toEqual([]);
    expect(state.undoLabel).toBe('Remove ‘spare.png’ from the project');
    expect(shown.at(-1)!.message).toMatch(/not the last one/);
  });

  it('tells a locked track and changes nothing', async () => {
    shown.length = 0;
    const base = project([ref(PICTURE, 'logo.png')]);
    for (const track of base.timeline.video) {
      if (track.clips.some((clip) => clip.kind === 'element')) track.locked = true;
    }
    const state = newState(base, FACTS);
    expect(await removeFromProject(state, ref(PICTURE, 'logo.png'))).toBe(false);
    expect(shown.at(-1)).toMatchObject({ kind: 'error' });
    expect(shown.at(-1)!.message).toMatch(/is locked: unlock it to remove “logo.png”/);
    expect(state.undoLabel).toBeNull();
    expect(state.project.media).toEqual([ref(PICTURE, 'logo.png')]);
  });
});

describe('pictureUseText', () => {
  const use = { id: 'c1', type: null, scene: null, fields: [], rows: 0, badges: 0 } as const;

  it('counts the pictures of a leaderboard as rows', () => {
    expect(pictureUseText({ ...use, type: 'leaderboard', rows: 1 })).toBe(
      '1 row · the picture is taken off',
    );
    expect(pictureUseText({ ...use, type: 'leaderboard', rows: 3 })).toBe(
      '3 rows · the picture is taken off',
    );
  });

  it('counts the covers of a results card as best scores, not rows', () => {
    expect(pictureUseText({ ...use, scene: 'results', rows: 1 })).toBe(
      '1 best score · the picture is taken off',
    );
    expect(
      pictureUseText({ ...use, scene: 'results', fields: ['cover'], rows: 2, badges: 1 }),
    ).toBe('cover of the player and 2 best scores and 1 badge · the picture is taken off');
  });
});
