// The inspector's Theme section, for one clip and for several.
import { BUILTIN_THEMES, CLASSIC_THEME } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { themeIdOfLook } from '../packages/core/src/theme/looks.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForInspector } from './inspector.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { previewHash } from './preview-rig.ts';
import { saveShot } from './shots.ts';
import { clickClip, openAutoStudio } from './studio-elements.ts';
import { clickStyle, setStylesOpen } from './style-menu.ts';
import {
  FOLD,
  HEADING_RESET,
  HEADING_SWATCH,
  INSPECTOR,
  OUTLINE_FOLD,
  SHADOW_FOLD,
  chooseOption,
  row,
  savedThemes,
  setInspectorWidth,
  setOutlineOpen,
  setShadowOpen,
  setThemeOpen,
  typeColour,
  undo,
  undoNames,
} from './theme-section.ts';
import { savedTimeline, selectClipAndShow } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
/** The id of a HUD element of the project. */
let elementId: string;

const PINK = '#ff5fa2';
const YELLOW = '#ffcc00';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  const timeline = await savedTimeline(page);
  elementId = timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'element')!.id;
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** Applies `edit` to the open studio as a user's control does; fails when it is refused. */
async function applyToStudio(edit: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), edit);
  if (refused !== null) throw new Error(`The edit was refused: ${refused}`);
}

/** Selects the clips `ids` together (Alt picks one clip; Control adds). */
async function selectTogether(ids: readonly string[]): Promise<void> {
  // Each clip is clicked once first: that opens the folder of the track it is on.
  for (const id of ids) await clickClip(page, id);
  for (const [at, id] of ids.entries()) {
    await page
      .locator(`[data-clip="${id}"]`)
      .first()
      .click({ modifiers: at === 0 ? ['Alt'] : ['Control', 'Alt'] });
  }
  await waitForInspector(page);
}

const themeOf = async (id: string) => (await savedThemes(page))[id]!;

/**
 * The picture of the tile `selector` (a canvas) once it is drawn: a tile is blank until the pack has
 * drawn it, and a blank one is the same as every other blank one.
 */
async function drawnPicture(selector: string): Promise<string> {
  await page.waitForSelector(selector);
  await page.waitForFunction((canvasSelector) => {
    const canvas = document.querySelector<HTMLCanvasElement>(canvasSelector);
    if (canvas === null) return false;
    const blank = document.createElement('canvas');
    blank.width = canvas.width;
    blank.height = canvas.height;
    return canvas.toDataURL() !== blank.toDataURL();
  }, selector);
  return page.$eval(selector, (node) => (node as HTMLCanvasElement).toDataURL());
}

const ACCENT_ROW = '[data-studio="inspector"] [data-prop="theme:accent"]';
const ACCENT_FIELD = `${ACCENT_ROW} [data-field="theme-accent"]`;
const GREEN = '#00ff00';

/** The accent of every clip that has a theme in the saved project, by clip id. */
function accentsOf(saved: SavedProject): Record<string, string> {
  const timeline = saved.project.timeline as unknown as {
    video: { clips: { id: string; theme?: { accent: string } }[] }[];
  };
  return Object.fromEntries(
    timeline.video
      .flatMap((track) => track.clips)
      .flatMap((clip) => (clip.theme === undefined ? [] : [[clip.id, clip.theme.accent]])),
  );
}

/** Waits until the saved project has accents as `check` says. */
function savedAccentsWhen(
  check: (accents: Record<string, string>) => boolean,
): Promise<SavedProject> {
  return savedProjectWhen(page, (saved) => check(accentsOf(saved)));
}

/** Types a colour in the text field of the Theme accent row and commits it. */
async function typeAccent(colour: string): Promise<void> {
  await page.fill(ACCENT_FIELD, colour);
  await page.press(ACCENT_FIELD, 'Enter');
}

