// End-to-end check of dragging transitions onto the timeline: the Transitions tab, the drop zones
// that show while one is dragged (a cut in three thirds), the preview of the window under the
// pointer, dropping on a cut's thirds and on a clip's start and end, replacing one, one undo step
// per drop, and changing a length by dragging the edge of its block (snapping, the frame grid and
// the longest it can be).
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { until } from '../test-support/timing.ts';
import { waitForInspector } from './inspector.ts';
import { settledBox, stillBox } from './layout.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, trackOf } from './saved.ts';
import { saveShot } from './shots.ts';
import { savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const lane = (id: string) => page.locator(`.tl-lane[data-lane="${id}"]`);
const zone = (track: string, edge: string) => lane(track).locator(`.tl-zone[data-zone="${edge}"]`);

/** Opens the studio on a fresh project and zooms in so that a second is wide enough to aim at. */
async function openFresh(
  change: (timeline: EditTimeline) => void = () => undefined,
): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => change(project.timeline),
  );
  await page.waitForSelector('.tl-transition');
  for (let i = 0; i < 14 && (await pxPerMs()) < 0.05; i += 1) {
    await page.click('[data-studio="zoom-in"]');
  }
}

async function pxPerMs(): Promise<number> {
  return Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
}

/**
 * The centre of `target`'s box, after bringing it into view; a target on the timeline is also
 * scrolled clear of the sticky track headers (which lie over the lanes' left end).
 */
