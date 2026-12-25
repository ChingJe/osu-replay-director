// End-to-end check of the inspector's Theme section for the clips the plain case does not cover, in
// a project made by hand: a card whose theme is based on no built-in theme (the section says
// Other, every row can be changed and none counts as edited, the reset is off, a style of one of
// the four sets leaves the theme alone, and Based on then takes a whole theme and the next style
// brings its set's), and a failure effect, which has no theme and no style of its own, also when it
// is selected with a card.
import { BUILTIN_STYLES, BUILTIN_THEMES } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clipsOf, contextFor, pairOf } from '../packages/web/test/clip-independence-pairs.ts';
import { waitForInspector } from './inspector.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { clickClip } from './studio-elements.ts';
import { clickStyle } from './style-menu.ts';
import {
  FOLD,
  HEADING_RESET,
  INSPECTOR,
  chooseOption,
  row,
  savedThemes,
  setThemeOpen,
  typeColour,
  undoNames,
} from './theme-section.ts';

let app: PreviewApp;
let page: Page;
let failId = '';
let cardId = '';
const pageErrors: string[] = [];

/** The play's facts as the project's time line says them (the synthetic map is 40 s long). */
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
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
      const pair = pairOf(project.timeline, ctx, 'fail', null);
      project.timeline = pair.timeline;
      failId = pair.a.id;
      // A results card whose theme names no built-in theme, as a file made by hand can.
      const card = clipsOf(project.timeline).find(
        (clip) => clip.kind === 'scene' && clip.scene === 'results',
      );
      if (card === undefined || card.kind !== 'scene')
        throw new Error('The project has no results card');
      card.theme = { ...card.theme, baseId: 'mine' };
      cardId = card.id;
    },
  );
  await page.waitForSelector('[data-studio="inspector"]');
}, 240_000);

afterAll(async () => {
  await app?.launched.close();
});

const themeOf = async (id: string) => (await savedThemes(page))[id]!;

describe('a card whose theme is based on no built-in theme', () => {
  it('says Other, can be changed in every row, and counts no row as edited', async () => {
    await clickClip(page, cardId);
    await page.waitForSelector(FOLD);
    await setThemeOpen(page, false);
    expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Other');
    expect(await page.getAttribute(FOLD, 'aria-label')).toBe('Theme, based on another theme');
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(true);
    await setThemeOpen(page, true);
    expect(await page.textContent(`${row('base')} .select__btn .val`)).toBe('Other');
    await typeColour(page, 'text', '#445566');
    await undoNames(page, 'Theme text of');
    const theme = await themeOf(cardId);
    expect(theme.colours.text).toBe('#445566');
    expect(theme.baseId).toBe('mine');
    // Nothing is edited, so nothing has a reset, and the heading's is off.
    expect(await page.locator(`${INSPECTOR} .studio-theme__back`).count()).toBe(0);
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(true);
    await saveShot(page, 'theme-section-other');
  });

  it('keeps its theme through a style of a set, and Based on then makes the next one bring its set’s', async () => {
    await clickStyle(page, 'builtin:results.block');
    await undoNames(page, 'Style of');
    await waitForInspector(page);
    expect((await themeOf(cardId)).baseId).toBe('mine');
    await chooseOption(page, 'theme-base', 'arc');
    expect(await themeOf(cardId)).toEqual(BUILTIN_THEMES.arc);
    await clickStyle(page, 'builtin:results.hairline');
    await undoNames(page, 'Style of');
    await waitForInspector(page);
    expect(await themeOf(cardId)).toEqual(BUILTIN_THEMES.hairline);
  });
});

describe('a failure effect', () => {
  const styleChoice = `${INSPECTOR} [data-select="clip-fail-style"]`;

  it('has no Style and no Theme in the inspector', async () => {
    await clickClip(page, failId);
    await page.waitForSelector(`${INSPECTOR} [data-prop="length"]`);
    await waitForInspector(page);
    expect(await page.locator(styleChoice).count()).toBe(0);
    expect(await page.locator(FOLD).count()).toBe(0);
    await saveShot(page, 'inspector-fail');
  });

  it('is selected together with a card: the theme rows change the card alone', async () => {
    await clickClip(page, failId);
    await page.locator(`.tl-clip[data-clip="${cardId}"]`).click({ modifiers: ['Control'] });
    await page.waitForSelector(FOLD);
    await setThemeOpen(page, true);
    expect(await page.locator(styleChoice).count()).toBe(0);
    await typeColour(page, 'text', '#ff00aa');
    await undoNames(page, 'Theme text of');
    expect((await themeOf(cardId)).colours.text).toBe('#ff00aa');
    const { timeline } = (await savedProject(page)).project;
    const fail = clipsOf(timeline).find((clip) => clip.id === failId);
    expect(fail).not.toHaveProperty('theme');
    expect(pageErrors).toEqual([]);
  });
});
