// End-to-end check that the studio's inspector, dragged to its narrowest (248 px), follows the
// panel's width for every kind of selection: each clip of the time line (the three cards, the
// results and failure cards, the background, the gameplay clip, the HUD elements, the audio
// clips), several clips selected together, the project panel and the thumbnail's Properties. No
// element is wider than the panel, so the panel has no sideways scroll.
import { BUILTIN_STYLES } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import { contextFor, pairOf } from '../packages/web/test/clip-independence-pairs.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedTimeline } from './timeline-parts.ts';
import { clickClip } from './studio-elements.ts';
import { setInspectorWidth } from './theme-section.ts';

let app: PreviewApp;
let page: Page;

/** The smallest width the inspector can be dragged to. */
const NARROWEST = 248;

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
  // A play that is not failed has no failure effect: one is added, as a hand-made project has.
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
      project.timeline = pairOf(project.timeline, ctx, 'fail', null).timeline;
    },
  );
  await page.waitForSelector('[data-clip]');
}, 300_000);

afterAll(async () => {
  await app?.launched.close();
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

/** Drags the inspector to its narrowest and waits until it is marked narrow. */
async function narrowest(): Promise<void> {
  await setInspectorWidth(page, NARROWEST);
  await page.waitForSelector('.studio-insp[data-narrow]');
}

describe('the inspector at its narrowest width', () => {
  it('has no sideways overflow for any clip of the time line', async () => {
    const timeline = await savedTimeline(page);
    const ids = [...timeline.video, ...timeline.audio].flatMap((track) =>
      track.clips.map((clip) => clip.id),
    );
    // The fixture has every kind of clip the inspector shows: the cards, the results and failure
    // cards, the background, the gameplay clip, the HUD elements and the audio.
    const kinds = new Set(
      [...timeline.video, ...timeline.audio].flatMap((track) =>
        track.clips.map((clip) => clip.kind),
      ),
    );
    for (const kind of ['scene', 'background', 'playfield', 'fail', 'element', 'gameplayAudio']) {
      expect([...kinds], `a ${kind} clip in the project`).toContain(kind);
    }
    for (const id of ['player-card', 'beatmap-card', 'results']) expect(ids).toContain(id);
    // At its default width (300 px) the inspector is not narrow: its usual look stays.
    expect(Math.round((await page.locator('.studio-insp').boundingBox())!.width)).toBe(300);
    expect(await page.locator('.studio-insp[data-narrow]').count()).toBe(0);
    await narrowest();
    const wide: Record<string, unknown> = {};
    for (const id of ids) {
      await clickClip(page, id);
      // The rows the fix is for were on screen: the Player section's picture rows.
      if (id === 'player-card') {
        for (const field of ['avatar', 'cover']) {
          await page.waitForSelector(`[data-studio="player-none-${field}"]`);
        }
      }
      const found = await overflowOf('[data-studio="inspector"]');
      if (found.scroll > 0 || found.over.length > 0) wide[id] = found;
    }
    expect(wide).toEqual({});
  });

  it('has none for several clips selected together', async () => {
    await narrowest();
    await selectTogether(['player-card', 'beatmap-card']);
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
  });

  it('has none for the project panel', async () => {
    await narrowest();
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await waitForInspector(page);
    // The project panel is what is shown now: its Master summary is on screen.
    await page.waitForSelector('[data-studio="master-summary"]');
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
  });

  it('has none for the thumbnail’s Properties (its panel has a fixed width)', async () => {
    await setInspectorWidth(page, NARROWEST);
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] .thumb-props');
    expect(await overflowOf('.thumb-insp')).toEqual({ scroll: 0, over: [] });
  });
});
