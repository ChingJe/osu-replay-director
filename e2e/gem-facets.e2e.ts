// `Gem facets` is each clip's own: turning it off on one of two pp counters changes what the
// monitor draws of that one and nothing of the other.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForInspector } from './inspector.ts';
import { saveShot } from './shots.ts';
import { clickClip, openAutoStudio } from './studio-elements.ts';
import { INSPECTOR, undo, undoNames } from './theme-section.ts';
import { savedTimeline } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

async function applyToStudio(edit: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), edit);
  if (refused !== null) throw new Error(`The edit was refused: ${refused}`);
}

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

const ppClips = async (): Promise<
  { id: string; track: string; options: Record<string, unknown> }[]
> =>
  (await savedTimeline(page)).video.flatMap((track) =>
    track.clips.flatMap((clip) =>
      clip.kind === 'element' && clip.type === 'pp'
        ? [{ id: clip.id, track: track.id, options: clip.options }]
        : [],
    ),
  );

describe('Gem facets of two pp counters', () => {
  it('turns off on one and leaves the other as it was', async () => {
    const own = new Set((await ppClips()).map((clip) => clip.id));
    for (const clip of await ppClips()) {
      await applyToStudio({ op: 'setTrack', track: clip.track, patch: { disabled: true } });
    }
    const bare = await monitorHash();
    await applyToStudio({ op: 'addElement', type: 'pp', at: 0 });
    await applyToStudio({ op: 'addElement', type: 'pp', at: 0 });
    const [first, second] = (await ppClips()).filter((clip) => !own.has(clip.id));
    await applyToStudio({
      op: 'setLook',
      clips: [first!.id, second!.id],
      styleId: 'builtin:pp.facet',
    });
    /** Draws one of the two counters alone. */
    const alone = async (track: string): Promise<string> => {
      for (const one of [first!.track, second!.track]) {
        await applyToStudio({ op: 'setTrack', track: one, patch: { disabled: one !== track } });
      }
      return monitorHash();
    };
    const secondBefore = await alone(second!.track);
    const firstBefore = await alone(first!.track);
    expect(firstBefore).not.toBe(bare);
    await saveShot(page, 'gem-facets-on');

    await clickClip(page, first!.id);
    await waitForInspector(page);
    const gem = `${INSPECTOR} [data-prop="option:gemFacets"] [role="switch"]`;
    expect(await page.getAttribute(gem, 'aria-checked')).toBe('true');
    await page.click(gem);
    await undoNames(page, 'Option of pp');

    expect(await monitorHash()).not.toBe(firstBefore);
    await saveShot(page, 'gem-facets-off');
    await undo(page);
    expect(await monitorHash()).toBe(firstBefore);
    expect(await page.getAttribute(gem, 'aria-checked')).toBe('true');
    await page.click(gem);
    await undoNames(page, 'Option of pp');
    expect(await alone(second!.track)).toBe(secondBefore);
    const after = await ppClips();
    expect(after.find((clip) => clip.id === first!.id)!.options).toMatchObject({
      gemFacets: false,
    });
    expect(after.find((clip) => clip.id === second!.id)!.options).toMatchObject({
      gemFacets: true,
    });
  });
});
