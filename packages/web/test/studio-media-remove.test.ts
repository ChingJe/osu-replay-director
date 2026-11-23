/**
 * Taking a file out of the project from the Media tab: the project without the file, and the
 * step with its toast that offers to undo it. (What the confirmation dialog shows is the
 * end-to-end test's.)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultLayout, validateStylePack } from '@ord/core';
import type { AssetRef, PlacedElement, StylePackManifest } from '@ord/core';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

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

const { commitRemoval, projectWithout, projectWithoutAll, removeFromProject } =
  await import('../src/studio/media/media-remove.ts');

const ref = (sha256: string, name: string): AssetRef => ({ sha256, type: 'png', name });

const picture: PlacedElement = {
  id: 'custom-1',
  type: 'image',
  styleId: 'builtin:image.plain',
  options: { file: PICTURE },
  rect: { x: 0, y: 0, width: 100, height: 100 },
  anchor: 'auto',
  rotation: 0,
  opacity: 1,
  locked: false,
  name: 'Logo',
  visible: true,
  scenes: ['gameplay'],
};

function project(media: AssetRef[]): StudioProject {
  const layout = defaultLayout();
  layout.elements.push(picture);
  return {
    layout,
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(layout),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media,
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

describe('projectWithout', () => {
  it('takes the element, its clips and the file’s place in the media list', () => {
    const base = project([ref(SPARE, 'spare.png'), ref(PICTURE, 'logo.png')]);
    const result = projectWithout(base, PICTURE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.layoutChanged).toBe(true);
    expect(result.uses.elements.map((element) => element.name)).toEqual(['Logo']);
    expect(result.change.layout.elements.some((element) => element.id === 'custom-1')).toBe(false);
    expect(result.change.media).toEqual([ref(SPARE, 'spare.png')]);
    const clips = result.change.timeline.video.flatMap((track) => track.clips);
    expect(clips.some((clip) => clip.kind === 'element' && clip.elementId === 'custom-1')).toBe(
      false,
    );
  });

  it('only drops a listed file that nothing uses, leaving the layout and time line as they are', () => {
    const base = project([ref(SPARE, 'spare.png')]);
    const result = projectWithout(base, SPARE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.layoutChanged).toBe(false);
    expect(result.change.layout).toBe(base.layout);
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
    return {
      ...project([ref(CARD_PICTURE, 'card.png')]),
      scenes: {
        playerCard: {
          styleId: 'example:playerCard.plain',
          options: { bar: true, colour: '#ff5050', size: 96, picture: CARD_PICTURE },
        },
        beatmapCard: { styleId: 'builtin:beatmapCard.arc', options: {} },
        results: { styleId: 'builtin:results.arc', options: {} },
      },
    };
  }

  afterEach(() => setInstalledPacks([]));

  it('keeps the card with the option emptied, and says so among the uses', () => {
    const base = withCard();
    const result = projectWithout(base, CARD_PICTURE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses.scenes).toEqual([{ kind: 'playerCard' }]);
    expect(result.layoutChanged).toBe(true);
    expect(result.change.scenes.playerCard.options).toEqual({
      bar: true,
      colour: '#ff5050',
      size: 96,
      picture: '',
    });
    // The other scenes are the ones given, and the layout and time line are untouched.
    expect(result.change.scenes.results).toBe(base.scenes.results);
    expect(result.change.layout).toBe(base.layout);
    expect(result.change.timeline).toBe(base.timeline);
    expect(result.change.media).toEqual([]);
  });

  it('leaves the scenes as they are when no card names the file', () => {
    const base = withCard();
    const result = projectWithout(base, SPARE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.change.scenes).toBe(base.scenes);
    expect(result.layoutChanged).toBe(false);
  });

  it('counts a card among the uses of several files, and says the look changed for it alone', () => {
    const base = withCard();
    // The card's picture is the only use: no element or clip goes, but the card is edited.
    const result = projectWithoutAll(base, [CARD_PICTURE, SPARE]);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses).toEqual({ clips: 0, elements: 0, cards: 1 });
    expect(result.layoutChanged).toBe(true);
    expect(result.change.layout).toBe(base.layout);
    const untouched = projectWithoutAll(base, [SPARE]);
    expect(untouched.ok && untouched.layoutChanged).toBe(false);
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

  it('marks the look edited only when an element went with the file', async () => {
    const state = newState(project([ref(SPARE, 'spare.png')]), FACTS);
    await removeFromProject(state, ref(SPARE, 'spare.png'));
    expect(state.project.edited).toBe(false);
  });

  it('does not undo what is not its own step', async () => {
    shown.length = 0;
    const state = newState(project([ref(SPARE, 'spare.png')]), FACTS);
    await removeFromProject(state, ref(SPARE, 'spare.png'));
    const undo = shown.at(-1)!.options.action!.run;
    state.commit({ edited: true }, 'Another edit');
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
