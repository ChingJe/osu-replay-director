/**
 * The small cover in front of each line of a results card's Top plays list: a score whose cover the
 * card downloaded shows it; a score without one shows the empty frame and asks for nothing; a cover
 * typed for a score shows that picture (cropped in the card's frame, 16:9 when the look draws it
 * nowhere) and not the website's; this play shows its beatmap's background; and a long title keeps
 * the line's mods and pp apart. The pictures are read through the shared thumbnail cache, which a
 * stand-in replaces here, so what is asked of it is what the list asks of the network.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_SCENE_DATA, builtinSceneLooks, topPlayEntries } from '@ord/core';
import type { RowId, SceneData } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { coverRect, decodeWidth, useCoverLoader } from '../src/studio/panel/cover-thumb.ts';
import { RowSelection } from '../src/studio/panel/row-selection.ts';
import { RowsListCache } from '../src/studio/panel/rows-list-cache.ts';
import { clipTopPlayRows } from '../src/studio/panel/top-plays-list.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const HASH = 'ab'.repeat(32);
const TYPED = 'cd'.repeat(32);
const COVER_URL = 'https://assets.ppy.sh/beatmaps/1/covers/card.jpg';
const OTHER_URL = 'https://assets.ppy.sh/beatmaps/2/covers/card.jpg';

/** What the stand-in cache was asked for: nothing may be asked for a line with no picture. */
const asked: { url: string; width: number }[] = [];

beforeEach(() => {
  installFakeDom();
  asked.length = 0;
  useCoverLoader({
    cached: () => null,
    request: (url, width) => {
      asked.push({ url, width });
      return new Promise(() => {});
    },
  });
});
afterEach(() => useCoverLoader(null));

/** The sample's website scores, the first two with a cover address and only the first downloaded. */
function withCovers(longTitle?: string): SceneData {
  const online = SAMPLE_SCENE_DATA.online!;
  return {
    ...SAMPLE_SCENE_DATA,
    pictures: { [COVER_URL]: HASH },
    online: {
      ...online,
      topPlays: online.topPlays.map((play, at) => ({
        ...play,
        beatmap: {
          title: 'Fake',
          version: 'Hard',
          ...play.beatmap,
          coverUrl: at === 0 ? COVER_URL : at === 1 ? OTHER_URL : null,
          ...(at === 0 && longTitle !== undefined ? { title: longTitle } : {}),
        },
      })),
    },
  };
}

function lines(data: SceneData, mutate?: (clip: SceneClip) => SceneClip) {
  const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
  const found = cardClipsOf(state.timeline).find((card) => card.scene === 'results')! as SceneClip;
  const clip = mutate === undefined ? found : mutate(found);
  state.select({ clips: [found.id] });
  const ctx = {
    state,
    sceneData: data,
    rowSelection: new RowSelection(),
    rowsList: new RowsListCache(),
    files: { pick: async () => null },
  } as unknown as PanelContext;
  const section = clipTopPlayRows(ctx, [clip]) as unknown as FakeElement[];
  const rows = (id: RowId | 'live'): FakeElement => allOf(section[0]!, `[data-row="${id}"]`)[0]!;
  return { rows, section: section[0]! };
}

const coverOf = (row: FakeElement): FakeElement => row.querySelector('.studio-rows__cover')!;

describe('where a cover is drawn', () => {
  const canvas = { w: 40, h: 28 };
  const still = { x: 0, y: 0, scale: 1 };

  it('fills the box with the centre of the card frame’s region of a typed picture', () => {
    // A 16:9 frame over a 16:9 picture: the frame (cover-fitted to the box) is 49.8 x 28, so the
    // picture is as large and is cut equally at both sides.
    const at = coverRect(canvas, { w: 160, h: 90 }, { frame: { w: 16, h: 9 }, framing: still });
    expect(at.h).toBeCloseTo(28);
    expect(at.w).toBeCloseTo((28 * 16) / 9);
    expect(at.x).toBeCloseTo((40 - at.w) / 2);
    expect(at.y).toBeCloseTo(0);
    for (const rect of [at]) {
      expect(rect.x).toBeLessThanOrEqual(0);
      expect(rect.x + rect.w).toBeGreaterThanOrEqual(40);
    }
  });

  it('follows the user’s framing inside the frame, then crops to the box', () => {
    const zoomed = coverRect(
      canvas,
      { w: 160, h: 90 },
      { frame: { w: 16, h: 9 }, framing: { x: 0, y: 0, scale: 2 } },
    );
    expect(zoomed.h).toBeCloseTo(56);
    expect(zoomed.y).toBeCloseTo(-14);
  });

  it('fills the box with a picture that has no crop', () => {
    const at = coverRect(canvas, { w: 160, h: 90 }, undefined);
    expect(at.h).toBeCloseTo(28);
    expect(at.w).toBeGreaterThanOrEqual(40);
  });
});

