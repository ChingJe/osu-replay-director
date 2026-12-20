// End-to-end check of Arc's optional styles in the running studio: choosing one in the inspector
// brings Arc's theme to a clip whose theme was not edited, in one step that one Undo takes back,
// and choosing it again changes nothing; and a clip changed to one, and its options changed, leaves
// the picture of another clip of the same element exactly as it was.
import { BUILTIN_STYLES, BUILTIN_THEMES } from '@ord/core';
import type { AnyClip, EditTimeline, PropertyOwner, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FRAME_MS,
  clipsOf,
  contextFor,
  durationOf,
  pairOf,
} from '../packages/web/test/clip-independence-pairs.ts';
import { waitForInspector } from './inspector.ts';
import { previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { INSPECTOR, undo, undoNames } from './theme-section.ts';

let app: PreviewApp;
let page: Page;

/** The pair of clips of each element looked at: A, which is changed, and B, its other half. */
const pairs = new Map<PropertyOwner, { a: string; b: string }>();
const OWNERS: readonly PropertyOwner[] = ['element:combo', 'element:stars'];

/** The play's facts as the saved time line says them (the synthetic map is 40 s long). */
function factsOf(timeline: EditTimeline) {
  const play = timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((clip) => clip.kind === 'playfield')!;
  if (play.kind !== 'playfield') throw new Error('The project has no playfield clip');
  return {
    play: {
      start: play.inPoint,
      end: play.outPoint,
      failTime: null,
      clockRate: timeline.clockRate,
    },
    previewTime: -1,
    songLength: 46_000,
    appears: {},
  };
}

beforeAll(async () => {
  app = await launchWithLongMap();
  page = app.page;
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
      let timeline = project.timeline;
      for (const owner of OWNERS) {
        const pair = pairOf(timeline, ctx, owner, null);
        timeline = pair.timeline;
        pairs.set(owner, { a: pair.a.id, b: pair.b.id });
      }
      // Both halves in Block's theme, not edited: a style of Arc brings Arc's.
      for (const clip of clipsOf(timeline)) {
        if ([...pairs.values()].some((pair) => pair.a === clip.id || pair.b === clip.id)) {
          (clip as { theme: unknown }).theme = structuredClone(BUILTIN_THEMES.block);
        }
      }
      project.timeline = timeline;
    },
  );
  await page.waitForSelector(INSPECTOR);
}, 240_000);

afterAll(async () => {
  await app?.launched.close();
});

async function savedClip(id: string): Promise<AnyClip> {
  return clipsOf((await savedProject(page)).project.timeline as EditTimeline).find(
    (clip) => clip.id === id,
  )!;
}

/** Applies `edits` to the open studio as the user's edits are; fails when one is refused. */
async function applyToStudio(...edits: TimelineEdit[]): Promise<void> {
  const refused = await page.evaluate((applied) => {
    for (const edit of applied) {
      const reason = window.__ordTestEdit!(edit);
      if (reason !== null) return `${edit.op} was refused: ${reason}`;
    }
    return null;
  }, edits);
  if (refused !== null) throw new Error(`The edit ${refused}`);
}

/** Clears the selection with a click on the black around the picture: a selected clip is drawn on the monitor. */
async function clearSelection(): Promise<void> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
  const black =
    canvas.x - stage.x > 12
      ? { x: stage.x + 6, y: stage.y + stage.height / 2 }
      : { x: stage.x + stage.width / 2, y: stage.y + 6 };
  await page.mouse.click(black.x, black.y);
}

/** What the preview draws in the middle of the clip `id`, as a hash, once the studio has taken up the edits. */
async function pictureOf(id: string): Promise<string> {
  const clip = await savedClip(id);
  const ms = Math.round((clip.start + durationOf(clip) / 2) / FRAME_MS) * FRAME_MS;
  await clearSelection();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  // A seek to another frame and back: the frame read is drawn from the project as it is now.
  await previewHash(page, ms + 7 * FRAME_MS, 60_000, 20);
  return previewHash(page, ms, 60_000, 20);
}

describe('an optional style of Arc chosen in the inspector', () => {
  it('brings Arc’s theme to an unedited theme in one step, which one Undo takes back', async () => {
    const { a } = pairs.get('element:combo')!;
    const before = await savedClip(a);
    expect((before as { theme: unknown }).theme).toEqual(BUILTIN_THEMES.block);
    await clickClip(page, a);
    await waitForInspector(page);
    await page.click(`${INSPECTOR} [data-style="builtin:combo.arc-track"]`);
    await undoNames(page, 'Style of');
    await waitForInspector(page);
    const chosen = (await savedClip(a)) as { styleId: string; theme: unknown };
    expect(chosen.styleId).toBe('builtin:combo.arc-track');
    expect(chosen.theme).toEqual(BUILTIN_THEMES.arc);
    // Chosen again: nothing changes.
    await page.click(`${INSPECTOR} [data-style="builtin:combo.arc-track"]`);
    await waitForInspector(page);
    expect(await savedClip(a)).toEqual(chosen);
    // One Undo gives back the style and the theme together.
    await undo(page);
    await page.waitForFunction(
      (id) => {
        const live = window.__ordTestProject?.()?.project as
          { timeline: { video: { clips: { id: string; styleId?: string }[] }[] } } | undefined;
        const clip = live?.timeline.video.flatMap((track) => track.clips).find((c) => c.id === id);
        return clip !== undefined && clip.styleId !== 'builtin:combo.arc-track';
      },
      a,
      { timeout: 10_000 },
    );
    await waitForInspector(page);
    const undone = (await savedClip(a)) as { styleId: string; theme: unknown };
    expect(undone.styleId).toBe((before as { styleId: string }).styleId);
    expect(undone.theme).toEqual(BUILTIN_THEMES.block);
  });

  it('changes nothing in the picture of the other clip of the element, with its options', async () => {
    for (const [owner, styleId, option] of [
      ['element:combo', 'builtin:combo.arc-track', { key: 'notch', value: false }],
      ['element:stars', 'builtin:stars.arc-badge', { key: 'difficulty', value: false }],
    ] as const) {
      const { a, b } = pairs.get(owner)!;
      const otherBefore = await pictureOf(b);
      const ownBefore = await pictureOf(a);
      await applyToStudio({ op: 'setLook', clips: [a], styleId });
      const ownStyled = await pictureOf(a);
      expect(ownStyled, `${owner}: A is seen`).not.toBe(ownBefore);
      await applyToStudio({ op: 'setLook', clips: [a], option });
      expect(await pictureOf(a), `${owner}: the option is seen`).not.toBe(ownStyled);
      expect(await pictureOf(b), owner).toBe(otherBefore);
      expect(((await savedClip(b)) as { styleId: string }).styleId).not.toBe(styleId);
    }
  });
});
