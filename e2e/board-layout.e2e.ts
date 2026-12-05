// End-to-end check of the boxes the built-in layout presets give the strain graph, the leaderboard
// and the keys, in the studio on a synthetic map played by Auto. Applying the Arc layout preset
// puts them in their wider boxes and gives its leaderboard a Mods gap of 13; a project stored with
// the natural boxes and no Mods gap loads as it is stored (nothing is written back), is marked
// Modified, and applying the layout preset again changes the boxes in one step that one undo
// takes back. Two Arc leaderboards keep their own Mods gap: changing one's gap in the inspector
// changes what that clip draws and nothing of the other's value or picture.
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOnlineAnswers } from './fake-online.ts';
import { until } from './launch.ts';
import { onFrameGrid, playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { clickClip, savedElementClips } from './studio-elements.ts';
import { waitForInspector } from './inspector.ts';

type Rect = { x: number; y: number; width: number; height: number };

/** The boxes of the built-in layout presets and the natural boxes of the packs, written out here. */
const NEW_BOXES: Record<string, Rect> = {
  strainGraph: { x: 0, y: 200, width: 316, height: 162 },
  leaderboard: { x: 0, y: 374, width: 316, height: 424 },
  keys: { x: 1604, y: 396, width: 296, height: 104 },
};
const OLD_BOXES: Record<string, Rect> = {
  strainGraph: { x: 0, y: 200, width: 304, height: 162 },
  leaderboard: { x: 0, y: 374, width: 304, height: 400 },
  keys: { x: 1620, y: 396, width: 280, height: 104 },
};
const SIDE = ['strainGraph', 'leaderboard', 'keys'] as const;

/** Thirty made-up players, best first: from 1500 pp down by 10 pp a place. */
const RIVALS = Array.from(
  { length: 30 },
  (_, index) => [`Fake Rival ${String(index + 1).padStart(3, '0')}`, 1500 - index * 10] as const,
);

let app: PreviewApp;
let page: Page;

beforeAll(async () => {
  app = await launchWithLongMap(async (launched) => {
    await fakeOnlineAnswers(launched, { players: RIVALS });
  });
  page = app.page;
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => undefined,
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await app?.launched.close();
});

/** The side blocks of the project the page keeps, by type. */
async function sideClips(): Promise<Record<string, ElementClip>> {
  const clips = await savedElementClips(page);
  return Object.fromEntries(
    SIDE.map((type) => [type, clips.find((clip) => clip.type === type)!] as const),
  );
}

const statusText = async (): Promise<string> =>
  (await page.textContent('[data-studio="status"]')) ?? '';

/** Opens the Layouts tab and clicks the built-in Arc layout preset. */
async function applyArc(): Promise<void> {
  await page.click('[data-tab="layouts"]');
  await page.click('[data-layout-preset="builtin:arc"]');
  await page.waitForSelector('[data-layout-preset="builtin:arc"][aria-pressed="true"]');
}

describe('the Arc layout preset’s side blocks', () => {
  it('puts the strain graph, the leaderboard and the keys in their wider boxes, with Mods gap 13', async () => {
    await applyArc();
    await savedProjectWhen(page, (saved) =>
      elementClipsOf(saved.project.timeline).some(
        (clip) => clip.type === 'leaderboard' && clip.transform.rect?.height === 424,
      ),
    );
    const side = await sideClips();
    for (const type of SIDE) expect(side[type]!.transform.rect, type).toEqual(NEW_BOXES[type]);
    expect(side.leaderboard!.styleId).toBe('builtin:leaderboard.arc');
    expect(side.leaderboard!.options.modsGap).toBe(13);
    expect(await statusText()).not.toContain('Modified');
  });
});

describe('a project stored with the natural boxes and no Mods gap', () => {
  it('loads as it is stored, shows Modified, and is not written back', async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        for (const clip of elementClipsOf(project.timeline)) {
          if (!(SIDE as readonly string[]).includes(clip.type)) continue;
          clip.transform.rect = { ...OLD_BOXES[clip.type]! };
          delete (clip.options as Record<string, unknown>).modsGap;
        }
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const side = await sideClips();
    for (const type of SIDE) expect(side[type]!.transform.rect, type).toEqual(OLD_BOXES[type]);
    expect(side.leaderboard!.options).not.toHaveProperty('modsGap');
    // Its boxes are not the built-in layout preset's now: the project says so.
    expect(await statusText()).toContain('Modified');
  });

  it('takes the new boxes and Mods gap 13 when the layout preset is applied again, in one undo', async () => {
    const stored = JSON.stringify((await savedProject(page)).project.timeline);
    await applyArc();
    const applied = await savedProjectWhen(page, (saved) =>
      elementClipsOf(saved.project.timeline).some(
        (clip) => clip.type === 'leaderboard' && clip.transform.rect?.height === 424,
      ),
    );
    const side = await sideClips();
    for (const type of SIDE) expect(side[type]!.transform.rect, type).toEqual(NEW_BOXES[type]);
    expect(side.leaderboard!.options.modsGap).toBe(13);
    expect(JSON.stringify(applied.project.timeline)).not.toBe(stored);
    expect(await statusText()).not.toContain('Modified');
    // One undo puts the project back as it was stored.
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (saved) => JSON.stringify(saved.project.timeline) === stored);
    expect(await statusText()).toContain('Modified');
  });
});

