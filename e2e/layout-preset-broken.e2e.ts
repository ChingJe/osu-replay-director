// End-to-end check of choosing a layout preset that holds more clips than a time line may have
// (valid on its own: the library keeps it). The time line is never left over its limit and the
// person is told how many clips did not fit; the whole choice is one step of the history, so one
// undo gives the project back as it was.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleLayoutPreset } from '../test-support/layout-presets.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedProject } from './saved.ts';
import { savedWhen } from './timeline-parts.ts';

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

describe('a layout preset with more clips than a time line may have', () => {
  it('applies what fits, says what was left out, and is undone in one step', async () => {
    const before = (await savedProject(page)).project.timeline;
    const stored = await invoke(page, 'layoutPresets.save', {
      id: null,
      layoutPreset: crowdedLayoutPreset(),
    });
    await page.click('[data-tab="layouts"]');
    const choice = `[data-layout-preset="layoutPreset:${stored.id}"]`;
    await page.waitForSelector(choice);
    await page.click(choice);
    await page.waitForSelector(`${choice}[aria-pressed="true"]`);
    const toast = page.locator('.toast[data-kind="warning"] .msg');
    await toast.first().waitFor();
    expect(await toast.first().innerText()).toMatch(
      /^Applied Too many clips .*\d+ clips were left out: the time line has no room for them$/,
    );
    const clipCount = (timeline: typeof before): number =>
      [...timeline.video, ...timeline.audio].reduce((sum, track) => sum + track.clips.length, 0);
    // The page saves a moment after the change: wait for the applied project, not the old one.
    const wasSaved = JSON.stringify(before);
    const applied = await savedWhen(page, (timeline) => JSON.stringify(timeline) !== wasSaved);
    expect(clipCount(applied)).toBeLessThanOrEqual(CLIPS_AT_MOST);
    // One undo, and the project is as it was.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) => JSON.stringify(timeline) === wasSaved);
    expect((await savedProject(page)).project.timeline).toEqual(before);
    expect(launched.consoleErrors).toEqual([]);
  });
});