describe('the accent of the Theme section', () => {
  const viewport = { width: 1600, height: 900 };
  let viewportBefore = { width: 0, height: 0 };
  let thumbnailBefore = '';

  const thumbnailAccent = (saved: SavedProject): string =>
    (saved.project.thumbnail as unknown as { theme: { accent: string } }).theme.accent;

  // The tests below start from the project as opened, and leave it, the folded heading and the
  // window size as they found them: the rest of the file starts from there.
  beforeAll(async () => {
    viewportBefore = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    thumbnailBefore = thumbnailAccent(await savedProject(page));
    await page.setViewportSize(viewport);
  });

  afterAll(async () => {
    // Undo until the clip has its accent back (the history holds the accent set above and, when it
    // is the same history, the thumbnail's), then put the thumbnail's accent back by hand if the
    // history did not.
    await selectClipAndShow(page, '[data-clip="player-card"]');
    const restored = (saved: SavedProject): boolean =>
      accentsOf(saved)['player-card'] === CLASSIC_THEME.accent;
    for (let presses = 0; presses < 3; presses += 1) {
      const now = await savedAccentsWhen(() => true);
      if (restored(now)) break;
      const was = JSON.stringify(now.project);
      await page.keyboard.press('Control+KeyZ');
      await savedProjectWhen(page, (saved) => JSON.stringify(saved.project) !== was);
    }
    expect(restored(await savedAccentsWhen(() => true))).toBe(true);
    if (thumbnailAccent(await savedProject(page)) !== thumbnailBefore) {
      await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
      await page.fill('[data-thumb="accent"]', thumbnailBefore);
      await savedProjectWhen(page, (saved) => thumbnailAccent(saved) === thumbnailBefore);
      await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
      await page.waitForSelector('.playback[data-workspace="video"]');
    }
    await setThemeOpen(page, false);
    await page.setViewportSize(viewportBefore);
  });

  describe('the Theme accent row of the inspector', () => {
    it('shows the accent of the clip selected and sets it for that clip alone', async () => {
      await selectClipAndShow(page, '[data-clip="player-card"]');
      await setThemeOpen(page, true);
      await page.waitForSelector(ACCENT_ROW);
      expect(await page.inputValue(ACCENT_FIELD)).toBe(CLASSIC_THEME.accent);
      expect(await page.getAttribute(ACCENT_ROW, 'data-mixed')).toBeNull();
      const before = await monitorHash();
      const untouched = accentsOf(await savedAccentsWhen(() => true));
      expect(new Set(Object.values(untouched))).toEqual(new Set([CLASSIC_THEME.accent]));
      await typeAccent(PINK);
      const saved = await savedAccentsWhen((accents) => accents['player-card'] === PINK);
      // No other clip changed: not the other cards, not an element, not the failure effect.
      expect(accentsOf(saved)).toEqual({ ...untouched, 'player-card': PINK });
      // The look of new cards is not a clip: it keeps its own accent.
      const scenes = saved.project.scenes as unknown as Record<
        string,
        { theme: { accent: string } }[]
      >;
      for (const looks of Object.values(scenes)) {
        for (const look of looks) expect(look.theme.accent).toBe(CLASSIC_THEME.accent);
      }
      // The monitor draws the card in the new colour.
      expect(await monitorHash()).not.toBe(before);
      expect(await page.inputValue(ACCENT_FIELD)).toBe(PINK);
      await saveShot(page, 'clip-accent-single');
    });

    it('reads Mixed for clips that differ, and a colour set goes to every selected clip', async () => {
      await selectClipAndShow(page, '[data-clip="player-card"]');
      // Alt picks the one clip (a click on a card selects what is linked to it too).
      await page.locator('[data-clip="player-card"]').click({ modifiers: ['Alt'] });
      await page.locator('[data-clip="beatmap-card"]').click({ modifiers: ['Control', 'Alt'] });
      await waitForInspector(page);
      await setThemeOpen(page, true);
      await page.waitForSelector(ACCENT_ROW);
      expect(await page.textContent('[data-studio="inspector"]')).toContain('2 items');
      expect(await page.getAttribute(ACCENT_ROW, 'data-mixed')).toBe('true');
      expect(await page.inputValue(ACCENT_FIELD)).toBe('');
      expect(await page.getAttribute(ACCENT_FIELD, 'placeholder')).toBe('Mixed');
      expect(await page.getAttribute(ACCENT_ROW, 'data-tip')).toBe(
        'The selected clips differ: setting a value sets it for all of them',
      );
      await saveShot(page, 'clip-accent-mixed');
      const before = accentsOf(await savedAccentsWhen(() => true));
      await typeAccent(GREEN);
      const saved = await savedAccentsWhen(
        (accents) => accents['player-card'] === GREEN && accents['beatmap-card'] === GREEN,
      );
      expect(accentsOf(saved)).toEqual({ ...before, 'player-card': GREEN, 'beatmap-card': GREEN });
      // Both are the same now: the row shows the colour.
      await page.waitForSelector(`${ACCENT_ROW}:not([data-mixed])`);
      expect(await page.inputValue(ACCENT_FIELD)).toBe(GREEN);
    });

    it('is one step of the history that gives both accents back', async () => {
      await page.keyboard.press('Control+KeyZ');
      const undone = await savedAccentsWhen(
        (accents) =>
          accents['player-card'] === PINK && accents['beatmap-card'] === CLASSIC_THEME.accent,
      );
      expect(accentsOf(undone)['results']).toBe(CLASSIC_THEME.accent);
    });
  });

  describe('the accent of the thumbnail', () => {
    it('is its own: setting it changes the thumbnail’s theme and nothing the video draws', async () => {
      await selectClipAndShow(page, '[data-clip="player-card"]');
      const video = await monitorHash();
      const before = accentsOf(await savedAccentsWhen(() => true));
      await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
      await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
      await page.fill('[data-thumb="accent"]', '#336699');
      const saved = await savedProjectWhen(
        page,
        (now) =>
          (now.project.thumbnail as unknown as { theme: { accent: string } }).theme.accent ===
          '#336699',
      );
      // The clips and the looks of new cards kept the accents they had.
      expect(accentsOf(saved)).toEqual(before);
      const scenes = saved.project.scenes as unknown as Record<
        string,
        { theme: { accent: string } }[]
      >;
      for (const looks of Object.values(scenes)) {
        for (const look of looks) expect(look.theme.accent).toBe(CLASSIC_THEME.accent);
      }
      expect(await page.textContent('.thumb-head')).not.toContain('shared with the video');
      // Back in the video, the monitor draws what it drew.
      await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
      await page.waitForSelector('.playback[data-workspace="video"]');
      expect(await monitorHash()).toBe(video);
    });
  });
});