describe('two Arc leaderboards', () => {
  const FIRST = 'leaderboard-1';
  /** The second board's box: the right-hand column, clear of the first. */
  const SECOND_BOX: Rect = { x: 1604, y: 374, width: 316, height: 424 };
  /** The part of the second board the keys (y 396–500 from x 1604) do not cover: only its rows. */
  const SECOND_ROWS: Rect = { x: 1604, y: 504, width: 316, height: 294 };

  /** The picture's pixels inside `box` of the frame (RGBA, 1920 wide) at the play's 8th second. */
  async function pixelsIn(box: Rect): Promise<Buffer> {
    const timeline = (await savedProject(page)).project.timeline;
    const at = onFrameGrid(playStart(timeline) + 8000);
    const frame = await previewPixels(page, at);
    const rows: Buffer[] = [];
    for (let y = box.y; y < box.y + box.height; y++) {
      rows.push(frame.subarray((y * 1920 + box.x) * 4, (y * 1920 + box.x + box.width) * 4));
    }
    return Buffer.concat(rows);
  }

  /** Applies an edit of the studio (as its controls do); it must be accepted. */
  async function edit(change: TimelineEdit): Promise<void> {
    const refused = await page.evaluate((one) => window.__ordTestEdit!(one as never), change);
    expect(refused).toBeNull();
  }

  it('change one’s Mods gap in the inspector and leave the other’s value and picture as they were', async () => {
    // Two Arc leaderboards in the right-hand boxes of the layout preset, each with Mods gap 13:
    // the one the project has, and one added from the Elements tab's op and given the Arc style.
    const timeline = (await savedProject(page)).project.timeline;
    const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
    await edit({ op: 'addElement', type: 'leaderboard', at: playStart(timeline) });
    const second = (await until(
      async () => (await savedElementClips(page)).find((clip) => !known.has(clip.id)),
      (clip) => clip !== undefined,
      { timeoutMs: 30_000 },
    ))!.id;
    await edit({ op: 'setLook', clips: [second], styleId: 'builtin:leaderboard.arc' });
    for (const id of [FIRST, second]) {
      await edit({ op: 'setLook', clips: [id], option: { key: 'modsGap', value: 13 } });
      await edit({ op: 'setSize', clip: id, width: 316, height: 424 });
    }
    await edit({
      op: 'setProperty',
      clip: second,
      property: 'position',
      at: null,
      value: [1604, 0],
    });
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const clips = await savedElementClips(page);
    expect(clips.find((clip) => clip.id === second)!.styleId).toBe('builtin:leaderboard.arc');
    expect(clips.find((clip) => clip.id === FIRST)!.transform.rect).toEqual(NEW_BOXES.leaderboard);

    const beforeFirst = await pixelsIn(NEW_BOXES.leaderboard!);
    const beforeSecond = await pixelsIn(SECOND_ROWS);
    // Both boards are drawn: something is lit in each.
    expect(beforeFirst.some((byte) => byte !== 0)).toBe(true);
    expect(beforeSecond.some((byte) => byte !== 0)).toBe(true);

    await clickClip(page, FIRST);
    await waitForInspector(page, [FIRST]);
    await page.fill('[data-field="option-modsGap"]', '0');
    await page.press('[data-field="option-modsGap"]', 'Enter');
    await savedProjectWhen(page, (saved) =>
      elementClipsOf(saved.project.timeline).some(
        (clip) => clip.id === FIRST && clip.options.modsGap === 0,
      ),
    );
    await until(
      async () => (await pixelsIn(NEW_BOXES.leaderboard!)).equals(beforeFirst),
      (same) => !same,
      { timeoutMs: 30_000 },
    );
    const after = await savedElementClips(page);
    expect(after.find((clip) => clip.id === FIRST)!.options.modsGap).toBe(0);
    expect(after.find((clip) => clip.id === second)!.options.modsGap).toBe(13);
    expect((await pixelsIn(SECOND_ROWS)).equals(beforeSecond)).toBe(true);
  });

  it('logged no console errors', () => {
    expect(app.launched.consoleErrors).toEqual([]);
  });
});
