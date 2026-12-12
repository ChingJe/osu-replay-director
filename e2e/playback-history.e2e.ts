// The play screen draws what it is shown at a moment the same way however it got there. Its
// renderer keeps state from frame to frame (the cursor's trail, the judgements and follow points
// it has shown, which skin drew the last frame), and a play cut in two skins hands the drawing from
// one renderer to another at the cut: the picture at a moment must not depend on what was shown
// before it. The play is Auto on the synthetic map, so this needs no local data; each moment is
// shown after a visit of the moments in one order and again after a visit in the opposite order,
// with the cut crossed back and forth, and the two pictures must be the same.
import { playfieldClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenPictures } from './frame-screen.ts';
import { giveSkinFrom, splitPlayAt } from './frame-skins.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { openAutoStudio } from './studio-elements.ts';

/** Where the play is cut in two, ms into the play: the notes of the map are before and after it. */
const CUT_MS = 3000;
/** The moments the pictures are taken at, ms into the play: both sides of the cut and around it. */
const MOMENTS = [1200, 2600, 3200, 4200, 5600];

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  const [first] = playfieldClipsOf((await savedProject(page)).project.timeline);
  const cut = first!.start + CUT_MS;
  await splitPlayAt(page, cut);
  await giveSkinFrom(page, cut, 'builtin:flat');
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The pictures of the first test, to compare the second with. */
let withTwoSkins: Awaited<ReturnType<typeof screenPictures>> = [];

const hashOf = (pictures: typeof withTwoSkins, ms: number): string | undefined =>
  pictures.find((p) => p.shot.why === `at ${ms}`)?.shot.hash;

describe('the play screen', () => {
  it('draws a moment the same after a visit of the moments in either order', async () => {
    withTwoSkins = await screenPictures(page, { at: MOMENTS });
    const backward = await screenPictures(page, { at: [...MOMENTS].reverse() });
    for (const ms of MOMENTS) {
      expect(hashOf(backward, ms), `the picture ${ms} ms into the play`).toBe(
        hashOf(withTwoSkins, ms),
      );
    }
    // The moments must be told apart by the pictures (a screen that drew nothing would pass).
    expect(new Set(withTwoSkins.map((p) => p.shot.hash)).size).toBe(MOMENTS.length);
  }, 300_000);

  it('changes the pictures from the cut on, and no others, when the second part changes skin', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const [first, second] = playfieldClipsOf(timeline);
    const skinOfFirst = first!.look?.skinId;
    expect(skinOfFirst).toBeDefined();
    expect(second!.look?.skinId).toBe('builtin:flat');
    await giveSkinFrom(page, second!.start, skinOfFirst!);
    const oneSkin = await screenPictures(page, { at: MOMENTS });
    for (const ms of MOMENTS) {
      const same = hashOf(oneSkin, ms) === hashOf(withTwoSkins, ms);
      expect(
        same,
        `the picture ${ms} ms into the play is ${ms < CUT_MS ? 'kept' : 'changed'}`,
      ).toBe(ms < CUT_MS);
    }
  }, 300_000);
});
