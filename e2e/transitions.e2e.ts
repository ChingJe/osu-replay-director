// End-to-end check of transitions: the ones a new project has on its timeline and in the
// Inspector, what the studio's preview draws in the middle of a Dip to Black and of a Cross
// Dissolve against what an export of the range draws, that a Dip to Black covers its own track
// and the tracks below it but not those above, and the stripes and words of a transition that
// holds a frame because its clip has no source left.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, VideoTrack } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import { screenshotDir, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  previewLevel,
  waitForPreview,
} from './preview-rig.ts';
import { onHostGpu } from '../test-support/e2e-display.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen, trackOf } from './saved.ts';
import { saveShot } from './shots.ts';
import { settledBox, stillBox } from './layout.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** What each transition of `track` is: kind, length, where. */
function summary(track: VideoTrack): [string, number, string][] {
  return track.transitions.map((t) => [
    t.kind,
    t.durationMs,
    t.at.edge === 'join' ? `join ${t.at.align}` : t.at.edge,
  ]);
}

const blocks = (lane: string) => page.locator(`.tl-lane[data-lane="${lane}"] .tl-transition`);

/**
 * Presses a transition block where the block itself is under the pointer, nearest its middle: the
 * trim handles of the clips lie over it (at a join, in the middle), and a press on one trims.
 */
async function pressBlock(block: Locator): Promise<void> {
  await settledBox(block);
  const point = await block.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const middle = box.left + box.width / 2;
    let best: number | null = null;
    for (let x = box.left + 0.5; x < box.right; x += 1) {
      const hit = document.elementFromPoint(x, y)?.closest('.tl-transition') === node;
      if (hit && (best === null || Math.abs(x - middle) < Math.abs(best - middle))) best = x;
    }
    return best === null ? null : { x: best, y };
  });
  expect(point, 'a part of the block that is not under a trim handle').not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  // The block is selected: the inspector shows it from the next frame.
  await waitForInspector(page);
}

/** Opens the play in the studio with the marks In at `from` and Out at `from + span`. */
async function openMarked(from: number, span: number): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + span };
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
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

describe('the transitions of a new project', () => {
  it('has the cards’ transitions and the background’s on the timeline', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    expect(summary(trackOf(timeline, 'cards'))).toEqual([
      ['dipToBlack', 500, 'start'],
      ['crossDissolve', 1000, 'end'],
      ['crossDissolve', 1000, 'start'],
      ['dipToBlack', 1000, 'end'],
    ]);
    // The background changes with the cards: dissolves that line up with the cards' fades.
    expect(summary(trackOf(timeline, 'background'))).toEqual([
      ['crossDissolve', 1000, 'join end'],
      ['crossDissolve', 1000, 'join start'],
    ]);
    // The play fades with the cards: the playfield dissolves in as the card before it fades out
    // and out as the results card fades in, and so do the elements that start and end with it.
    expect(summary(trackOf(timeline, 'playfield'))).toEqual([
      ['crossDissolve', 1000, 'start'],
      ['crossDissolve', 1000, 'end'],
    ]);
    expect(summary(trackOf(timeline, 'skin-score'))).toEqual([
      ['crossDissolve', 1000, 'start'],
      ['crossDissolve', 1000, 'end'],
    ]);
    await page.waitForSelector('.tl-transition');
    expect(await blocks('cards').count()).toBe(4);
    expect(await blocks('background').count()).toBe(2);
    const kinds = await blocks('cards').evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLElement).dataset.transitionKind),
    );
    expect(kinds).toEqual(['dipToBlack', 'crossDissolve', 'crossDissolve', 'dipToBlack']);
    const labels = await blocks('cards').allTextContents();
    expect(labels[0]).toMatch(/DIP\s*0\.50 s/);
    expect(labels[1]).toMatch(/XD\s*1\.00 s/);
    await saveShot(page, 'transitions-timeline');
  }, 300_000);
});