describe('the covers of the Top plays list', () => {
  const entries = topPlayEntries(withCovers());

  it('shows the downloaded cover of a score', () => {
    const { rows } = lines(withCovers());
    expect(coverOf(rows(entries[0]!.id)).dataset.cover).toBe(`ord://picture/${HASH}`);
    expect(asked).toEqual([{ url: `ord://picture/${HASH}`, width: decodeWidth(1) }]);
  });

  it('shows the empty frame, and asks for nothing, for a score whose cover was not downloaded', () => {
    const { rows } = lines(withCovers());
    for (const entry of [entries[1]!, entries[2]!]) {
      const cell = coverOf(rows(entry.id));
      expect(cell.classList.contains('is-empty')).toBe(true);
      expect(cell.dataset.cover).toBeUndefined();
      expect(cell.querySelector('canvas')).toBeNull();
    }
    expect(asked.map((ask) => ask.url)).toEqual([`ord://picture/${HASH}`]);
  });

  it('shows the picture typed for a score, cropped in the card frame, not the website cover', () => {
    const { rows } = lines(
      withCovers(),
      (clip) =>
        ({
          ...clip,
          topPlays: {
            added: [],
            edits: {
              [entries[0]!.id]: {
                cover: {
                  asset: { sha256: TYPED, type: 'png', name: 'x.png' },
                  frame: { x: 0, y: 0, scale: 2 },
                },
              },
            },
          },
        }) as SceneClip,
    );
    const cell = coverOf(rows(entries[0]!.id));
    expect(cell.dataset.cover).toBe(`ord://asset/${TYPED}`);
    expect(asked).toEqual([{ url: `ord://asset/${TYPED}`, width: decodeWidth(2) }]);
    // Fills the 20 x 14 box (40 x 28 pixels): a 16:9 frame is cropped at its sides.
    expect(cell.querySelector('canvas')!.style.width).toBe('20px');
    expect(cell.querySelector('canvas')!.style.height).toBe('14px');
  });

  it('shows no picture for a score whose cover was switched off', () => {
    const { rows } = lines(
      withCovers(),
      (clip) =>
        ({
          ...clip,
          topPlays: {
            added: [],
            edits: {
              [entries[0]!.id]: { cover: { asset: null, frame: { x: 0, y: 0, scale: 1 } } },
            },
          },
        }) as SceneClip,
    );
    expect(coverOf(rows(entries[0]!.id)).classList.contains('is-empty')).toBe(true);
    expect(asked).toEqual([]);
  });

  it('shows the beatmap of this play for this play', () => {
    const data = withCovers();
    const { rows } = lines({
      ...data,
      beatmap: { ...data.beatmap, backgroundUrl: 'ord://library/background.jpg' },
    });
    expect(coverOf(rows('live')).dataset.cover).toBe('ord://library/background.jpg');
    const bare = lines(data);
    expect(coverOf(bare.rows('live')).classList.contains('is-empty')).toBe(true);
  });

  it('keeps a long title from taking the room of the mods and the pp', () => {
    const { rows } = lines(withCovers('W'.repeat(15) + '長'.repeat(65)));
    const line = rows(entries[0]!.id);
    // That the title is cut in its own cell, and not over the mods and the pp, is measured on
    // the real page (the Top plays end-to-end check).
    expect(line.querySelector('.studio-rows__name')!.text).toHaveLength(80);
    expect(line.querySelector('.studio-rows__origin')).not.toBeNull();
    expect(line.querySelector('.studio-rows__value')).not.toBeNull();
  });
});