describe('the heading of the Theme section', () => {
  it('is folded to one line by default, with the name of the theme and a swatch that sets the accent', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await page.waitForSelector(FOLD);
    expect(await page.getAttribute(FOLD, 'aria-expanded')).toBe('false');
    expect(await page.getAttribute(FOLD, 'aria-label')).toBe('Theme, based on Classic');
    expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Classic');
    // Only the heading: the swatch is the one control with a setting, and there is no row.
    expect(await page.locator(`${INSPECTOR} [data-prop^="theme:"]`).count()).toBe(1);
    expect(await page.locator(`${INSPECTOR} .studio-row--theme`).count()).toBe(0);
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(true);
    await saveShot(page, 'theme-section-folded');
  });

  it('writes a colour chosen with the swatch to this clip alone, in one step, and stays folded', async () => {
    const before = await monitorHash();
    const themes = await savedThemes(page);
    await page.locator(HEADING_SWATCH).fill(PINK);
    await undoNames(page, 'Theme accent of Results');
    const after = await savedThemes(page);
    expect(after.results!.accent).toBe(PINK);
    // No other clip changed.
    for (const [id, theme] of Object.entries(themes)) {
      if (id !== 'results') expect(after[id], id).toEqual(theme);
    }
    expect(await page.getAttribute(FOLD, 'aria-expanded')).toBe('false');
    expect(await monitorHash()).not.toBe(before);
    // Edited: the name is in the colour of an edited label, and says so.
    const name = page.locator(`${INSPECTOR} [data-studio="theme-name"]`);
    expect(await name.getAttribute('data-tip')).toBe('Based on Classic, edited');
    expect(await name.getAttribute('class')).toContain('is-edited');
    expect(await page.getAttribute(FOLD, 'aria-label')).toBe('Theme, based on Classic, edited');
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(false);
    // The reset in the heading puts the whole theme back, in one step.
    await page.click(HEADING_RESET);
    await undoNames(page, 'Reset theme of Results');
    expect((await themeOf('results')).accent).toBe(BUILTIN_THEMES.classic.accent);
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(true);
  });

  it('has the arrow, the swatch and the reset one after the other for the Tab key', async () => {
    await page.focus(FOLD);
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () => document.activeElement?.closest('[data-studio="theme-swatch"]') !== null,
      ),
    ).toBe(true);
    // The reset is off while nothing is edited, so the key goes on past it.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-studio'))).not.toBe(
      'theme-reset',
    );
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  });

  it('leaves the studio keys alone while the swatch has the focus', async () => {
    const state = () =>
      page.evaluate(() => ({
        playing: document.querySelector('.playback')?.getAttribute('data-state'),
        undo: document.querySelector('[data-studio="undo"]')?.getAttribute('data-tip'),
        tool: document.querySelector('[aria-pressed="true"][data-tool]')?.getAttribute('data-tool'),
      }));
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
    await page.focus(`${INSPECTOR} [data-studio="theme-swatch"] input`);
    const before = await state();
    for (const key of ['Space', 's', 'x', 'Delete']) await page.keyboard.press(key);
    expect(await state()).toEqual(before);
    expect(await page.locator(`[data-clip="results"]`).count()).toBeGreaterThan(0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  });

  it('opens with Based on and every item in three groups, and keeps the choice with the user’s folds', async () => {
    await setThemeOpen(page, true);
    const props = await page.$$eval(`${INSPECTOR} [data-prop^="theme:"]`, (nodes) =>
      nodes.map((node) => node.getAttribute('data-prop')),
    );
    expect(props.slice(0, 3)).toEqual(['theme:base', 'theme:accent', 'theme:text']);
    expect(props).toHaveLength(23);
    expect(await page.locator(`${INSPECTOR} .studio-sec--group`).allTextContents()).toEqual([
      'Colours',
      'Type',
      'Plates',
    ]);
    // Open, the name and the swatch are the rows `Based on` and `Theme accent`.
    expect(await page.locator(`${INSPECTOR} [data-studio="theme-name"]`).count()).toBe(0);
    expect(await page.locator(`${INSPECTOR} [data-studio="theme-swatch"]`).count()).toBe(0);
    await saveShot(page, 'theme-section-open');
    await setStylesOpen(page, false);
    // The state belongs to the user's settings: the thumbnail workspace's section is open too…
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await page.waitForSelector(`.thumb-insp [data-studio="fold-theme"][aria-expanded="true"]`);
    // … while its Style picker, folded in the Inspector, is open there.
    await page.waitForSelector(
      `[data-thumb="styles"] [data-studio="fold-style"][aria-expanded="true"]`,
    );
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
    // … and the project does not keep it.
    const saved = JSON.stringify((await savedProject(page)).project);
    expect(saved).not.toMatch(/styleFolds|fold-theme/);
  });

  it('is open again after the studio is left and opened again', async () => {
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await selectClipAndShow(page, '[data-clip="results"]');
    await page.waitForSelector(`${FOLD}[aria-expanded="true"]`);
    await page.waitForSelector(`${INSPECTOR} [data-studio="fold-style"][aria-expanded="false"]`);
    await setThemeOpen(page, false);
  });
});

describe('a card changed in its fonts and colours', () => {
  // The fold is left as it was found: folded.
  afterAll(async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
  });

  it('draws differently, and one undo for each change gives the picture back', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, true);
    const before = await monitorHash();
    const theme = await themeOf('results');
    await chooseOption(page, 'theme-fonts.numbers', 'outfit');
    await undoNames(page, 'Theme numbers of Results');
    expect((await themeOf('results')).fonts.numbers).toBe('outfit');
    await typeColour(page, 'text', YELLOW);
    await undoNames(page, 'Theme text of Results');
    expect((await themeOf('results')).colours.text).toBe(YELLOW);
    const changed = await monitorHash();
    expect(changed).not.toBe(before);
    await saveShot(page, 'theme-section-results');
    await undo(page);
    await undoNames(page, 'Theme numbers of Results');
    await undo(page);
    expect(await monitorHash()).toBe(before);
    expect(await themeOf('results')).toEqual(theme);
  });

  it('offers JetBrains Mono for a font and draws the card in it', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, true);
    const before = await monitorHash();
    const theme = await themeOf('results');
    await chooseOption(page, 'theme-fonts.numbers', 'jetbrains-mono');
    await undoNames(page, 'Theme numbers of Results');
    expect((await themeOf('results')).fonts.numbers).toBe('jetbrains-mono');
    expect(await monitorHash()).not.toBe(before);
    await saveShot(page, 'theme-section-results-jetbrains-mono');
    await undo(page);
    expect(await monitorHash()).toBe(before);
    expect(await themeOf('results')).toEqual(theme);
  });

  it('writes corners in whole pixels and a letter spacing to hundredths', async () => {
    const field = `${row('card.radius')} [data-field="theme-card.radius"]`;
    await page.fill(field, '22');
    await page.press(field, 'Enter');
    await undoNames(page, 'Card corners of Results');
    expect((await themeOf('results')).card.radius).toBe(22);
    const spacing = `${row('letterSpacing')} [data-field="theme-letterSpacing"]`;
    await page.fill(spacing, '0.137');
    await page.press(spacing, 'Enter');
    expect((await themeOf('results')).text.letterSpacing).toBe(0.14);
    await undo(page);
    await undo(page);
  });
});