describe('the studio’s preview of a transition', () => {
  /** Checks the preview against an export at the scenarios, and keeps the preview's picture of each as a shot. */
  async function expectSame(
    from: number,
    scenarios: { name: string; at: number }[],
    span: number,
    tolerance?: { pixels: number; worst: number },
  ) {
    await openMarked(from, span);
    const { unequal } = await comparePreviewWithExport(page, from, {
      span,
      scenarios,
      ...(tolerance === undefined ? {} : { tolerance }),
    });
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
    for (const { name, at } of scenarios) {
      await previewHash(page, from + at);
      const url = await page.evaluate(() => window.__ordTestPreview!.png());
      const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
      await mkdir(folder, { recursive: true });
      await writeFile(
        path.join(folder, `transition-${name.replaceAll(' ', '-')}.png`),
        Buffer.from(url!.split(',')[1]!, 'base64'),
      );
    }
  }

  it('draws the middle of a Dip to Black and of a Cross Dissolve as the export does', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const results = trackOf(timeline, 'cards').clips.find(
      (clip) => clip.kind === 'scene' && clip.scene === 'results',
    )!;
    // The dip at the start of the video, 0.25 s in (nearly all black).
    await expectSame(0, [{ name: 'dip to black', at: 250 }], 1000);
    // The beatmap card's Cross Dissolve into the play: the card half faded, the background
    // half way between the blurred and the clear picture, no playfield yet.
    await expectSame(
      onFrameGrid(playStart(timeline) - 1000),
      [{ name: 'dissolve', at: 500 }],
      1500,
    );
    // The results card's dissolve in, and the dip out at the end of the video.
    // The glow of the rank letter differs by one level in a few pixels, as on the results card in
    // `preview-compare.e2e.ts` (text drawn with a canvas shadow blur): that much is allowed here.
    await expectSame(onFrameGrid(results.start), [{ name: 'results dissolve', at: 500 }], 1500, {
      pixels: process.platform === 'win32' || onHostGpu() ? 100 : 4,
      worst: 1,
    });
  }, 900_000);

  it('covers the track and the tracks below with a Dip to Black but not the tracks above', async () => {
    const original = (await savedProject(page)).project.timeline;
    const start = playStart(original);
    const probe = onFrameGrid(start + 100);
    const dipOnPlayfield = (project: { timeline: EditTimeline }): void => {
      // A new project's HUD fades in with the play: its own dissolve is taken off, so that what
      // is looked at is the dip alone.
      for (const track of project.timeline.video) {
        if (track.clips.some((clip) => clip.kind === 'element')) track.transitions = [];
      }
      const playfield = trackOf(project.timeline, 'playfield');
      playfield.transitions = [
        {
          id: 'dip-play',
          kind: 'dipToBlack',
          durationMs: 1000,
          at: { edge: 'start', clip: playfield.clips[0]!.id },
        },
      ];
    };
    try {
      await openStudioWith(
        page,
        false,
        () => undefined,
        () => {},
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
      const without = await previewLevel(page, probe);
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => dipOnPlayfield(project),
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
      const dipped = await previewLevel(page, probe);
      // Everything of the playfield and the background below it is under the black; the HUD, on
      // tracks above, is not, so the picture is not all black.
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          dipOnPlayfield(project);
          for (const track of project.timeline.video) {
            if (track.clips.some((clip) => clip.kind === 'element')) track.disabled = true;
          }
        },
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
      const alone = await previewLevel(page, probe);
      expect(without).toBeGreaterThan(5);
      // 0.1 s into the dip the picture is 98 % black: what is under the dip is nearly gone...
      expect(alone).toBeLessThan(without * 0.06);
      // ...and what is above it is not: the HUD is as bright as it is without the dip.
      expect(dipped).toBeGreaterThan(alone + 0.2);
      expect(dipped).toBeLessThan(without * 0.15);
    } finally {
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          project.timeline = original;
        },
      );
    }
  }, 900_000);
});

describe('a transition that holds a frame', () => {
  it('stripes the held part and says what is held', async () => {
    const original = (await savedProject(page)).project.timeline;
    try {
      // The results card goes onto the playfield track, after the play: a cut from the play, which
      // has no more replay after its end, to a card, which has nothing before its start.
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          const cards = trackOf(project.timeline, 'cards');
          const playfield = trackOf(project.timeline, 'playfield');
          const index = cards.clips.findIndex((c) => c.kind === 'scene' && c.scene === 'results');
          const [results] = cards.clips.splice(index, 1);
          cards.transitions = [];
          playfield.clips.push(results!);
          const play = playfield.clips[0]!;
          playfield.transitions = [
            {
              id: 'hold-cut',
              kind: 'crossDissolve',
              durationMs: 1000,
              at: { edge: 'join', left: play.id, right: results!.id, align: 'center' },
            },
          ];
          // The background no longer has a results scene to change with.
          trackOf(project.timeline, 'background').transitions = [];
        },
      );
      await page.waitForSelector('.tl-lane[data-lane="playfield"] .tl-transition');
      const block = blocks('playfield').first();
      expect(await block.getAttribute('data-held')).toBe('1000');
      expect(await block.locator('[data-held-stripe]').count()).toBe(2);
      const tip = (await block.getAttribute('data-tip')) ?? '';
      expect(tip).toContain('Holds the last frame for 0.50 s · the replay has nothing after');
      expect(tip).toContain('Holds the first frame for 0.50 s · the card has nothing before');
      await pressBlock(block);
      await page.waitForSelector('[data-select="transition-kind"]');
      const notes = await page.locator('[data-studio="inspector"] .studio-note').allTextContents();
      expect(notes.join('\n')).toContain('the replay has nothing after');
      await saveShot(page, 'transitions-held');
    } finally {
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          project.timeline = original;
        },
      );
    }
  }, 600_000);
});

