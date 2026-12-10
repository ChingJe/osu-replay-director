// End-to-end check that the studio's inspector, dragged to its narrowest (248 px), follows the
// panel's width for every kind of selection: each clip of the time line (the three cards, the
// results and failure cards, the background, the gameplay clip, the HUD elements, the audio
// clips), several clips selected together, the project panel and the thumbnail's Properties. No
// element is wider than the panel, so the panel has no sideways scroll.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedTimeline } from './timeline-parts.ts';
import { clickClip } from './studio-elements.ts';
import { setInspectorWidth } from './theme-section.ts';
import { openThumbnailStudio } from './thumbnail-setup.ts';

let launched: LaunchedApp;
let page: Page;

/** The smallest width the inspector can be dragged to. */
const NARROWEST = 248;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openThumbnailStudio(launched);
  await page.waitForSelector('[data-clip]');
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/**
 * What of `panel` is wider than it: the panel's own sideways scroll, and the elements whose right
 * edge is past the panel's (the colour input of a swatch is larger than the swatch, which clips it).
 */
async function overflowOf(panel: string): Promise<{ scroll: number; over: string[] }> {
  return page.$eval(panel, (node) => {
    // The right edge of the part the content lives in: a vertical scrollbar takes the rest.
    const edge = node.getBoundingClientRect().left + node.clientLeft + node.clientWidth;
    return {
      scroll: node.scrollWidth - node.clientWidth,
      over: [...node.querySelectorAll('*')]
        .filter((child) => child.parentElement?.closest('.studio-swatch') == null)
        .filter((child) => child.getBoundingClientRect().width > 0)
        .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
        .slice(0, 6)
        .map((child) => {
          const row = child.closest('[data-prop]')?.getAttribute('data-prop');
          const name = child.getAttribute('data-field') ?? child.getAttribute('data-act');
          return `${child.tagName}.${child.className}|${row}|${name}|${child.textContent?.slice(0, 20)}|${Math.round(child.getBoundingClientRect().right - edge)}`;
        }),
    };
  });
}

/** Selects the clips `ids` together (Alt picks one clip; Control adds). */
async function selectTogether(ids: readonly string[]): Promise<void> {
  for (const id of ids) await clickClip(page, id);
  for (const [at, id] of ids.entries()) {
    await page
      .locator(`[data-clip="${id}"]`)
      .first()
      .click({ modifiers: at === 0 ? ['Alt'] : ['Control', 'Alt'] });
  }
  await waitForInspector(page);
}

describe('the inspector at its narrowest width', () => {
  it('has no sideways overflow for any clip of the time line', async () => {
    const timeline = await savedTimeline(page);
    const ids = [...timeline.video, ...timeline.audio].flatMap((track) =>
      track.clips.map((clip) => clip.id),
    );
    expect(ids.length).toBeGreaterThan(5);
    await setInspectorWidth(page, NARROWEST);
    const wide: Record<string, unknown> = {};
    for (const id of ids) {
      await clickClip(page, id);
      const found = await overflowOf('[data-studio="inspector"]');
      if (found.scroll > 0 || found.over.length > 0) wide[id] = found;
    }
    expect(wide).toEqual({});
  });

  it('has none for several clips selected together', async () => {
    await setInspectorWidth(page, NARROWEST);
    await selectTogether(['player-card', 'beatmap-card']);
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
  });

  it('has none for the project panel', async () => {
    await setInspectorWidth(page, NARROWEST);
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await waitForInspector(page);
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
  });

  it('has none for the thumbnail’s Properties', async () => {
    await setInspectorWidth(page, NARROWEST);
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] .thumb-props');
    // The thumbnail's panel is the inspector's place, so it is as wide as the border left it.
    expect(Math.round((await page.locator('.thumb-insp').boundingBox())!.width)).toBe(NARROWEST);
    expect(await overflowOf('.thumb-insp')).toEqual({ scroll: 0, over: [] });
  });
});