describe('several clips selected together', () => {
  // The cards' themes and the fold are left as they were found: Classic, and folded.
  afterAll(async () => {
    await applyToStudio({
      op: 'setThemeBase',
      clips: ['player-card', 'beatmap-card'],
      base: 'classic',
    });
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
  });

  it('have one section; values that differ read Mixed; a value set goes to every clip in one step', async () => {
    // The cards and an element start from the same theme: make them differ.
    await applyToStudio({ op: 'setThemeBase', clips: ['beatmap-card'], base: 'block' });
    await applyToStudio({
      op: 'setThemeItem',
      clips: ['player-card'],
      item: 'text',
      value: '#aa0000',
    });
    const before = await savedThemes(page);
    await selectTogether(['player-card', 'beatmap-card', elementId]);
    expect(await page.textContent(INSPECTOR)).toContain('3 items');
    expect(await page.locator(`${INSPECTOR} [data-studio="theme-section"]`).count()).toBe(1);
    // Folded: the name says Mixed (in italics) and the swatch is the dashed, empty one.
    await setThemeOpen(page, false);
    expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Mixed');
    expect(await page.getAttribute(`${INSPECTOR} [data-studio="theme-name"]`, 'class')).toContain(
      'is-mixed',
    );
    expect(await page.getAttribute(FOLD, 'aria-label')).toMatch(/different themes/);
    expect(await page.getAttribute(`${INSPECTOR} [data-studio="theme-swatch"]`, 'class')).toContain(
      'studio-swatch--mixed',
    );
    await saveShot(page, 'theme-section-multi-folded');
    // Open: a colour is a dashed swatch and an empty field, a font and Based on say Mixed.
    await setThemeOpen(page, true);
    const text = row('text');
    expect(await page.getAttribute(text, 'data-mixed')).toBe('true');
    expect(await page.getAttribute(`${text} .studio-swatch`, 'class')).toContain(
      'studio-swatch--mixed',
    );
    expect(await page.inputValue(`${text} [data-field="theme-text"]`)).toBe('');
    expect(await page.getAttribute(`${text} [data-field="theme-text"]`, 'placeholder')).toBe(
      'Mixed',
    );
    expect(await page.textContent(`${row('base')} .select__btn .val`)).toBe('Mixed');
    expect(await page.textContent(`${row('fonts.numbers')} .select__btn .val`)).toBe('Mixed');
    await saveShot(page, 'theme-section-multi-open');
    await typeColour(page, 'text', '#00aa00');
    await undoNames(page, 'Theme text of 3 clips');
    const after = await savedThemes(page);
    for (const id of ['player-card', 'beatmap-card', elementId]) {
      expect(after[id]!.colours.text, id).toBe('#00aa00');
    }
    // The clips that were not selected are as they were.
    expect(after.results).toEqual(before.results);
    // One undo gives all three back.
    await undo(page);
    expect(await savedThemes(page)).toEqual(before);
  });

  it('take a whole built-in theme from Based on, and then only shadows of their own differ', async () => {
    await selectTogether(['player-card', 'beatmap-card', elementId]);
    await setThemeOpen(page, true);
    await chooseOption(page, 'theme-base', 'block');
    const after = await savedThemes(page);
    for (const id of ['player-card', 'beatmap-card', elementId]) {
      expect(after[id], id).toEqual(BUILTIN_THEMES.block);
    }
    // Each style still draws the shadow it wrote itself, and the three differ: the row says so.
    expect(
      await page.$$eval(`${INSPECTOR} [data-studio="theme-section"] [data-mixed]`, (rows) =>
        rows.map((node) => node.getAttribute('data-prop')),
      ),
    ).toEqual(['theme:textShadow']);
    expect(await page.textContent(`${row('base')} .select__btn .val`)).toBe('Block');
    const strengths = new Set<string>();
    for (const id of ['player-card', 'beatmap-card', elementId]) {
      await selectClipAndShow(page, `[data-clip="${id}"]`);
      await setThemeOpen(page, true);
      strengths.add(await page.locator(`${row('textShadow')} input`).inputValue());
    }
    expect(strengths.size).toBeGreaterThan(1);
    await undo(page);
  });

  it('unfolds Text outline into the groups of letters, sets one of them and puts it back', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, true);
    await setOutlineOpen(page, false);
    expect(await page.locator(row('textOutline.accent')).count()).toBe(0);
    const whole = `${row('textOutline')} input`;
    await page.fill(whole, '8');
    await page.press(whole, 'Enter');
    await undoNames(page, 'Text outline of Results');
    await setOutlineOpen(page, true);
    const accent = `${row('textOutline.accent')} input`;
    expect(await page.inputValue(accent)).toBe('8');
    const before = await monitorHash();
    await page.fill(accent, '2');
    await page.press(accent, 'Enter');
    await undoNames(page, 'Accent outline of Results');
    expect((await themeOf('results')).text.outlineGroups).toEqual({ accent: { width: 0.02 } });
    expect(await monitorHash()).not.toBe(before);
    await page
      .locator(row('textOutline.others'))
      .evaluate((node) => node.scrollIntoView({ block: 'end' }));
    await saveShot(page, 'theme-section-outline-groups');
    // Folded, the arrow and the tip of the row say which group was changed.
    await setOutlineOpen(page, false);
    expect(await page.getAttribute(OUTLINE_FOLD, 'class')).toContain('is-inside');
    expect(await page.getAttribute(row('textOutline'), 'data-tip')).toBe('Accent 2 %');
    await setOutlineOpen(page, true);
    const back = `${INSPECTOR} [data-studio="theme-reset-outline-accent"]`;
    await page.hover(row('textOutline.accent'));
    await page.click(back);
    await undoNames(page, 'Reset Accent outline of Results');
    expect((await themeOf('results')).text).not.toHaveProperty('outlineGroups');
    expect(await monitorHash()).toBe(before);
    await page.hover(row('textOutline'));
    await page.click(`${row('textOutline')} .studio-theme__back`);
    await undoNames(page, 'Reset Text outline of Results');
    expect((await themeOf('results')).text).not.toHaveProperty('outline');
    await setOutlineOpen(page, false);
  });

  it('unfolds Text shadow, sets one of its rows and puts it back, a blur drawing the same twice', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, true);
    await setShadowOpen(page, false);
    expect(await page.locator(row('shadowBlur')).count()).toBe(0);
    await setShadowOpen(page, true);
    expect(await page.getAttribute(row('shadowBlur'), 'class')).toContain('studio-row--theme-off');
    expect(await page.getAttribute(row('shadowBlur'), 'data-tip')).toBe(
      'Set Text shadow above first.',
    );
    const none = await monitorHash();
    const enter = async (item: string, value: string, step: string) => {
      const field = `${row(item)} [data-field="theme-${item}"]`;
      await page.fill(field, value);
      await page.press(field, 'Enter');
      await undoNames(page, `${step} of Results`);
    };
    await enter('textShadow', '60', 'Text shadow');
    expect((await themeOf('results')).text.shadowOpacity).toBe(0.6);
    for (const [item, shown] of [
      ['shadowDistance', '8'],
      ['shadowBlur', '15'],
      ['shadowAngle', '45'],
      ['shadowColour', '#000000'],
    ]) {
      expect(await page.inputValue(`${row(item!)} [data-field="theme-${item}"]`), item).toBe(shown);
    }
    await enter('shadowBlur', '30', 'Shadow blur');
    const blurred = await monitorHash();
    expect(blurred).not.toBe(none);
    // The letters are drawn anew for the other distance and again after the undo.
    await enter('shadowDistance', '20', 'Shadow distance');
    expect(await monitorHash()).not.toBe(blurred);
    await undo(page);
    await undoNames(page, 'Shadow blur of Results');
    expect(await monitorHash()).toBe(blurred);
    await page
      .locator(row('shadowColour'))
      .evaluate((node) => node.scrollIntoView({ block: 'end' }));
    await saveShot(page, 'theme-section-shadow-rows');
    await setShadowOpen(page, false);
    expect(await page.getAttribute(SHADOW_FOLD, 'class')).toContain('is-inside');
    expect(await page.getAttribute(row('textShadow'), 'data-tip')).toBe('Shadow blur 30 %');
    await page.hover(row('textShadow'));
    await page.click(`${row('textShadow')} .studio-theme__back`);
    await undoNames(page, 'Reset Text shadow of Results');
    const { text } = await themeOf('results');
    expect(text).not.toHaveProperty('shadowOpacity');
    expect(text).not.toHaveProperty('shadowBlur');
    expect(await monitorHash()).toBe(none);
  });

  it('put each clip back to its own theme from the reset of a row, in one step', async () => {
    // One clip based on Classic, one on Block, and the text edited in both.
    await applyToStudio({ op: 'setThemeBase', clips: ['player-card'], base: 'classic' });
    await applyToStudio({ op: 'setThemeBase', clips: ['beatmap-card'], base: 'block' });
    await applyToStudio({
      op: 'setThemeItem',
      clips: ['player-card', 'beatmap-card'],
      item: 'text',
      value: '#123456',
    });
    await selectTogether(['player-card', 'beatmap-card']);
    await setThemeOpen(page, true);
    await page.hover(row('text'));
    await page.click(`${row('text')} .studio-theme__back`);
    await undoNames(page, 'Reset Theme text of 2 clips');
    const themes = await savedThemes(page);
    expect(themes['player-card']!.colours.text).toBe(BUILTIN_THEMES.classic.colours.text);
    expect(themes['beatmap-card']!.colours.text).toBe(BUILTIN_THEMES.block.colours.text);
    await undo(page);
    await undoNames(page, 'Theme text of 2 clips');
  });
});

