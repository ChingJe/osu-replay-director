// Several background clips changed at once: two of three take a value in one step, the third keeps
// its own, in the project and in the picture.
import type { BackgroundClip, EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setInspectorField, waitForInspector } from './inspector.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewHash, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let from = 0;

/** The length of the first two parts the gameplay's background is cut into. */
const PART_MS = 2000;

/** The background clips of a saved time line that start at or after `from`, in time order. */
function backgrounds(timeline: EditTimeline): BackgroundClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is BackgroundClip => clip.kind === 'background' && clip.start >= from)
    .sort((a, b) => a.start - b.start);
}

/** The three parts, once `ready` holds of them. */
async function parts(
  ready: (found: BackgroundClip[]) => boolean = () => true,
): Promise<BackgroundClip[]> {
  const timeline = await savedWhen(page, (now) => {
    const found = backgrounds(now);
    return found.length >= 3 && ready(found);
  });
  return backgrounds(timeline).slice(0, 3);
}

/** The preview's pictures in the middle of each part, with nothing selected. */
async function pictures(): Promise<string[]> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  await page.mouse.click(stage.x + 6, stage.y + 6);
  const hashes: string[] = [];
  for (const part of [0, 1, 2]) {
    hashes.push(await previewHash(page, from + part * PART_MS + PART_MS / 2));
  }
  return hashes;
}

async function selectParts(ids: readonly string[]): Promise<void> {
  await clickClip(page, ids[0]!);
  for (const id of ids.slice(1)) {
    await page.locator(`.tl-clip[data-clip="${id}"]`).click({ modifiers: ['Control'] });
  }
  await waitForInspector(page, ids);
}

const field = (name: string) => page.locator(`[data-studio="inspector"] [data-field="${name}"]`);

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  const opened = await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      for (const clip of project.timeline.video.flatMap((track) => track.clips)) {
        if (clip.kind === 'playfield') clip.transform.opacity.value = 0;
        else if (clip.kind !== 'background') clip.disabled = true;
      }
    },
  );
  from = onFrameGrid(playStart(opened.project.timeline));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  for (const cut of [1, 2]) {
    const last = backgrounds(await savedTimeline(page)).at(cut === 1 ? 0 : 1)!;
    const refused = await page.evaluate(
      ([id, at]) =>
        window.__ordTestEdit!({
          op: 'split',
          clips: [id as string],
          at: at as number,
          alone: true,
        }),
      [last.id, from + cut * PART_MS] as const,
    );
    expect(refused).toBeNull();
    await savedWhen(page, (now) => backgrounds(now).length >= cut + 1);
  }
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('several background clips selected', () => {
  it('takes Dim, Blur and Follow cursor together and leaves the third clip alone', async () => {
    const [, middle, third] = await parts();
    await clickClip(page, middle!.id);
    await setInspectorField(page, 'background-dim', 20);
    const before = await parts((found) => found[1]!.dim === 0.2);
    const drawn = await pictures();
    const chosen = [before[0]!.id, before[1]!.id];

    await selectParts(chosen);
    expect(await field('background-dim').inputValue()).toBe('');
    expect(await field('background-dim').getAttribute('placeholder')).toBe('Mixed');
    expect(await field('background-blur').inputValue()).toBe('0');
    expect(await field('background-follow').inputValue()).toBe('0');

    await setInspectorField(page, 'background-dim', 40);
    const dimmed = await parts((found) => found[0]!.dim === 0.4);
    expect(dimmed.map((clip) => clip.dim)).toEqual([0.4, 0.4, third!.dim]);
    await waitForInspector(page, chosen);
    expect(await field('background-dim').inputValue()).toBe('40');
    const after = await pictures();
    expect(after[0]).not.toBe(drawn[0]);
    expect(after[1]).not.toBe(drawn[1]);
    expect(after[2]).toBe(drawn[2]);

    await selectParts(chosen);
    await setInspectorField(page, 'background-blur', 12);
    await parts((found) => found[0]!.blur === 12);
    await setInspectorField(page, 'background-follow', 5);
    const all = await parts((found) => found[0]!.follow === 0.05);
    expect(all.map((clip) => clip.blur)).toEqual([12, 12, third!.blur]);
    expect(all.map((clip) => clip.follow)).toEqual([0.05, 0.05, undefined]);
    expect((await pictures())[2]).toBe(drawn[2]);
  });

  it('takes one step of undo for one change', async () => {
    const changed = await parts();
    await page.keyboard.press('Control+KeyZ');
    const undone = await parts((found) => found[0]!.follow === undefined);
    expect(undone.map((clip) => clip.follow)).toEqual([undefined, undefined, undefined]);
    expect(undone.map((clip) => clip.blur)).toEqual(changed.map((clip) => clip.blur));
    await page.keyboard.press('Control+KeyZ');
    const unblurred = await parts((found) => found[0]!.blur === 0);
    expect(unblurred.map((clip) => clip.blur)).toEqual([0, 0, 0]);
    expect(unblurred.map((clip) => clip.dim)).toEqual(changed.map((clip) => clip.dim));
  });
});
