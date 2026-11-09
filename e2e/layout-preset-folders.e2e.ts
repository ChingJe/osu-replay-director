// End-to-end check that the element tracks stay in the folders of their categories when the
// layout preset is switched in the studio of a synthetic map played by Auto: Showcase puts its
// widgets in the Widgets folder; switching to Stable+ and back must leave that folder, with the
// same tracks in it, as it was (the switch takes the element tracks and the folders they leave
// empty away, and used to put the new tracks on top, outside any folder).
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
});

afterAll(async () => {
  await launched?.close();
});

/** Chooses the built-in layout preset `id` in the Layouts tab and waits for it to be the project's. */
async function choose(id: string): Promise<void> {
  await page.click('[data-tab="layouts"]');
  await page.click(`[data-layout-preset="builtin:${id}"]`);
  await page.waitForSelector(`[data-layout-preset="builtin:${id}"][aria-pressed="true"]`);
}

const members = (timeline: EditTimeline, group: string): string[] =>
  timeline.video.filter((track) => track.group === group).map((track) => track.id);

it('keeps the Widgets folder and its tracks when the layout preset is switched and back', async () => {
  await choose('showcase');
  const first = await savedWhen(page, (timeline) =>
    timeline.groups.some((group) => group.id === 'widgets'),
  );
  const widgets = members(first, 'widgets');
  expect(widgets.length).toBeGreaterThan(1);
  await choose('stable-plus');
  const other = await savedWhen(page, (timeline) =>
    timeline.groups.some((group) => group.id === 'skin-hud'),
  );
  // The widgets of Showcase are gone with Stable+, and the HUD of the skin is in its folder.
  expect(members(other, 'skin-hud').length).toBeGreaterThan(1);
  await choose('showcase');
  const back = await savedWhen(page, (timeline) =>
    timeline.groups.some((group) => group.id === 'widgets'),
  );
  expect(members(back, 'widgets')).toEqual(widgets);
  expect(back.groups.find((group) => group.id === 'widgets')).toMatchObject({
    name: 'Widgets',
    collapsed: true,
  });
});
