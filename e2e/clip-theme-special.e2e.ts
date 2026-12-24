// End-to-end check of the inspector's Theme section for the clips the plain case does not cover, in
// a project made by hand: a card whose theme is based on no built-in theme (the section says
// Other, every row can be changed and none counts as edited, the reset is off, a style of one of
// the four sets leaves the theme alone, and Based on then takes a whole theme and the next style
// brings its set's), and a failure effect, which is not a style pack: its Classic style draws from
// no item, so every row but Based on is greyed out, and its Freeze style draws from the text, the
// Miss colour, the display and body fonts and the text shadow, so changing them changes the
// stamp and the accent's swatch is off with its reason.
import { BUILTIN_STYLES, BUILTIN_THEMES } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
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
import { saveShot } from './shots.ts';
import { clickClip } from './studio-elements.ts';
import { clickStyle } from './style-menu.ts';
import {
  FOLD,
  HEADING_RESET,
  HEADING_SWATCH,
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
/** The video time in the middle of the failure effect. */
let failMiddle = 0;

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
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
      const pair = pairOf(project.timeline, ctx, 'fail', null);
      project.timeline = pair.timeline;
      failId = pair.a.id;
      failMiddle = Math.round((pair.a.start + durationOf(pair.a) / 2) / FRAME_MS) * FRAME_MS;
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
  it('draws from no item in Classic: every row but Based on is greyed out, and the swatch is off', async () => {
    await clickClip(page, failId);
    await page.waitForSelector(FOLD);
    await setThemeOpen(page, false);
    const swatch = page.locator(HEADING_SWATCH);
    expect(await swatch.isDisabled()).toBe(true);
    expect(await page.getAttribute(`${INSPECTOR} [data-studio="theme-swatch"]`, 'data-tip')).toBe(
      'Theme accent · This clip’s style does not use it.',
    );
    // The tip shows on the pointer too: a disabled colour input does not take it from the swatch.
    await page.mouse.move(0, 0);
    await page.hover(`${INSPECTOR} [data-studio="theme-swatch"]`);
    await page.waitForFunction(
      () =>
        document.querySelector('.tooltip.is-open')?.textContent ===
        'Theme accent · This clip’s style does not use it.',
    );
    await setThemeOpen(page, true);
    const rows = await page.$$eval(`${INSPECTOR} .studio-row--theme`, (nodes) =>
      nodes.map((node) => ({
        prop: node.getAttribute('data-prop'),
        off: node.classList.contains('studio-row--theme-off'),
      })),
    );
    expect(rows.filter((entry) => !entry.off).map((entry) => entry.prop)).toEqual(['theme:base']);
    expect(await page.getAttribute(row('text'), 'data-tip')).toBe(
      'This clip’s style does not use it.',
    );
    await saveShot(page, 'theme-section-fail-classic');
  });

  it('draws the text, the Miss colour, the fonts, the outline and the shadow in Freeze, and changes the stamp', async () => {
    await chooseOption(page, 'clip-fail-style', 'freeze');
    // Freeze draws no accent: the heading's swatch, when folded, is off with the reason.
    await setThemeOpen(page, false);
    expect(await page.locator(HEADING_SWATCH).isDisabled()).toBe(true);
    expect(await page.getAttribute(`${INSPECTOR} [data-studio="theme-swatch"]`, 'data-tip')).toBe(
      'Theme accent · This clip’s style does not use it.',
    );
    await setThemeOpen(page, true);
    const open = async (item: string) =>
      expect(await page.getAttribute(row(item), 'class'), item).not.toContain(
        'studio-row--theme-off',
      );
    const closed = async (item: string) =>
      expect(await page.getAttribute(row(item), 'class'), item).toContain('studio-row--theme-off');
    for (const item of ['text', 'fonts.display', 'fonts.body', 'textOutline', 'textShadow']) {
      await open(item);
    }
    for (const item of ['accent', 'muted', 'surface', 'fonts.numbers', 'card.radius']) {
      await closed(item);
    }
    // The colour of the outline waits for a width.
    await closed('textOutlineColour');
    expect(
      await page.getAttribute(`${row('judgement.miss')} input`, 'disabled'),
      'the Miss colour',
    ).toBeNull();
    expect(await page.getAttribute(`${row('judgement.great')} input`, 'disabled')).not.toBeNull();
    await saveShot(page, 'theme-section-fail-freeze');
    const before = await previewHash(page, failMiddle);
    await page.locator(`${row('judgement.miss')} input`).fill('#00ff88');
    await undoNames(page, 'Miss colour of');
    const afterMiss = await previewHash(page, failMiddle);
    expect(afterMiss).not.toBe(before);
    const outline = `${row('textOutline')} [data-field="theme-textOutline"]`;
    await page.fill(outline, '8');
    await page.press(outline, 'Enter');
    await undoNames(page, 'Text outline of');
    await open('textOutlineColour');
    // The edge takes its colour from the surface, which the stamp does not read otherwise.
    await open('surface');
    expect(await previewHash(page, failMiddle), 'the stamp is ringed').not.toBe(afterMiss);
    const ringed = await previewHash(page, failMiddle);
    const shadow = `${row('textShadow')} [data-field="theme-textShadow"]`;
    await page.fill(shadow, '80');
    await page.press(shadow, 'Enter');
    await undoNames(page, 'Text shadow of');
    expect(await previewHash(page, failMiddle), 'the stamp casts a shadow').not.toBe(ringed);
    // The text colour is read by the line under the stamp, which only a play that failed has: the
    // synthetic play does not, so the picture stays, and the value is kept all the same.
    await typeColour(page, 'text', '#ff00aa');
    await undoNames(page, 'Theme text of');
    const theme = await themeOf(failId);
    expect(theme.colours.text).toBe('#ff00aa');
    expect(theme.colours.judgement.miss).toBe('#00ff88');
  });

  it('is greyed out again but for Based on when the style goes back to Classic, with the theme as it is', async () => {
    const theme = await themeOf(failId);
    await chooseOption(page, 'clip-fail-style', 'classic');
    expect(await themeOf(failId)).toEqual(theme);
    const rows = await page.$$eval(`${INSPECTOR} .studio-row--theme`, (nodes) =>
      nodes
        .filter((node) => !node.classList.contains('studio-row--theme-off'))
        .map((node) => node.getAttribute('data-prop')),
    );
    expect(rows).toEqual(['theme:base']);
  });
});
