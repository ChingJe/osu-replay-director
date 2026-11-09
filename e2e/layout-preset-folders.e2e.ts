// End-to-end check that the element tracks go back in the folders of their categories when a
// layout preset with tracks is applied, in the studio of a synthetic map played by Auto. Showcase
// puts its widgets in the Widgets folder; a layout preset saved from it without those tracks and
// applied over No HUD brings the widgets back with the tracks the time line gives them. The
// switch takes the element tracks and the folders they leave empty away first, and used to put
// the new tracks on top, outside any folder.
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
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

  // The look saved with its tracks, then edited to have no track for the widgets: the layout
  // preset shows them, and the time line gives them the tracks it gives new elements.
  await page.click('[data-studio="save-layout-preset"]');
  await page.waitForSelector(`${SAVE}[open]`);
  await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Without widget tracks');
  await page.click(`${SAVE} [data-action="confirm"]`);
  await page.waitForSelector(SAVE, { state: 'detached' });
  const full = await layoutPresetNamed(page, 'Without widget tracks');
  const tracks = structuredClone(full.layoutPreset.parts.tracks!);
  tracks.video = tracks.video.filter((track) => !('id' in track && widgets.includes(track.id)));
  tracks.groups = tracks.groups.filter((group) => group.id !== 'widgets');
  await invoke(page, 'layoutPresets.save', {
    id: full.id,
    layoutPreset: {
      ...full.layoutPreset,
      parts: { ...full.layoutPreset.parts, tracks },
    },
  });

  // No HUD has no widgets; then the layout preset is applied over it.
  await choose('builtin:no-hud');
  await savedProjectWhen(page, (project) => project.project.layoutPresetId === 'builtin:no-hud');
  await choose(`layoutPreset:${full.id}`);
  const back = await savedWhen(page, (timeline) =>
    timeline.groups.some((group) => group.id === 'widgets'),
  );
  // The widgets of the layout are in the folder again (the tracks are the time line's own, with
  // their own ids, not those the first time line had).
  expect(members(back, 'widgets').length).toBeGreaterThan(1);
  expect(back.groups.find((group) => group.id === 'widgets')).toMatchObject({
    name: 'Widgets',
    collapsed: true,
  });
});
