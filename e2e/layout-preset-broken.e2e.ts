// End-to-end check of choosing a layout preset that does not fit the project: its tracks are valid
// on their own (the library keeps it) but, laid over the project's cards, play and background, they
// hold more clips than a time line may have. Choosing it says so in plain words and changes
// nothing: the time line is as it was, no history step was made and the preset is not marked as
// the one in use.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleLayoutPreset } from '../test-support/layout-presets.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedProject } from './saved.ts';

/** The most clips a time line may have; the preset holds this many on its own. */
const CLIPS_AT_MOST = 2000;
const TRACKS = 61;

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** A layout preset whose tracks hold as many clips as a time line may have, before the project's own. */
function crowdedLayoutPreset() {
  const layoutPreset = sampleLayoutPreset('Too many clips');
  const { video, audio } = layoutPreset.parts.tracks!;
  const places = video.filter((entry) => 'role' in entry);
  const skip = video.find((entry) => 'clips' in entry && entry.id === 'skip');
  if (skip === undefined || !('clips' in skip)) throw new Error('The sample has no Skip track');
  const crowd = Array.from({ length: TRACKS }, (_, track) => {
    // The last track takes what is left of the clips.
    const count = track < TRACKS - 1 ? 33 : CLIPS_AT_MOST - 33 * (TRACKS - 1);
    return {
      ...structuredClone(skip),
      id: `crowd-${track}`,
      group: null,
      clips: Array.from({ length: count }, (_, clip) => ({
        ...structuredClone(skip.clips[0]!),
        id: `crowd-${track}-${clip}`,
      })),
    };
  });
  layoutPreset.parts = {
    tracks: { video: [places[0]!, places[1]!, ...crowd, places[2]!], audio, links: [], groups: [] },
  };
  layoutPreset.assets = [];
  return layoutPreset;
}

describe('a layout preset whose tracks do not fit the project', () => {
  it('says why when it is chosen, and changes nothing', async () => {
    const before = (await savedProject(page)).project.timeline;
    const stored = await invoke(page, 'layoutPresets.save', {
      id: null,
      layoutPreset: crowdedLayoutPreset(),
    });
    await page.click('[data-tab="layouts"]');
    const choice = `[data-layout-preset="layoutPreset:${stored.id}"]`;
    await page.waitForSelector(choice);
    await page.click(choice);
    const notice = page.locator('.toast--error .msg');
    await notice.first().waitFor();
    expect(await notice.first().innerText()).toBe(
      'The layout preset could not be applied: the time line would have too many tracks or clips.',
    );
    // The time line is the one it was, the choice is not marked, and there is nothing to undo.
    expect((await savedProject(page)).project.timeline).toEqual(before);
    expect(await page.getAttribute(choice, 'aria-pressed')).not.toBe('true');
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector('.toast:has-text("Nothing to undo")');
    expect((await savedProject(page)).project.timeline).toEqual(before);
    expect(launched.consoleErrors).toEqual([]);
  });
});