describe('the reset of an edited row', () => {
  // The fold is left as it was found: folded.
  afterAll(async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
  });

  it('is the label in the accent colour, a reset that shows on the pointer or the keyboard, and the value of the built-in theme', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, true);
    const text = row('text');
    const back = `${text} .studio-theme__back`;
    // Not edited: no reset, and the label has the colour of the others.
    expect(await page.locator(back).count()).toBe(0);
    const labelColour = (selector: string) =>
      page.$eval(`${selector} .studio-row__label`, (node) => getComputedStyle(node).color);
    const plain = await labelColour(text);
    await applyToStudio({ op: 'setThemeItem', clips: ['results'], item: 'text', value: '#123456' });
    await waitForInspector(page);
    await page.waitForSelector(back, { state: 'attached' });
    expect(await labelColour(text)).not.toBe(plain);
    // At rest it is invisible and the label is whole; the pointer on the row shows it over the label's end.
    const opacity = () => page.$eval(back, (node) => getComputedStyle(node).opacity);
    const labelBox = async () => (await page.locator(`${text} .studio-row__label`).boundingBox())!;
    // The row is brought into view first: the pointer would scroll it there, and the label would move with it.
    await page.locator(text).scrollIntoViewIfNeeded();
    const resting = await labelBox();
    await page.mouse.move(0, 0);
    expect(await opacity()).toBe('0');
    await page.hover(text);
    await page.waitForFunction(
      (selector) => getComputedStyle(document.querySelector(selector)!).opacity === '1',
      back,
    );
    expect(await labelBox()).toEqual(resting);
    expect(await page.getAttribute(back, 'data-tip')).toBe('Back to Classic’s');
    await saveShot(page, 'theme-section-edited-row');
    // The keyboard shows it too: Shift+Tab from the row's own control (its swatch) reaches the reset.
    await page.mouse.move(0, 0);
    await page.focus(`${text} .studio-swatch input`);
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.evaluate(() => document.activeElement?.classList.contains('studio-theme__back')),
    ).toBe(true);
    expect(await opacity()).toBe('1');
    await page.keyboard.press('Enter');
    await undoNames(page, 'Reset Theme text of Results');
    expect((await themeOf('results')).colours.text).toBe(BUILTIN_THEMES.classic.colours.text);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await page.locator(back).count()).toBe(0);
  });

  it('is in the heading for the whole theme, which is off while nothing is edited', async () => {
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(true);
    await applyToStudio({ op: 'setThemeItem', clips: ['results'], item: 'card.radius', value: 22 });
    await applyToStudio({ op: 'setThemeItem', clips: ['results'], item: 'text', value: '#654321' });
    await waitForInspector(page);
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(false);
    expect(await page.getAttribute(`${INSPECTOR} .studio-theme__reset`, 'data-tip')).toBe(
      'Reset the theme to Classic',
    );
    await page.click(HEADING_RESET);
    await undoNames(page, 'Reset theme of Results');
    expect(await themeOf('results')).toEqual(BUILTIN_THEMES.classic);
    expect(await page.locator(HEADING_RESET).isDisabled()).toBe(true);
  });
});

