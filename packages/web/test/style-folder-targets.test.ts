// What drawing clips and the thumbnail in a folder's style does: one step of the history, the
// values the person set kept, clips in other styles put in the start first, and nothing changed
// on a locked track.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { elementClipsOf } from '@ord/core/edit';
import { newThumbnailDesign, thumbnailData } from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import type { StudioState } from '../src/project/studio-state.ts';
import { clipFolderTarget } from '../src/studio/style/clip-folder-target.ts';
import { addDraftPacks, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { thumbnailStyleInput } from '../src/thumbnail/style-input.ts';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';
import { draftPack, stateWithClip, styleOf } from './style-folder-fixtures.ts';

const SIZE = { key: 'size', kind: 'number', label: 'Size', default: 10, min: 0, max: 100, step: 1 };
const START = 'mine:combo.mine';
const DRAFT = 'draft-1111111111111111:combo.mine';
const THUMB_START = 'mine:thumbnail.mine';
const THUMB_DRAFT = 'draft-2222222222222222:thumbnail.mine';

/** The value of the `size` option of the clip `id`. */
const sizeOf = (state: StudioState, id: string): unknown =>
  elementClipsOf(state.committed.timeline).find((clip) => clip.id === id)!.options.size;

beforeEach(() => {
  setInstalledPacks([
    draftPack(START, '5', 'combo', [SIZE]),
    draftPack(THUMB_START, '6', 'thumbnail', [SIZE]),
  ]);
  addDraftPacks([
    draftPack(DRAFT, '1', 'combo', [SIZE]),
    draftPack(THUMB_DRAFT, '2', 'thumbnail', [SIZE]),
  ]);
});
afterEach(() => setInstalledPacks([]));

describe('drawing clips in the style of a folder', () => {
  it('keeps what the person set in a clip that is in the start, in one step', () => {
    const { state, id } = stateWithClip();
    state.edit({ op: 'setLook', clips: [id], styleId: START });
    state.edit({ op: 'setLook', clips: [id], option: { key: 'size', value: 55 } });
    const before = state.projects.length;
    const target = clipFolderTarget(state, [id], 'combo');
    expect(target.use({ start: START, draft: DRAFT })).toBeNull();
    expect(styleOf(state, id)).toBe(DRAFT);
    expect(sizeOf(state, id)).toBe(55);
    // One step: a single undo gives the start back, with the value.
    expect(state.projects.length).toBe(before + 1);
    state.undo();
    expect(styleOf(state, id)).toBe(START);
    expect(sizeOf(state, id)).toBe(55);
  });

  it('puts a clip that is in another style in the start first, and then in the folder', () => {
    const { state, id } = stateWithClip();
    state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' });
    const target = clipFolderTarget(state, [id], 'combo');
    expect(target.use({ start: START, draft: DRAFT })).toBeNull();
    expect(styleOf(state, id)).toBe(DRAFT);
    // The values are the start's defaults: nothing of the style it was in comes along.
    expect(sizeOf(state, id)).toBe(10);
    state.undo();
    expect(styleOf(state, id)).toBe('builtin:combo.arc');
  });

  it('puts a clip in the folder’s own style when the folder was opened, not made from a style', () => {
    const { state, id } = stateWithClip();
    state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' });
    expect(clipFolderTarget(state, [id], 'combo').use({ start: null, draft: DRAFT })).toBeNull();
    expect(styleOf(state, id)).toBe(DRAFT);
  });

  it('refuses a clip on a locked track and changes nothing', () => {
    const { state, id } = stateWithClip();
    state.edit({ op: 'setLook', clips: [id], styleId: START });
    const track = state.committed.timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.id === id),
    )!;
    state.commit(
      {
        timeline: {
          ...state.committed.timeline,
          video: state.committed.timeline.video.map((entry) =>
            entry === track ? { ...entry, locked: true } : entry,
          ),
        },
      },
      'Lock',
    );
    const before = state.committed;
    const refused = clipFolderTarget(state, [id], 'combo').use({ start: START, draft: DRAFT });
    expect(refused).not.toBeNull();
    expect(state.committed).toBe(before);
    // A change of look is refused on it as well, from wherever it is asked.
    expect(state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' }).ok).toBe(false);
  });
});

function thumbnailHost(design: ThumbnailDesign) {
  const committed: ThumbnailDesign[] = [];
  const scene: ThumbnailScene = {
    design,
    data: thumbnailData(
      { values: {}, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
      {},
    ),
    pictures: { background: null, avatar: null, assets: new Map() },
  };
  const input = thumbnailStyleInput({
    scene: () => scene,
    committed: () => design,
    commit: (next) => committed.push(next),
    preview: () => undefined,
    finish: () => undefined,
    cancel: () => undefined,
    replayMods: () => [],
    picture: () => null,
  });
  return { input, committed };
}

describe('drawing the thumbnail in the style of a folder', () => {
  it('keeps the options of a design that is in the start', () => {
    const design: ThumbnailDesign = {
      ...newThumbnailDesign(),
      styleId: THUMB_START,
      options: { size: 77 },
    };
    const { input, committed } = thumbnailHost(design);
    expect(input.folder.use({ start: THUMB_START, draft: THUMB_DRAFT })).toBeNull();
    expect(committed).toHaveLength(1);
    expect(committed[0]).toMatchObject({ styleId: THUMB_DRAFT, options: { size: 77 } });
  });

  it('puts a design in another style in the start first, and does nothing for one in the folder', () => {
    const arc = { ...newThumbnailDesign(), styleId: 'builtin:thumbnail.arc', options: {} };
    const { input, committed } = thumbnailHost(arc);
    input.folder.use({ start: THUMB_START, draft: THUMB_DRAFT });
    expect(committed[0]).toMatchObject({ styleId: THUMB_DRAFT, options: { size: 10 } });
    const again = thumbnailHost({ ...arc, styleId: THUMB_DRAFT, options: { size: 10 } });
    again.input.folder.use({ start: THUMB_START, draft: THUMB_DRAFT });
    expect(again.committed).toHaveLength(0);
  });
});