async function centre(target: Locator): Promise<{ x: number; y: number }> {
  let box = await settledBox(target);
  const scroller = page.locator('[data-studio="timeline-scroll"]');
  if (await target.evaluate((node) => node.closest('[data-studio="timeline-scroll"]') !== null)) {
    const clear = (await stillBox(scroller)).x + 232 + 8;
    if (box.x < clear) {
      await scroller.evaluate((node, by) => {
        node.scrollLeft -= by;
      }, clear - box.x);
      box = await settledBox(target);
    }
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Takes the row of `kind` in the Transitions tab and moves over the timeline: the zones show. */
async function startDrag(kind: 'crossDissolve' | 'dipToBlack'): Promise<void> {
  await page.click('button[data-tab="transitions"]');
  const from = await centre(page.locator(`[data-transition-row="${kind}"]`));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const scroll = await stillBox(page.locator('[data-studio="timeline-scroll"]'));
  const cards = await stillBox(lane('cards'));
  await page.mouse.move(scroll.x + scroll.width / 2, cards.y + cards.height / 2, { steps: 12 });
  await page.waitForSelector('.tl-zone');
}

/** Lets go of the drag in the cards lane's far right, where no zone is: nothing is dropped. */
async function dropNowhere(): Promise<void> {
  const scroll = await stillBox(page.locator('[data-studio="timeline-scroll"]'));
  const cards = await stillBox(lane('cards'));
  await page.mouse.move(scroll.x + scroll.width - 30, cards.y + cards.height / 2, { steps: 8 });
  expect(await page.locator('.tl-zone [data-on="true"]').count()).toBe(0);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.tl-zone') === null);
}

/** Moves over `part` of a zone, until it is lit and the preview is drawn. */
async function hoverPart(part: Locator): Promise<{ x: number; y: number }> {
  const at = await centre(part);
  await page.mouse.move(at.x, at.y, { steps: 8 });
  // The zones are drawn on the first drag event and the next one finds them. A redraw of the
  // timeline can wipe a lit zone or its preview, and a browser's repeated drag events would draw
  // them again; the synthetic pointer sends none while it is still. So when either is missing the
  // pointer leaves the part and comes back, which runs the drop handling again.
  await until(
    async () => {
      const lit = await page.locator('.tl-zone [data-on="true"]').count();
      const drawn = await page.locator('.tl-transition[data-preview]').count();
      if (lit > 0 && drawn > 0) return true;
      await page.mouse.move(at.x, Math.max(1, at.y - 200));
      await page.mouse.move(at.x, at.y, { steps: 4 });
      return false;
    },
    { timeoutMs: 30_000, what: 'A zone lit under the drag, with its preview drawn' },
  );
  return at;
}

const cardTransitions = async () => trackOf(await savedTimelineNow(), 'cards').transitions;
async function savedTimelineNow(): Promise<EditTimeline> {
  return (await savedProject(page)).project.timeline;
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

// A test that fails with a drag in hand must not leave it there: the next test opens the studio
// again, which a held pointer and the drag's zones would stop.
afterEach(async () => {
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.tl-zone') === null, undefined, {
    timeout: 5000,
  });
});

describe('the Transitions tab', () => {
  it('has a row for each transition, to drag only', async () => {
    await openFresh();
    await page.click('button[data-tab="transitions"]');
    const rows = await page.locator('[data-transition-row]').evaluateAll((nodes) =>
      nodes.map((node) => ({
        kind: (node as HTMLElement).dataset.transitionRow,
        draggable: (node as HTMLElement).draggable,
        text: node.textContent ?? '',
      })),
    );
    expect(rows.map((row) => [row.kind, row.draggable])).toEqual([
      ['crossDissolve', true],
      ['dipToBlack', true],
    ]);
    expect(rows[0]!.text).toContain('Cross Dissolve');
    expect(rows[0]!.text).toContain('1.00 s');
    expect(rows[1]!.text).toContain('Dip to Black');
    // No button: a press adds nothing.
    expect(await page.locator('[data-transition-row] button').count()).toBe(0);
    await saveShot(page, 'transitions-tab');
  }, 300_000);
});

describe('dropping a transition', () => {
  it('shows the places on every unlocked video track, and none while nothing is dragged', async () => {
    await openFresh();
    expect(await page.locator('.tl-zone').count()).toBe(0);
    await startDrag('crossDissolve');
    // The cards track: a free start and end only where nothing touches (each already has one),
    // and the cut between the player card and the beatmap card.
    expect(await zone('cards', 'start').count()).toBe(2);
    expect(await zone('cards', 'end').count()).toBe(2);
    expect(await zone('cards', 'join').count()).toBe(1);
    expect(await zone('cards', 'join').locator('[data-zone-part]').count()).toBe(3);
    expect(await zone('playfield', 'start').count()).toBe(1);
    expect(await zone('playfield', 'end').count()).toBe(1);
    // A place that has a transition says so.
    expect(await zone('cards', 'start').first().getAttribute('data-zone-taken')).toBe('dipToBlack');
    // No audio track has any.
    expect(await page.locator('.tl-lane[data-lane-kind="audio"] .tl-zone').count()).toBe(0);
    await saveShot(page, 'transitions-zones');
    // Letting go away from the zones adds nothing, and the zones go.
    await dropNowhere();
    expect(await cardTransitions()).toHaveLength(4);
  }, 300_000);

  it('draws the lit place and its window again when the timeline is redrawn under a still pointer', async () => {
    await openFresh();
    await startDrag('crossDissolve');
    const join = zone('cards', 'join');
    await hoverPart(join.locator('[data-align="center"]'));
    // Zooming (a click sent to the button, the pointer stays where it is) draws every lane again, with new zones.
    const before = await pxPerMs();
    await page.dispatchEvent('[data-studio="zoom-in"]', 'click');
    await until(async () => (await pxPerMs()) > before, { timeoutMs: 10_000, what: 'zoomed in' });
    await page.waitForFunction(
      () =>
        document.querySelector('.tl-zone [data-on="true"]') !== null &&
        document.querySelector('.tl-lane[data-lane="cards"] .tl-transition[data-preview]') !== null,
      undefined,
      { timeout: 10_000 },
    );
    await dropNowhere();
  }, 300_000);

  it('hovers the thirds of a cut and previews the window of each', async () => {
    await openFresh();
    await startDrag('crossDissolve');
    const join = zone('cards', 'join');
    const px = await pxPerMs();
    const cut = await centre(join);
    const window = async () =>
      await stillBox(lane('cards').locator('.tl-transition[data-preview]'));
    const label = () => page.locator('.tl-droplabel').textContent();
    for (const align of ['end', 'center', 'start'] as const) {
      await hoverPart(join.locator(`[data-align="${align}"]`));
      const box = await window();
      expect(box.width).toBeGreaterThan(900 * px);
      expect(box.width).toBeLessThan(1100 * px);
      const at =
        align === 'end' ? box.x + box.width : align === 'start' ? box.x : box.x + box.width / 2;
      expect(Math.abs(at - cut.x)).toBeLessThan(2);
      expect(await label()).toMatch(
        new RegExp(`Cross Dissolve → cut in .* · ${align} at cut`, 'i'),
      );
      await saveShot(page, `transitions-hover-${align}`);
    }
    await dropNowhere();
  }, 300_000);

  it('puts a transition on each third of a cut, one undo step each, and selects it', async () => {
    await openFresh();
    for (const align of ['end', 'center', 'start'] as const) {
      await startDrag('crossDissolve');
      await hoverPart(zone('cards', 'join').locator(`[data-align="${align}"]`));
      await page.mouse.up();
      const timeline = await savedWhen(page, (line) =>
        trackOf(line, 'cards').transitions.some((t) => t.at.edge === 'join'),
      );
      const added = trackOf(timeline, 'cards').transitions.find((t) => t.at.edge === 'join')!;
      expect(added).toMatchObject({ kind: 'crossDissolve', durationMs: 1000 });
      expect(added.at).toMatchObject({
        edge: 'join',
        left: 'player-card',
        right: 'beatmap-card',
        align,
      });
      expect(trackOf(timeline, 'cards').transitions).toHaveLength(5);
      // It is selected: the Inspector shows it.
      await waitForInspector(page, 'transition');
      await page.waitForSelector('[data-select="transition-kind"]');
      expect(await page.locator('[data-studio="inspector"] .studio-insp__kind').textContent()).toBe(
        'Cross Dissolve',
      );
      // One undo step takes it away.
      await page.keyboard.press('Control+z');
      await savedWhen(page, (line) => trackOf(line, 'cards').transitions.length === 4);
    }
  }, 600_000);

  it('puts a transition on a clip’s start and end, in place of the ones the play has', async () => {
    await openFresh();
    const playfield = (line: EditTimeline) =>
      trackOf(line, 'playfield').transitions.map((t) => [t.kind, t.at.edge, t.durationMs]);
    // A new project's play fades with the cards: a dissolve on the start and on the end.
    expect(playfield(await savedTimelineNow())).toEqual([
      ['crossDissolve', 'start', 500],
      ['crossDissolve', 'end', 500],
    ]);
    await startDrag('dipToBlack');
    await hoverPart(zone('playfield', 'start').locator('[data-zone-part]'));
    await page.mouse.up();
    await savedWhen(
      page,
      (line) => trackOf(line, 'playfield').transitions[0]!.kind === 'dipToBlack',
    );
    await startDrag('dipToBlack');
    await hoverPart(zone('playfield', 'end').locator('[data-zone-part]'));
    await page.mouse.up();
    const timeline = await savedWhen(
      page,
      (line) => trackOf(line, 'playfield').transitions[1]!.kind === 'dipToBlack',
    );
    expect(playfield(timeline)).toEqual([
      ['dipToBlack', 'start', 1000],
      ['dipToBlack', 'end', 1000],
    ]);
    expect(await lane('playfield').locator('.tl-transition').count()).toBe(2);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await savedWhen(
      page,
      (line) =>
        trackOf(line, 'playfield').transitions.every((t) => t.kind === 'crossDissolve') &&
        trackOf(line, 'playfield').transitions.length === 2,
    );
  }, 300_000);

  it('replaces the transition a place has, and says so while it is hovered', async () => {
    await openFresh();
    await startDrag('dipToBlack');
    const taken = zone('cards', 'end').first();
    expect(await taken.getAttribute('data-zone-taken')).toBe('crossDissolve');
    await hoverPart(taken.locator('[data-zone-part]'));
    expect(await page.locator('.tl-droplabel').textContent()).toContain('replaces Cross Dissolve');
    await saveShot(page, 'transitions-hover-replace');
    await page.mouse.up();
    const timeline = await savedWhen(page, (line) =>
      trackOf(line, 'cards').transitions.some(
        (t) => t.kind === 'dipToBlack' && t.at.edge === 'end' && t.at.clip === 'beatmap-card',
      ),
    );
    expect(trackOf(timeline, 'cards').transitions).toHaveLength(4);
    await page.keyboard.press('Control+z');
    await savedWhen(page, (line) =>
      trackOf(line, 'cards').transitions.some(
        (t) => t.kind === 'crossDissolve' && t.at.edge === 'end' && t.at.clip === 'beatmap-card',
      ),
    );
  }, 300_000);
});

describe('resizing a transition by its edge', () => {
  /** How long the background's first join is in a new project: the intro card's fade out. */
  const JOIN_MS = DEFAULT_TIMELINE_RULES.transitions.intro.out!.durationMs;
  const backgroundJoin = () => lane('background').locator('.tl-transition').first();
  const durationOf = async () =>
    trackOf(await savedTimelineNow(), 'background').transitions[0]!.durationMs;

  /**
   * Drags the `side` handle of `block` (the background's first one, End at Cut, by default) to
   * `toX`; `during` runs with the pointer still down. Shift keeps it from snapping.
   */
  async function dragHandle(
    toX: number,
    options: {
      shift?: boolean;
      side?: 'left' | 'right';
      block?: Locator;
      during?: () => Promise<void>;
    } = {},
  ): Promise<void> {
    const handle = (options.block ?? backgroundJoin()).locator(
      `[data-transition-handle="${options.side ?? 'left'}"]`,
    );
    const from = await centre(handle);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    if (options.shift === true) await page.keyboard.down('Shift');
    await page.mouse.move(toX, from.y, { steps: 10 });
    await options.during?.();
    await page.mouse.up();
    if (options.shift === true) await page.keyboard.up('Shift');
  }

  const status = () => page.locator('[data-studio="status-line"]').textContent();
  const undoTo = (ms: number) =>
    savedWhen(page, (line) => trackOf(line, 'background').transitions[0]!.durationMs === ms);

  it('has handles on the edges away from the cut', async () => {
    await openFresh();
    const handles = (block: Locator) =>
      block
        .locator('[data-transition-handle]')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLElement).dataset.transitionHandle),
        );
    // The background's first join ends at the cut, the second starts at it.
    expect(await handles(lane('background').locator('.tl-transition').nth(0))).toEqual(['left']);
    expect(await handles(lane('background').locator('.tl-transition').nth(1))).toEqual(['right']);
    // A start has its right edge, an end its left; a centered one has both.
    expect(await handles(lane('cards').locator('.tl-transition').nth(0))).toEqual(['right']);
    expect(await handles(lane('cards').locator('.tl-transition').nth(1))).toEqual(['left']);
  }, 300_000);

  it('snaps to the playhead, keeps to the frame grid without Snap, and is one undo step', async () => {
    await openFresh();
    const block = await settledBox(backgroundJoin());
    // The playhead is a quarter of the window in (a click on the ruler).
    const ruler = await stillBox(lane('ruler'));
    const markX = block.x + 0.25 * JOIN_MS * (await pxPerMs());
    await page.mouse.click(markX, ruler.y + ruler.height / 2);
    const playheadX = async () => {
      const box = (await page.locator('.tl-playhead').boundingBox())!;
      return box.x + box.width / 2;
    };
    // Three pixels from the playhead, the edge lands on it.
    await dragHandle(markX + 3, {
      during: async () => {
        await saveShot(page, 'transitions-resizing');
      },
    });
    const snapped = await settledBox(backgroundJoin());
    expect(Math.abs(snapped.x - (await playheadX()))).toBeLessThan(1.5);
    expect(await durationOf()).not.toBe(JOIN_MS);
    // One drag is one step.
    await page.keyboard.press('Control+z');
    await undoTo(JOIN_MS);
    // With Shift it does not snap, and the length is on the frame grid.
    await dragHandle(markX + 3, { shift: true });
    const free = await settledBox(backgroundJoin());
    expect(Math.abs(free.x - (await playheadX()))).toBeGreaterThan(1.5);
    expect(Math.abs(free.x - (markX + 3))).toBeLessThan(2);
    const frame = 1000 / 60;
    const frames = (await durationOf()) / frame;
    expect(Math.abs(frames - Math.round(frames))).toBeLessThan(0.05);
    await page.keyboard.press('Control+z');
    await undoTo(JOIN_MS);
  }, 300_000);

  it('stops at the longest and the shortest a transition can be', async () => {
    await openFresh();
    const block = await settledBox(backgroundJoin());
    // Far to the left: the limit of a length (3 s); the status line says it is held back.
    await dragHandle(block.x - 8000 * (await pxPerMs()), {
      shift: true,
      during: async () => expect(await status()).toContain('cannot be longer'),
    });
    expect(await durationOf()).toBe(3000);
    await page.keyboard.press('Control+z');
    await undoTo(JOIN_MS);
    // Past the cut: the shortest (0.2 s).
    const after = await settledBox(backgroundJoin());
    await dragHandle(after.x + after.width + 40, { shift: true });
    expect(await durationOf()).toBe(200);
    await page.keyboard.press('Control+z');
    await undoTo(JOIN_MS);
  }, 300_000);

  it('mirrors the two edges of a centered transition', async () => {
    await openFresh((timeline) => {
      const first = trackOf(timeline, 'background').transitions[0]!;
      if (first.at.edge === 'join') first.at.align = 'center';
    });
    const block = backgroundJoin();
    expect(await block.locator('[data-transition-handle]').count()).toBe(2);
    // The left edge 0.2 s further out: 0.2 s more on each side.
    const before = await settledBox(block);
    await dragHandle(before.x - 0.2 * 1000 * (await pxPerMs()), { shift: true });
    expect(Math.abs((await durationOf()) - (JOIN_MS + 400))).toBeLessThan(40);
    const after = await settledBox(backgroundJoin());
    expect(Math.abs(after.x + after.width / 2 - (before.x + before.width / 2))).toBeLessThan(2);
    // The right edge works the same way, back in.
    await dragHandle(after.x + after.width - 0.2 * 1000 * (await pxPerMs()), {
      shift: true,
      side: 'right',
    });
    expect(Math.abs((await durationOf()) - JOIN_MS)).toBeLessThan(40);
  }, 300_000);

  it('cannot be dragged past what its clips can hold', async () => {
    // The results card is only 2.5 s long here: its start transition cannot be longer than that.
    await openFresh((timeline) => {
      const results = trackOf(timeline, 'cards').clips.find(
        (clip) => clip.kind === 'scene' && clip.scene === 'results',
      )!;
      if (results.kind === 'scene') results.duration = 2500;
    });
    const starts = lane('cards')
      .locator('.tl-transition[data-transition-kind="crossDissolve"]')
      .nth(1);
    await centre(starts);
    await dragHandle(
      (await centre(starts.locator('[data-transition-handle="right"]'))).x +
        3000 * (await pxPerMs()),
      {
        shift: true,
        side: 'right',
        block: starts,
        during: async () => expect(await status()).toContain('cannot be longer'),
      },
    );
    const timeline = await savedWhen(page, (line) =>
      trackOf(line, 'cards').transitions.some(
        (t) => t.kind === 'crossDissolve' && t.at.edge === 'start' && t.durationMs === 2500,
      ),
    );
    const results = trackOf(timeline, 'cards').transitions.find(
      (t) => t.kind === 'crossDissolve' && t.at.edge === 'start',
    )!;
    expect(results.durationMs).toBe(2500);
  }, 300_000);
});