describe('choosing a style of a built-in look', () => {
  it('brings the set’s theme while the theme is unedited, and keeps an edited theme', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
    expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Classic');
    const classic = await themeOf('results');
    // The tile of Block shows the card in Block’s theme before it is chosen, as it is after.
    const tile = (style: string) => `${INSPECTOR} [data-style="builtin:results.${style}"] canvas`;
    await setStylesOpen(page, true);
    const unedited = await drawnPicture(tile('block'));
    await clickStyle(page, 'builtin:results.block');
    await undoNames(page, 'Style of Results');
    await waitForInspector(page);
    expect(await themeOf('results')).toEqual(BUILTIN_THEMES.block);
    expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Block');
    // The same picture, now with the style in use.
    expect(await drawnPicture(tile('block'))).toBe(unedited);
    await saveShot(page, 'theme-section-switch');
    // An edit keeps the theme through the next switch, and the tile of Hairline then draws in it.
    const hairlineUnedited = await drawnPicture(tile('hairline'));
    await setThemeOpen(page, true);
    await typeColour(page, 'text', YELLOW);
    await setThemeOpen(page, false);
    expect(await page.getAttribute(`${INSPECTOR} [data-studio="theme-name"]`, 'class')).toContain(
      'is-edited',
    );
    expect(await drawnPicture(tile('hairline'))).not.toBe(hairlineUnedited);
    await clickStyle(page, 'builtin:results.hairline');
    await undoNames(page, 'Style of Results');
    await waitForInspector(page);
    const kept = await themeOf('results');
    expect(kept.baseId).toBe('block');
    expect(kept.colours.text).toBe(YELLOW);
    expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Block');
    expect(
      (await savedTimeline(page)).video
        .flatMap((track) => track.clips)
        .find((clip) => clip.id === 'results' && clip.kind === 'scene'),
    ).toMatchObject({ styleId: 'builtin:results.hairline' });
    // One undo gives the style back, and the next the text; the theme was Block’s throughout.
    await undo(page);
    await undoNames(page, 'Theme text of Results');
    expect((await themeOf('results')).baseId).toBe('block');
    await undo(page);
    await undo(page);
    expect(await themeOf('results')).toEqual(classic);
  });

  it('draws the card as a card set up in that style and theme from the start', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    const frame = async (): Promise<string> => {
      await waitForInspector(page);
      await page.waitForFunction(
        () => window.__ordTestPreview?.snapshot().exact === true,
        undefined,
        { timeout: 30_000 },
      );
      return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
    };
    const pick = async (style: string): Promise<void> => {
      await clickStyle(page, `builtin:results.${style}`);
      await undoNames(page, 'Style of Results');
    };
    const classic = await themeOf('results');
    const arcFrame = await frame();
    // An unedited card changes to Block: the frame is the one of a card that was set to the Block
    // theme first and then given the Block style.
    await pick('block');
    const switched = await frame();
    expect(switched).not.toBe(arcFrame);
    await pick('arc');
    await applyToStudio({ op: 'setThemeBase', clips: ['results'], base: 'block' });
    await pick('block');
    expect(await frame()).toBe(switched);
    // An edited Block theme goes with the card on to Hairline.
    await applyToStudio({ op: 'setThemeItem', clips: ['results'], item: 'text', value: YELLOW });
    await pick('hairline');
    const carried = await frame();
    expect(carried).not.toBe(switched);
    // The same card set up the other way round: Hairline's own card first, then the theme.
    await pick('arc');
    await applyToStudio({ op: 'setThemeBase', clips: ['results'], base: 'classic' });
    await pick('hairline');
    await applyToStudio({ op: 'setThemeBase', clips: ['results'], base: 'block' });
    await applyToStudio({ op: 'setThemeItem', clips: ['results'], item: 'text', value: YELLOW });
    expect(await frame()).toBe(carried);
    // The card is left as it was found.
    await pick('arc');
    await applyToStudio({ op: 'setThemeBase', clips: ['results'], base: 'classic' });
    expect(await themeOf('results')).toEqual(classic);
  });
});

describe.each(['riso', 'visor', 'facet'] as const)('two elements in the %s look', (look) => {
  const hitErrors = async (): Promise<{ id: string; options: unknown }[]> =>
    (await savedTimeline(page)).video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element' && clip.type === 'hitError') as never;
  const trackIds = async (): Promise<string[]> =>
    (await savedTimeline(page)).video.map((track) => track.id);
  let known = new Set<string>();
  let knownTracks = new Set<string>();

  beforeAll(async () => {
    known = new Set((await hitErrors()).map((clip) => clip.id));
    knownTracks = new Set(await trackIds());
  });

  // Puts the project back by value, so that a test that fails half way leaves nothing behind: the
  // hit error elements it added are removed (with their tracks when the tracks are new) and the
  // fold is closed.
  afterAll(async () => {
    const timeline = await savedTimeline(page);
    const added = timeline.video.flatMap((track) =>
      track.clips
        .filter(
          (clip) => clip.kind === 'element' && clip.type === 'hitError' && !known.has(clip.id),
        )
        .map((clip) => ({
          clip: clip.id,
          track: track.id,
        })),
    );
    for (const track of new Set(added.map((one) => one.track))) {
      if (!knownTracks.has(track)) await applyToStudio({ op: 'removeTrack', track });
    }
    const left = added.filter((one) => knownTracks.has(one.track)).map((one) => one.clip);
    if (left.length > 0) await applyToStudio({ op: 'delete', clips: left, alone: false });
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
  });

  it('stay apart: a style option and a theme colour set on one are not set on the other', async () => {
    await applyToStudio({ op: 'addElement', type: 'hitError', at: 0 });
    await applyToStudio({ op: 'addElement', type: 'hitError', at: 0 });
    const [first, second] = (await hitErrors()).filter((clip) => !known.has(clip.id));
    expect(first && second).toBeTruthy();
    await applyToStudio({
      op: 'setLook',
      clips: [first!.id, second!.id],
      styleId: `builtin:hitError.${look}`,
    });
    const before = (await hitErrors()).find((clip) => clip.id === second!.id);
    // The new element's track may be in a collapsed group; clickClip expands the groups until the
    // clip is on the timeline, then selects it and waits for its inspector.
    await clickClip(page, first!.id);
    const panel = `${INSPECTOR} [data-prop="option:panel"] [role="switch"]`;
    await page.waitForSelector(panel);
    expect(await page.getAttribute(panel, 'aria-checked')).toBe('true');
    await page.click(panel);
    await undoNames(page, 'Option of Hit error');
    const after = await hitErrors();
    expect(after.find((clip) => clip.id === first!.id)!.options).toMatchObject({ panel: false });
    expect(after.find((clip) => clip.id === second!.id)).toEqual(before);
    expect(after.find((clip) => clip.id === second!.id)!.options).toMatchObject({ panel: true });
    // A theme colour set on the first leaves the second as it is.
    const secondBefore = after.find((clip) => clip.id === second!.id);
    const themesBefore = await savedThemes(page);
    // Both sides of the comparison below are the look's theme: two missing themes would be equal.
    expect(themesBefore[second!.id]).toEqual(BUILTIN_THEMES[themeIdOfLook(look)]);
    await applyToStudio({ op: 'setThemeItem', clips: [first!.id], item: 'text', value: YELLOW });
    const themes = await savedThemes(page);
    expect(themes[first!.id]!.colours.text).toBe(YELLOW);
    expect(themes[second!.id]).toEqual(BUILTIN_THEMES[themeIdOfLook(look)]);
    expect((await hitErrors()).find((clip) => clip.id === second!.id)).toEqual(secondBefore);
  });
});

