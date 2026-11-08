// End-to-end check of the transitions at the joins between the cards and the play, on a synthetic
// map played by Auto (the default project: the cards, the play, the results):
//
// - The opening: the default project joins the beatmap card to the play with a crossfade on the
//   card's side. At the middle of its window the studio's exact frame is the export's, bit for
//   bit; it is not black, and it differs from the middle of the card and from the play's first
//   frame. The time line marks the play's held first frame.
// - The ending joins the play to the results the same way, with the play's last frame held.
// - A card after a trimmed start of the play: its join takes the default. In the Inspector the
//   transition is set to be centred on the cut: the play then moves before the cut (the plan's
//   play time differs from the held first frame), and the studio's frame in the window is the
//   export's. Between two cards there is no Align and no game sound switch.
// - Dragging the edge of the transition on the time line changes its length (one step of the
//   history); "Make default" then appears, writes the settings and is gone with the selection; a
//   project made afterwards starts with the new length.
// - Settings: the row of the card transitions sets the kind, the length, the alignment and the
//   game sound that new projects start with.
//
// Screenshots go to test-results/e2e (and ORD_CARD_TRANSITION_SHOTS, when set).
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from 'playwright';
import { framePlanAt } from '@ord/core/edit';
import type { EditTimeline, GameplayClip, PlayFacts, SceneClip, Transition } from '@ord/core/edit';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { invoke, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  factsOf,
  onFrameGrid,
  previewHash,
  previewLevel,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openPlay, openStudioWith } from './preview-setup.ts';
import { savedPrefs, savedProject } from './saved.ts';
import { savedWhen, xOfTime } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** The facts of the play, as the first project of it has them (before the play is trimmed). */
let facts: PlayFacts;

/** The default card transition: a crossfade on the card's side. */
const DEFAULT: Transition = {
  kind: 'crossfade',
  durationMs: 800,
  align: 'card',
  fadeGameplaySound: false,
};

/** The extra place screenshots are copied to, when the environment names one. */
const EXTRA_SHOTS = process.env.ORD_CARD_TRANSITION_SHOTS;

/** Takes a screenshot of the whole page, or of `of`, as `name`. */
async function shot(name: string, of?: Locator): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  const file = path.join(screenshotDir, `${name}.png`);
  await (of ?? page).screenshot({ path: file });
  if (EXTRA_SHOTS) await copyFile(file, path.join(EXTRA_SHOTS, `${name}.png`));
}

/** Copies a screenshot that a comparison made (`preview-<name>.png`) to the extra place. */
async function keepPreviewShot(scenario: string, as: string): Promise<void> {
  if (!EXTRA_SHOTS) return;
  await copyFile(
    path.join(screenshotDir, `preview-${scenario.replaceAll(' ', '-')}.png`),
    path.join(EXTRA_SHOTS, `${as}.png`),
  );
}

/** The clips of the main track of the saved project. */
async function mainClips(): Promise<EditTimeline['video'][number]['clips']> {
  return (await savedProject(page)).project.timeline.video.find((track) => track.id === 'main')!
    .clips;
}

const play = async (): Promise<GameplayClip> =>
  (await mainClips()).find((clip): clip is GameplayClip => clip.kind === 'gameplay')!;
const card = async (scene: SceneClip['scene']): Promise<SceneClip> =>
  (await mainClips()).find(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === scene,
  )!;

/** Opens the studio again on the saved project, with the marks In at `from` and Out at `from + span`. */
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

/** The play layer's beatmap time that the plan of the saved project has at video time `t`; null without one. */
async function playTimeAt(t: number): Promise<number | null> {
  const { timeline, layout: placed } = (await savedProject(page)).project;
  const layout = placed.elements;
  const plan = framePlanAt(
    {
      timeline,
      facts,
      frameMs: FRAME_MS,
      preview: false,
      offline: new Map(),
      elements: new Map(layout.map((element) => [element.id, { type: element.type, asset: null }])),
      resolvedRects: new Map(),
      range: null,
    },
    t,
    t,
  );
  const layer = plan.layers.find((entry) => entry.kind === 'play');
  return layer?.kind === 'play' ? layer.time : null;
}

