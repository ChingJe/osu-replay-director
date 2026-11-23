// End-to-end check that the element tracks go back in the folders of their categories when a
// layout preset with tracks is applied, in the studio of a synthetic map played by Auto. Showcase
// puts its widgets in the Widgets folder; a layout preset saved from it and applied over No HUD
// brings the widgets back in their folder. The switch takes the element tracks and the folders
// they leave empty away first, and used to put the new tracks on top, outside any folder.
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { layoutPresetNamed, savedProjectWhen } from './saved.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const SAVE = 'dialog[data-dialog="layout-preset-save"]';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
});

afterAll(async () => {
  await launched?.close();
});

/** Chooses the layout preset with the button `key` in the Layouts tab. */
async function choose(key: string): Promise<void> {
  await page.click('[data-tab="layouts"]');
  await page.click(`[data-layout-preset="${key}"]`);
  await page.waitForSelector(`[data-layout-preset="${key}"][aria-pressed="true"]`);
}

const members = (timeline: EditTimeline, group: string): string[] =>
  timeline.video.filter((track) => track.group === group).map((track) => track.id);

it('makes the Widgets folder again when a layout preset with tracks brings the widgets back', async () => {
  await choose('builtin:showcase');
  const first = await savedWhen(page, (timeline) =>
    timeline.groups.some((group) => group.id === 'widgets'),
  );
  const widgets = members(first, 'widgets');
  expect(widgets.length).toBeGreaterThan(1);

  // The look saved with its tracks, then No HUD applied over it: the widgets and their folder go.
  await page.click('[data-studio="save-layout-preset"]');
  await page.waitForSelector(`${SAVE}[open]`);
  await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'With widget tracks');
  await page.click(`${SAVE} [data-action="confirm"]`);
  await page.waitForSelector(SAVE, { state: 'detached' });
  const full = await layoutPresetNamed(page, 'With widget tracks');
  await choose('builtin:no-hud');
  await savedProjectWhen(page, (project) => project.project.layoutPresetId === 'builtin:no-hud');
  const without = await savedWhen(
    page,
    (timeline) => !timeline.groups.some((group) => group.id === 'widgets'),
  );
  expect(widgets.some((id) => without.video.some((track) => track.id === id))).toBe(false);

  // The saved layout preset applied over it brings the widget tracks back, in their folder.
  await choose(`layoutPreset:${full.id}`);
  const back = await savedWhen(page, (timeline) =>
    timeline.groups.some((group) => group.id === 'widgets'),
  );
  expect(members(back, 'widgets')).toEqual(widgets);
  expect(back.groups.find((group) => group.id === 'widgets')).toMatchObject({
    name: 'Widgets',
    collapsed: true,
  });
});