describe.each(['riso', 'visor', 'facet'] as const)('two cards in the %s look', (look) => {
  const cards = ['player-card', 'beatmap-card'];
  const found: Record<string, string> = {};

  beforeAll(async () => {
    for (const clip of (await savedTimeline(page)).video.flatMap((track) => track.clips)) {
      if (cards.includes(clip.id) && clip.kind === 'scene') found[clip.id] = clip.styleId;
    }
  });

  // Puts the cards back by value (the style they had and the Classic theme) and folds the section,
  // so that a test that fails half way leaves nothing behind.
  afterAll(async () => {
    for (const id of cards) {
      await applyToStudio({ op: 'setLook', clips: [id], styleId: found[id]! });
    }
    await applyToStudio({ op: 'setThemeBase', clips: cards, base: 'classic' });
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
  });

  it('stay apart: the style and the colours of one are not those of the other', async () => {
    const clipOf = async (id: string): Promise<unknown> =>
      (await savedTimeline(page)).video
        .flatMap((track) => track.clips)
        .find((clip) => clip.id === id);
    const pick = async (id: string, style: string): Promise<void> => {
      await selectClipAndShow(page, `[data-clip="${id}"]`);
      await clickStyle(page, style);
      await undoNames(
        page,
        id === 'player-card' ? 'Style of Player card' : 'Style of Beatmap card',
      );
      await waitForInspector(page);
    };
    // The test starts from unedited themes.
    await applyToStudio({
      op: 'setThemeBase',
      clips: ['player-card', 'beatmap-card'],
      base: 'classic',
    });
    await pick('player-card', `builtin:playerCard.${look}`);
    await pick('beatmap-card', `builtin:beatmapCard.${look}`);
    expect((await savedThemes(page))['player-card']).toEqual(BUILTIN_THEMES[themeIdOfLook(look)]);
    expect((await savedThemes(page))['beatmap-card']).toEqual(BUILTIN_THEMES[themeIdOfLook(look)]);
    const beatmap = await clipOf('beatmap-card');
    const results = await clipOf('results');
    // The player card's text colour is changed in the Theme section.
    await selectClipAndShow(page, '[data-clip="player-card"]');
    await setThemeOpen(page, true);
    await typeColour(page, 'text', YELLOW);
    await undoNames(page, 'Theme text of Player card');
    const themes = await savedThemes(page);
    expect(themes['player-card']!.colours.text).toBe(YELLOW);
    expect(await clipOf('beatmap-card')).toEqual(beatmap);
    expect(await clipOf('results')).toEqual(results);
    expect(themes['beatmap-card']).toEqual(BUILTIN_THEMES[themeIdOfLook(look)]);
  });
});

describe('the two themes of Riso', () => {
  const cards = ['player-card', 'beatmap-card'];
  const found: Record<string, string> = {};

  const sceneOf = async (id: string) =>
    (await savedTimeline(page)).video
      .flatMap((track) => track.clips)
      .flatMap((clip) => (clip.kind === 'scene' && clip.id === id ? [clip] : []))[0]!;

  beforeAll(async () => {
    for (const id of cards) found[id] = (await sceneOf(id)).styleId;
  });

  afterAll(async () => {
    for (const id of cards) {
      await applyToStudio({ op: 'setLook', clips: [id], styleId: found[id]! });
    }
    await applyToStudio({ op: 'setThemeBase', clips: cards, base: 'classic' });
    await selectClipAndShow(page, '[data-clip="results"]');
    await setThemeOpen(page, false);
  });

  it('are chosen per card: Riso cream on one leaves the picture of the other as it was', async () => {
    await applyToStudio({ op: 'setThemeBase', clips: cards, base: 'classic' });
    await applyToStudio({
      op: 'setLook',
      clips: ['player-card'],
      styleId: 'builtin:playerCard.riso',
    });
    await applyToStudio({
      op: 'setLook',
      clips: ['beatmap-card'],
      styleId: 'builtin:beatmapCard.riso',
    });
    const middle = async (id: string): Promise<number> => {
      const clip = await sceneOf(id);
      return clip.start + clip.duration / 2;
    };
    const at = { player: await middle('player-card'), beatmap: await middle('beatmap-card') };
    const player = await previewHash(page, at.player);
    const beatmap = await previewHash(page, at.beatmap);
    await selectClipAndShow(page, '[data-clip="player-card"]');
    await setThemeOpen(page, true);
    await chooseOption(page, 'theme-base', 'riso');
    const themes = await savedThemes(page);
    expect(themes['player-card']).toEqual(BUILTIN_THEMES.riso);
    expect(themes['beatmap-card']).toEqual(BUILTIN_THEMES['riso-2']);
    expect(await previewHash(page, at.player)).not.toBe(player);
    expect(await previewHash(page, at.beatmap)).toBe(beatmap);
  });
});

/** A picture of the inspector alone, a little wider so that a tip beside it shows; its width is checked. */
async function inspectorShot(name: string, width: number): Promise<void> {
  const box = (await page.locator(INSPECTOR).boundingBox())!;
  expect(Math.abs(box.width - width), `the panel is ${box.width} px wide`).toBeLessThanOrEqual(1);
  await saveShot(page, name, {
    clip: { x: box.x - 24, y: box.y, width: box.width + 24, height: box.height },
  });
}