/** Selects the chip of the join into the clip `id` (its transition in the Inspector). */
async function selectJoin(id: string): Promise<void> {
  await page.locator(`[data-join-chip="${id}"]`).click();
  await page.waitForSelector('[data-select="clip-transition"]');
}

/**
 * Checks that the picture in the middle of a window is a blend of the picture before it and the
 * one after it: where the two differ much, nearly everywhere the window's pixel (summed over its
 * colours) lies strictly between theirs. A transition that did nothing would leave the window as
 * the card (or as the play), and one that cut would leave nothing between.
 */
function expectBetween(before: Buffer, window: Buffer, after: Buffer): void {
  expect(window.length).toBe(before.length);
  let differing = 0;
  let between = 0;
  const sum = (pixels: Buffer, at: number): number =>
    pixels[at]! + pixels[at + 1]! + pixels[at + 2]!;
  for (let at = 0; at < before.length; at += 4 * 7) {
    const a = sum(before, at);
    const b = sum(after, at);
    if (Math.abs(a - b) < 90) continue;
    differing++;
    const w = sum(window, at);
    if (w > Math.min(a, b) && w < Math.max(a, b)) between++;
  }
  expect(differing).toBeGreaterThan(1000);
  expect(between / differing, `${between} of ${differing} pixels`).toBeGreaterThan(0.8);
}

/** Puts the playhead at video time `ms` with a click on the ruler. */
async function seekVideo(ms: number): Promise<void> {
  const ruler = (await page.locator('[data-lane="ruler"]').boundingBox())!;
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
}