describe('a clip edge that has a transition', () => {
  const card = () => page.locator('[data-lane="cards"] [data-clip="beatmap-card"]');

  it('is still trimmed from its handle, which lies over the transition block', async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      () => {},
    );
    await page.waitForSelector('.tl-transition');
    const node = card();
    await settledBox(node);
    const widthOf = () => card().evaluate((clip) => clip.getBoundingClientRect().width);
    const before = await widthOf();
    const handle = await settledBox(node.locator('[data-edge="end"]'));
    // The beatmap card ends with a Cross Dissolve: the block lies over this very handle.
    const block = await stillBox(blocks('cards').nth(1));
    expect(handle.x).toBeGreaterThan(block.x);
    expect(handle.x).toBeLessThan(block.x + block.width);
    const y = handle.y + handle.height / 2;
    await page.mouse.move(handle.x + handle.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 - 60, y, { steps: 8 });
    await page.mouse.up();
    await until(widthOf, (width) => width < before - 20, { timeoutMs: 30_000, intervalMs: 200 });
    // The trim did not select the transition, and the card keeps its transition.
    expect(await page.locator('[data-select="transition-kind"]').count()).toBe(0);
    expect(await blocks('cards').count()).toBe(4);
    await page.keyboard.press('Control+z');
    await until(widthOf, (width) => Math.abs(width - before) < 2, {
      timeoutMs: 30_000,
      intervalMs: 200,
    });
  }, 300_000);

  it('selects the transition when its block is pressed away from the handle', async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      () => {},
    );
    await page.waitForSelector('.tl-transition');
    const block = blocks('cards').nth(1);
    await pressBlock(block);
    await page.waitForSelector('[data-select="transition-kind"]');
    expect(await page.locator('[data-studio="inspector"] .studio-insp__kind').textContent()).toBe(
      'Cross Dissolve',
    );
  }, 300_000);
});

describe('changing a transition in the Inspector', () => {
  it('shows the selected transition and changes its kind, length and alignment, one step each', async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      () => {},
    );
    await pressBlock(blocks('cards').first());
    const inspector = page.locator('[data-studio="inspector"]');
    await page.waitForSelector('[data-select="transition-kind"]');
    expect(await inspector.locator('.studio-insp__kind').textContent()).toBe('Dip to Black');
    await saveShot(page, 'transitions-inspector');

    await page.click('[data-select="transition-kind"] .select__btn');
    await page.click('[data-select="transition-kind"] [role="option"][data-value="crossDissolve"]');
    await savedProjectWhen(
      page,
      (saved) => trackOf(saved.project.timeline, 'cards').transitions[0]!.kind === 'crossDissolve',
    );

    await page.fill('[data-field="transition-duration"]', '0.8');
    await page.keyboard.press('Enter');
    await savedProjectWhen(
      page,
      (saved) => trackOf(saved.project.timeline, 'cards').transitions[0]!.durationMs === 800,
    );

    // On a cut there is an alignment: the background's dissolve into the play ends at the cut.
    await pressBlock(blocks('background').first());
    await page.waitForSelector('[data-select="transition-align"]');
    await page.click('[data-select="transition-align"] .select__btn');
    await page.click('[data-select="transition-align"] [role="option"][data-value="center"]');
    const aligned = await savedProjectWhen(page, (saved) => {
      const first = trackOf(saved.project.timeline, 'background').transitions[0]!.at;
      return first.edge === 'join' && first.align === 'center';
    });
    expect(trackOf(aligned.project.timeline, 'background').transitions[0]!.durationMs).toBe(1000);

    // Delete removes the selected transition; Undo brings it back.
    await pressBlock(blocks('background').first());
    await page.keyboard.press('Delete');
    await savedProjectWhen(
      page,
      (saved) => trackOf(saved.project.timeline, 'background').transitions.length === 1,
    );
    await page.keyboard.press('Control+z');
    await until(
      async () => blocks('background').count(),
      (count) => count === 2,
      {
        timeoutMs: 30_000,
        intervalMs: 200,
      },
    );
  }, 300_000);
});