describe('the section in an inspector 248 and 320 px wide', () => {
  // Each test sets up the clips and the width it needs; this leaves the project, the inspector and
  // the fold as the next describe expects them.
  afterAll(async () => {
    await applyToStudio({
      op: 'setThemeBase',
      clips: ['results', 'player-card', 'beatmap-card'],
      base: 'classic',
    });
    await selectClipAndShow(page, '[data-clip="results"]');
    await setInspectorWidth(page, 300);
    await setThemeOpen(page, false);
  });

  for (const width of [248, 320]) {
    it(`fits at ${width} px, folded and open`, async () => {
      await setInspectorWidth(page, width);
      await applyToStudio({ op: 'setThemeBase', clips: ['results'], base: 'director' });
      await selectClipAndShow(page, '[data-clip="results"]');
      await setThemeOpen(page, false);
      const panel = (await page.locator(INSPECTOR).boundingBox())!;
      const within = async (selector: string) => {
        const box = (await page.locator(selector).first().boundingBox())!;
        expect(box.x, selector).toBeGreaterThanOrEqual(panel.x - 0.5);
        expect(box.x + box.width, selector).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
      };
      // Folded: the whole line is in the panel, `Showcase` is not cut.
      for (const part of [
        FOLD,
        `${INSPECTOR} [data-studio="theme-name"]`,
        `${INSPECTOR} [data-studio="theme-swatch"]`,
        `${INSPECTOR} [data-studio="theme-reset"]`,
      ]) {
        await within(part);
      }
      expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Showcase');
      expect(
        await page.$eval(
          `${INSPECTOR} [data-studio="theme-name"]`,
          (node) => node.scrollWidth <= node.clientWidth,
        ),
      ).toBe(true);
      await inspectorShot(`theme-panel-folded-${width}`, width);
      await setThemeOpen(page, true);
      await setOutlineOpen(page, true);
      await setShadowOpen(page, true);
      // The arrows hang in the panel's margin.
      await within(`${OUTLINE_FOLD} .icon`);
      await within(`${SHADOW_FOLD} .icon`);
      // The names of the five shadow rows are written whole beside their controls.
      const clear = async (items: readonly string[]) => {
        for (const item of items) {
          const gap = await page.$eval(row(item), (node) => {
            const words = document.createRange();
            words.selectNodeContents(node.querySelector('.studio-row__label')!);
            return (
              node.children[1]!.getBoundingClientRect().left - words.getBoundingClientRect().right
            );
          });
          expect(gap, item).toBeGreaterThanOrEqual(0);
        }
      };
      await clear(['textShadow', 'shadowDistance', 'shadowBlur', 'shadowAngle', 'shadowColour']);
      await setShadowOpen(page, false);
      await clear(['textShadow']);
      await setShadowOpen(page, true);
      // Open: every control is in the panel, there is no sideways scroll, a hex colour shows whole.
      const controls = await page.$$eval(
        `${INSPECTOR} [data-studio="theme-section"] input, ${INSPECTOR} [data-studio="theme-section"] .select__btn, ${INSPECTOR} [data-studio="theme-section"] [role="switch"]`,
        (nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            return {
              left: box.left,
              right: box.right,
              what: node.getAttribute('aria-label') ?? '',
            };
          }),
      );
      expect(controls.length).toBeGreaterThan(20);
      for (const control of controls) {
        expect(control.left, control.what).toBeGreaterThanOrEqual(panel.x - 0.5);
        expect(control.right, control.what).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
      }
      // The Theme section keeps to the panel (another part of the panel may be wider at 248 px).
      const wide = await page.$eval(`${INSPECTOR} [data-studio="theme-section"]`, (node) => {
        const edge = node.getBoundingClientRect().right;
        return {
          scroll: node.scrollWidth - node.clientWidth,
          over: [...node.querySelectorAll('*')]
            // The colour input of a swatch is larger than the swatch, which clips it.
            .filter((child) => child.parentElement?.closest('.studio-swatch') == null)
            .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
            .slice(0, 6)
            .map(
              (child) =>
                `${child.tagName}|${child.getAttribute('aria-label')}|${child.getAttribute('type')}|${Math.round(child.getBoundingClientRect().right - edge)}`,
            ),
        };
      });
      expect(wide, 'no sideways scroll').toEqual({ scroll: 0, over: [] });
      expect(
        await page.$eval(
          `${row('text')} [data-field="theme-text"]`,
          (node) =>
            (node as HTMLInputElement).scrollWidth <= (node as HTMLInputElement).clientWidth,
        ),
        'the colour is shown whole',
      ).toBe(true);
      // The four judgement swatches are all in the panel.
      for (const colour of ['great', 'ok', 'meh', 'miss']) {
        await within(row(`judgement.${colour}`));
      }
      // The label of a row is not cut by the reset, which is not there at rest.
      for (const label of await page.$$eval(`${INSPECTOR} .studio-row--theme`, (rows) =>
        rows.map((node) => {
          // The text, which may run out of the label's box.
          const range = document.createRange();
          range.selectNodeContents(node.querySelector('.studio-row__label')!);
          const text = range.getBoundingClientRect();
          const control = node.children[1]!.getBoundingClientRect();
          return { right: text.right, left: control.left };
        }),
      )) {
        // The longest label (`Theme numbers`, 98 px) runs into the 8 px gap and no further.
        expect(label.right).toBeLessThanOrEqual(label.left + 1);
      }
      await page.mouse.move(0, 0);
      await page.hover(row('surfaceAlpha'));
      await page.waitForSelector('[data-tip]');
      await inspectorShot(`theme-panel-open-${width}`, width);
      await setOutlineOpen(page, false);
      await setShadowOpen(page, false);
    });
  }

  it('shows several clips with differing themes as Mixed at both widths', async () => {
    await applyToStudio({ op: 'setThemeBase', clips: ['beatmap-card'], base: 'block' });
    await selectTogether(['player-card', 'beatmap-card']);
    for (const width of [248, 320]) {
      await setInspectorWidth(page, width);
      await setThemeOpen(page, false);
      await inspectorShot(`theme-panel-multi-folded-${width}`, width);
      expect(await page.textContent(`${INSPECTOR} [data-studio="theme-name"]`)).toBe('Mixed');
      await setThemeOpen(page, true);
      await inspectorShot(`theme-panel-multi-open-${width}`, width);
    }
    await setInspectorWidth(page, 300);
  });

  it('shows a greyed row with its tip at both widths', async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    for (const width of [248, 320]) {
      await setInspectorWidth(page, width);
      await waitForInspector(page);
      // The card's style does not draw `Theme muted` (or something else): find a greyed row.
      const off = page.locator(`${INSPECTOR} .studio-row--theme-off`).first();
      expect(await off.count()).toBeGreaterThan(0);
      const tip = await off.getAttribute('data-tip');
      expect(tip).toBe('This clip’s style does not use it.');
      // The pointer comes from outside: a tip shows when it arrives on the row.
      // Scrolled into view first: a scroll hides a tip, and hovering would scroll it there.
      await off.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await off.hover();
      await page.waitForSelector('.tooltip.is-open');
      await page.waitForFunction(
        (text) =>
          [...document.querySelectorAll('.tooltip, [role="tooltip"]')].some(
            (node) => node.textContent === text,
          ),
        tip,
      );
      await inspectorShot(`theme-panel-greyed-${width}`, width);
    }
    await setInspectorWidth(page, 300);
  });
});