/** A screenshot of the time line zoomed in on video time `ms` (the playhead is put there), as `name`; then it fits again. */
async function shotZoomed(name: string, ms: number): Promise<void> {
  await seekVideo(ms);
  for (let i = 0; i < 9; i++) await page.click('[data-studio="zoom-in"]');
  const px = Number(await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'));
  // The cut a third of the way into the view.
  await page.evaluate(
    ([at, scale]) => {
      const scroller = document.querySelector('[data-studio="timeline-scroll"]') as HTMLElement;
      scroller.scrollLeft = Math.max(0, at! * scale! - scroller.clientWidth / 3);
    },
    [ms, px],
  );
  await page.waitForTimeout(300);
  await shot(name, page.locator('[data-studio="timeline"]'));
  await page.click('[data-studio="fit"]');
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
  facts = factsOf((await savedProject(page)).project.timeline);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the transitions at the cards', () => {
  it('crosses the beatmap card into the play on the card, and the studio draws the export’s frame', async () => {
    const gameplay = await play();
    const cut = gameplay.start;
    expect(gameplay.transitionIn).toEqual(DEFAULT);
    // The cards join each other too: a crossfade centred on the cut.
    const beatmapCard = await card('beatmapCard');
    expect(beatmapCard.transitionIn).toMatchObject({ kind: 'crossfade', align: 'center' });
    expect(beatmapCard.transitionIn).toMatchObject({ durationMs: 800 });

    const from = onFrameGrid(cut - 3200);
    const span = 4000;
    await openMarked(from, span);
    const middle = cut - 400;
    const scenarios = [
      { name: 'opening card middle', at: cut - 3000 - from },
      { name: 'opening window middle', at: middle - from },
      { name: 'opening play first frame', at: cut - from },
    ];
    const { unequal, identical } = await comparePreviewWithExport(page, from, { span, scenarios });
    expect(unequal).toEqual([]);
    expect(identical).toBe(3);
    await keepPreviewShot('opening window middle', 'opening-window-middle');

    // Three different pictures, and the window's is not black.
    const hashes = new Set([
      await previewHash(page, cut - 3000),
      await previewHash(page, middle),
      await previewHash(page, cut),
    ]);
    expect(hashes.size).toBe(3);
    const inWindow = await previewLevel(page, middle);
    const inCard = await previewLevel(page, cut - 3000);
    const inPlay = await previewLevel(page, cut);
    console.info(`levels: card ${inCard}, window ${inWindow}, play ${inPlay}`);
    expect(inWindow).toBeGreaterThan(Math.min(inCard, inPlay) / 2);
    await expectBetween(
      await previewPixels(page, cut - 3000),
      await previewPixels(page, middle),
      await previewPixels(page, cut),
    );

    // The time line marks the play's held first frame, on the card.
    const held = page.locator('[data-held="first"][data-held-of="play"]');
    expect(await held.count()).toBe(1);
    expect(await held.textContent()).toContain('held first frame');
    const chip = page.locator(`[data-join-chip="${gameplay.id}"]`);
    expect(await chip.locator('[data-join-edge]').count()).toBe(1);
    expect(await chip.textContent()).toContain('Crossfade 0.8 s');
    await page.locator('[data-studio="timeline"]').scrollIntoViewIfNeeded();
    await shotZoomed('card-transition-timeline-opening', cut - 400);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('crosses the play into the results the same way, holding the play’s last frame', async () => {
    const results = await card('results');
    const cut = results.start;
    expect(results.transitionIn).toEqual(DEFAULT);
    const from = onFrameGrid(cut - 1200);
    const span = 5000;
    await openMarked(from, span);
    const middle = cut + 400;
    // The glow of the rank letter on the results card differs by one level in a few pixels, the
    // same ones in every run, in the studio and in the export (see `preview-compare.e2e.ts`): the
    // frames with the results card are allowed that much, the play's own frame is not.
    const { unequal, differing } = await comparePreviewWithExport(page, from, {
      span,
      tolerance: { pixels: process.platform === 'win32' ? 100 : 4, worst: 1 },
      scenarios: [
        { name: 'ending play last frame', at: cut - FRAME_MS - from },
        { name: 'ending window middle', at: middle - from },
        { name: 'ending results middle', at: cut + 3000 - from },
      ],
    });
    expect(unequal).toEqual([]);
    expect(differing.map((entry) => entry.scenario)).not.toContain('ending play last frame');
    await keepPreviewShot('ending window middle', 'ending-window-middle');
    const hashes = new Set([
      await previewHash(page, cut - FRAME_MS),
      await previewHash(page, middle),
      await previewHash(page, cut + 3000),
    ]);
    expect(hashes.size).toBe(3);
    const inWindow = await previewLevel(page, middle);
    const inPlay = await previewLevel(page, cut - FRAME_MS);
    expect(inWindow).toBeGreaterThan(inPlay / 4);
    const held = page.locator('[data-held="last"][data-held-of="play"]');
    expect(await held.count()).toBe(1);
    expect(await held.textContent()).toContain('held last frame');
    await shotZoomed('card-transition-timeline-ending', cut + 400);
    expect(await page.locator(`[data-join-chip="${results.id}"] [data-join-edge]`).count()).toBe(1);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('sets the alignment and the game sound in the Inspector, and the play moves before a centred cut', async () => {
    // Trim the start of the play by three seconds (split, ripple delete the first part), so that
    // the play has a handle before its first frame to move through when the cut is centred.
    const first = await play();
    const cut = first.start;
    await page.locator(`[data-clip="${first.id}"]`).click();
    await seekVideo(cut + 3000);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+KeyK');
    await savedWhen(page, (timeline) => {
      const clips = timeline.video.find((track) => track.id === 'main')!.clips;
      return clips.filter((clip) => clip.kind === 'gameplay').length === 2;
    });
    await page.locator(`[data-clip="${first.id}"]`).click();
    await page.keyboard.press('Shift+Delete');
    const trimmed = await savedWhen(page, (timeline) => {
      const clips = timeline.video.find((track) => track.id === 'main')!.clips;
      const plays = clips.filter((clip) => clip.kind === 'gameplay');
      return plays.length === 1 && Math.abs(plays[0]!.start - cut) < 1;
    });
    const gameplay = trimmed.video
      .find((track) => track.id === 'main')!
      .clips.find((clip): clip is GameplayClip => clip.kind === 'gameplay')!;
    expect(gameplay.inPoint).toBeGreaterThan(first.inPoint + 2000);
    // The join took the default for a card and a play.
    expect(gameplay.transitionIn).toEqual(DEFAULT);

    // On the card's side the play is held at its first frame through the window.
    expect(await playTimeAt(cut - 200)).toBe(gameplay.inPoint);
    await selectJoin(gameplay.id);
    await shot('card-transition-inspector-card-side');
    expect(
      await page
        .locator('[data-segmented="clip-transition-align"] [aria-checked="true"]')
        .textContent(),
    ).toBe('Card side');
    expect(await page.locator('[data-switch="clip-transition-sound"]').count()).toBe(1);

    // Centred: the play moves before the cut, through the handle it has there.
    await page.click('[data-segmented="clip-transition-align"] [data-value="center"]');
    await savedWhen(page, (timeline) => {
      const found = timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)!;
      return (
        'transitionIn' in found &&
        found.transitionIn?.kind === 'crossfade' &&
        found.transitionIn.align === 'center'
      );
    });
    const earlier = await playTimeAt(cut - 200);
    expect(earlier).not.toBeNull();
    expect(earlier!).toBeLessThan(gameplay.inPoint - 100);
    // Before the window there is the card alone.
    expect(await playTimeAt(cut - 500)).toBeNull();
    expect(await page.locator(`[data-join-chip="${gameplay.id}"] [data-join-edge]`).count()).toBe(
      2,
    );
    await shot('card-transition-inspector-centred');

    // The studio's frame inside the centred window is the export's.
    const from = onFrameGrid(cut - 1500);
    const span = 3000;
    await openMarked(from, span);
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span,
      scenarios: [
        { name: 'centred window before the cut', at: cut - 200 - from },
        { name: 'centred window after the cut', at: cut + 200 - from },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);

    // The game sound switch is for a play beside a card; between two cards there is neither it nor Align.
    await selectJoin(gameplay.id);
    await page.click('[data-switch="clip-transition-sound"]');
    await savedWhen(page, (timeline) => {
      const found = timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)!;
      return (
        'transitionIn' in found &&
        found.transitionIn?.kind === 'crossfade' &&
        found.transitionIn.fadeGameplaySound
      );
    });
    await selectJoin((await card('beatmapCard')).id);
    // The panel still shows the join selected before for a moment; wait for it to change.
    await expect
      .poll(() => page.locator('[data-segmented="clip-transition-align"]').count())
      .toBe(0);
    expect(await page.locator('[data-switch="clip-transition-sound"]').count()).toBe(0);
    await shot('card-transition-inspector-cards');
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('changes the length with a drag of the edge, offers Make default, and new projects start with it', async () => {
    const gameplay = await play();
    // Back on the card's side, game sound off.
    await selectJoin(gameplay.id);
    await page.click('[data-segmented="clip-transition-align"] [data-value="card"]');
    await page.click('[data-switch="clip-transition-sound"]');
    await savedWhen(page, (timeline) => {
      const found = timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)!;
      return (
        'transitionIn' in found &&
        found.transitionIn?.kind === 'crossfade' &&
        found.transitionIn.align === 'card' &&
        !found.transitionIn.fadeGameplaySound
      );
    });
    expect(await page.locator('[data-act="make-default"]').count()).toBe(0);

    // The edge away from the cut, taken 800 ms further out.
    const px = Number(await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'));
    const handle = (await page
      .locator(`[data-join-chip="${gameplay.id}"] [data-join-edge="start"]`)
      .boundingBox())!;
    const y = handle.y + handle.height / 2;
    const x = handle.x + handle.width / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 800 * px, y, { steps: 10 });
    await page.mouse.up();
    const dragged = await savedWhen(page, (timeline) => {
      const found = timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)!;
      return (
        'transitionIn' in found &&
        found.transitionIn?.kind === 'crossfade' &&
        found.transitionIn.durationMs > 1000
      );
    });
    const length = (
      dragged.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)! as GameplayClip
    ).transitionIn as Extract<Transition, { align: unknown }>;
    expect(length.durationMs).toBeGreaterThan(1500);
    expect(length.durationMs).toBeLessThan(1700);
    expect(length.align).toBe('card');
    // The clip did not move.
    expect((await play()).start).toBe(gameplay.start);

    // Make default is offered beside the transition.
    await page.waitForSelector('[data-act="make-default"]');
    await shotZoomed('card-transition-make-default', gameplay.start);

    // One step of the history: an undo brings back 0.8 s, a redo the dragged length.
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) => {
      const found = timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)!;
      return (
        'transitionIn' in found &&
        found.transitionIn?.kind === 'crossfade' &&
        found.transitionIn.durationMs === 800
      );
    });
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedWhen(page, (timeline) => {
      const found = timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((c) => c.id === gameplay.id)!;
      return (
        'transitionIn' in found &&
        found.transitionIn?.kind === 'crossfade' &&
        found.transitionIn.durationMs === length.durationMs
      );
    });

    // It makes the dragged transition the default of new projects.
    await page.click('[data-act="make-default"]');
    const dragged2 = length.durationMs;
    await page.waitForSelector(
      `.toast:has-text("New projects start with a ${(dragged2 / 1000).toFixed(1)} s crossfade at the cards")`,
    );
    const stored = (await savedPrefs(page)).export as {
      timeline: { cardTransition: Transition; transition: Transition };
    };
    expect(stored.timeline.cardTransition).toEqual({ ...DEFAULT, durationMs: dragged2 });
    expect(stored.timeline.transition).toMatchObject({ kind: 'cut' });
    // The offer goes when the selection changes.
    await page.locator(`[data-clip="${(await card('results')).id}"]`).click();
    expect(await page.locator('[data-act="make-default"]').count()).toBe(0);

    // A project made afterwards starts with it: this play's project is set aside and made afresh.
    await page.keyboard.press('Escape');
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await invoke(page, 'projects.setAside', { key: (await savedProject(page)).key });
    await openPlay(page);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await waitForPreview(page, (now) => now.ready, 120_000);
    const fresh = await savedWhen(page, (timeline) =>
      timeline.video
        .find((track) => track.id === 'main')!
        .clips.some((clip) => clip.kind === 'gameplay'),
    );
    const clips = fresh.video.find((track) => track.id === 'main')!.clips;
    const opening = clips.find((clip) => clip.kind === 'gameplay') as GameplayClip;
    expect(opening.transitionIn).toEqual({ ...DEFAULT, durationMs: dragged2 });
    const results = clips.find(
      (clip) => clip.kind === 'scene' && clip.scene === 'results',
    ) as SceneClip;
    expect(results.transitionIn).toEqual({ ...DEFAULT, durationMs: dragged2 });
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('sets the card transition new projects start with in the settings', async () => {
    await page.keyboard.press('Escape');
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#settings-button');
    await page.click('[data-category="video"]');
    await page.waitForSelector('.settings__page[data-category="video"]');
    const row = page.locator('[data-setting="card-transition"]');
    await row.scrollIntoViewIfNeeded();
    expect(await row.textContent()).toContain('Card transitions');
    const read = async (): Promise<Transition> =>
      ((await savedPrefs(page)).export as { timeline: { cardTransition: Transition } }).timeline
        .cardTransition;
    const chosen = async (value: string): Promise<void> => {
      await page.click('[data-select="card-transition-kind"] .select__btn');
      await page.click(
        `[data-select="card-transition-kind"] [role="option"][data-value="${value}"]`,
      );
    };
    // The length, the alignment and the game sound.
    await row.locator('[data-setting-slider="card-transition-duration"]').fill('1500');
    await page.click('[data-segmented="card-transition-align"] [data-value="center"]');
    await page.click('[data-switch="card-transition-sound"]');
    expect(await read()).toMatchObject({
      kind: 'crossfade',
      durationMs: 1500,
      align: 'center',
      fadeGameplaySound: true,
    });
    await shot('card-transition-settings', row);
    await chosen('fade');
    expect(await read()).toMatchObject({
      kind: 'fade',
      durationMs: 1500,
      align: 'center',
      fadeGameplaySound: true,
    });
    // A cut has no length: the controls go, and come back with the defaults.
    await chosen('cut');
    expect(await read()).toEqual({ kind: 'cut' });
    expect(await page.locator('[data-field="card-details"]').isHidden()).toBe(true);
    await chosen('crossfade');
    expect(await read()).toEqual({ ...DEFAULT });
    expect(await page.inputValue('[data-setting-slider="card-transition-duration"]')).toBe('800');
  }, 300_000);
});
