// A new project of two plays in the inspector: a skin, the player of a clip and the swap of the
// sides change what they name and nothing of the other player, in the picture; undo and redo go
// back through skins that were not loaded before; and the panels fit their narrowest width.
import { isDeepStrictEqual } from 'node:util';
import {
  DEFAULT_TIMELINE_RULES,
  buildTwoPlaysTimeline,
  playOf,
  playfieldClipsOf,
} from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { watchRenderWindow } from './export-run.ts';
import { overflowOf, waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { clickClip } from './studio-elements.ts';
import { chooseOption, setInspectorWidth } from './theme-section.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
import { hashOf, openProjectOfTwo, previewHalves } from './two-plays-project.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
/** A moment both plays are drawn at, with objects on the playfields, video ms. */
const DRAWN_AT = 1500;
const INSPECTOR = '[data-studio="inspector"]';
const PLAYERS = ['Fake Stable', 'Fake Rock'] as const;

let launched: LaunchedApp;
let page: Page;
let render: { errors: string[] };
let plays: Record<ReplayName, PairedPlay>;
let base: SavedProject;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  plays = await importPlays(launched);
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  base = await savedProject(page);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

async function openNew(shape: 'horizontal' | 'vertical' = 'horizontal'): Promise<string> {
  const pair = [plays.stable, plays.hardRock] as const;
  const timeline = buildTwoPlaysTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    facts: { first: pair[0].facts, others: [{ play: 2, facts: pair[1].facts }] },
    second: { kind: 'replay', hash: hashOf(pair[1]) },
    players: PLAYERS,
    look: 'arc',
    shape,
  });
  const id = await openProjectOfTwo(page, base, pair, timeline, PLAYERS);
  // A new time line is as long as its plays: nothing of it is to be fitted, or saved again.
  expect(await page.locator('.toast', { hasText: 'cut to fit' }).count()).toBe(0);
  return id;
}

const halves = async () => {
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  return previewHalves(page, DRAWN_AT);
};

const playfieldOf = (timeline: EditTimeline, play: 1 | 2): PlayfieldClip | undefined =>
  playfieldClipsOf(timeline).find((clip) => playOf(clip) === play);

const skinOf = (timeline: EditTimeline, play: 1 | 2) => playfieldOf(timeline, play)?.look.skinId;

/** Chooses `skin` in the row of the player of `play` in the project's panel. */
async function chooseSkin(play: 1 | 2, skin: string): Promise<void> {
  const row = `${INSPECTOR} [data-prop="replays:skin-${play}"]`;
  await page.click(`${row} .select__btn`);
  await page.click(`${row} [role="option"][data-value="${skin}"]`);
  await waitForInspector(page, 'project');
}

const step = (name: 'undo' | 'redo') => page.click(`[data-studio="${name}"]`);

async function selectNothing(): Promise<void> {
  await page.keyboard.press('Escape');
  await waitForInspector(page, 'project');
}

describe('a new video of two plays', () => {
  beforeEach(async () => {
    await openNew();
  }, TIMEOUT);

  it(
    'takes the skin of one player, and goes back and on through skins never loaded before',
    async () => {
      const skins = [skinOf(await savedTimeline(page), 2)!, 'builtin:flat', 'builtin:neon'];
      const seen = [await halves()];
      for (const skin of skins.slice(1)) {
        await chooseSkin(2, skin);
        await savedWhen(page, (timeline) => skinOf(timeline, 2) === skin);
        seen.push(await halves());
      }
      const [start, first, second] = [seen[0]!, seen[1]!, seen[2]!];
      expect(first.right.equals(start.right)).toBe(false);
      expect(second.right.equals(first.right)).toBe(false);
      for (const each of seen) expect(each.left.equals(start.left)).toBe(true);
      for (const [name, at] of [
        ['undo', 1],
        ['undo', 0],
        ['redo', 1],
        ['redo', 2],
      ] as const) {
        await step(name);
        await savedWhen(page, (timeline) => skinOf(timeline, 2) === skins[at]);
        const now = await halves();
        expect(now.right.equals(seen[at]!.right), `${name} to ${skins[at]}`).toBe(true);
        expect(now.left.equals(start.left), `${name} to ${skins[at]}`).toBe(true);
      }
      expect(skinOf(await savedTimeline(page), 1)).toBe(skins[0]);
      expect(await page.locator('.toast--error').count()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'ends on the right skin when choices, undos and redos come faster than the skins load',
    async () => {
      const before = await halves();
      await chooseSkin(2, 'builtin:flat');
      await chooseSkin(2, 'builtin:neon');
      const neon = await halves();
      await step('undo');
      await step('undo');
      await step('redo');
      await step('redo');
      await savedWhen(page, (timeline) => skinOf(timeline, 2) === 'builtin:neon');
      expect((await halves()).right.equals(neon.right)).toBe(true);
      await step('undo');
      await step('undo');
      await savedWhen(page, (timeline) => skinOf(timeline, 2) !== 'builtin:neon');
      const back = await halves();
      expect(back.right.equals(before.right)).toBe(true);
      expect(back.left.equals(before.left)).toBe(true);
    },
    TIMEOUT,
  );

  it(
    'shows the other player in one clip, and leaves the other clip as it was',
    async () => {
      const before = await halves();
      const clip = playfieldOf(await savedTimeline(page), 2)!;
      await clickClip(page, clip.id);
      await chooseOption(page, 'clip-player', '1');
      await savedWhen(page, (timeline) => playfieldOf(timeline, 2) === undefined);
      const after = await halves();
      expect(after.left.equals(before.left)).toBe(true);
      expect(after.right.equals(before.right)).toBe(false);
      await step('undo');
      await savedWhen(page, (timeline) => playfieldOf(timeline, 2) !== undefined);
      expect((await halves()).right.equals(before.right)).toBe(true);
    },
    TIMEOUT,
  );

  it(
    'swaps the sides: a skin then changes the side its player went to, and twice is as before',
    async () => {
      const stored = await savedTimeline(page);
      const before = await halves();
      const swap = `${INSPECTOR} [data-studio="swap-sides"]`;
      await page.click(swap);
      await savedWhen(page, (now) => !isDeepStrictEqual(now, stored));
      const swapped = await halves();
      expect(swapped.left.equals(before.left)).toBe(false);
      expect(swapped.right.equals(before.right)).toBe(false);
      await saveShot(page, 'two-plays-swapped', { stable: [INSPECTOR] });
      await chooseSkin(1, 'builtin:flat');
      await savedWhen(page, (now) => skinOf(now, 1) === 'builtin:flat');
      const skinned = await halves();
      expect(skinned.left.equals(swapped.left)).toBe(true);
      expect(skinned.right.equals(swapped.right)).toBe(false);
      await step('undo');
      await savedWhen(page, (now) => skinOf(now, 1) !== 'builtin:flat');
      await page.click(swap);
      await savedWhen(page, (now) => isDeepStrictEqual(now, stored));
      const after = await halves();
      expect(after.left.equals(before.left)).toBe(true);
      expect(after.right.equals(before.right)).toBe(true);
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('the panels of a project of two plays', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'fit the narrowest width and the usual one: %s',
    async (shape) => {
      await openNew(shape);
      const timeline = await savedTimeline(page);
      const clips = timeline.video.flatMap((track): VideoClip[] => track.clips);
      const element = (type: string) =>
        clips.find((clip) => clip.kind === 'element' && clip.type === type)!;
      const shown = {
        project: null,
        playfield: playfieldOf(timeline, 2)!,
        comparison: element('comparison'),
      };
      for (const width of [248, 320]) {
        for (const [name, clip] of Object.entries(shown)) {
          await selectNothing();
          if (clip !== null) await clickClip(page, clip.id);
          await setInspectorWidth(page, width);
          expect(await overflowOf(page, INSPECTOR), `${name} at ${width}`).toEqual({
            scroll: 0,
            over: [],
          });
          await saveShot(page.locator(INSPECTOR), `two-plays-${shape}-${name}-${width}`);
        }
      }
    },
    TIMEOUT,
  );
});

it(
  'is found by the name of its second player, and its row names both',
  async () => {
    const id = await openNew();
    await page.click('[data-tip^="Back to the"]');
    await page.waitForSelector('.playback', { state: 'detached' });
    await page.click('.tabs [data-tab="projects"]');
    await page.fill('#library-search', PLAYERS[1]);
    const row = page.locator(`#project-list [data-project="${id}"]`);
    await row.waitFor();
    expect(await row.innerText()).toContain('Fake Stable · NM and Fake Rock · HR');
    await saveShot(page.locator('#project-list'), 'two-plays-row');
    await page.fill('#library-search', 'Fake Faller');
    await row.waitFor({ state: 'detached' });
    await page.fill('#library-search', '');
  },
  TIMEOUT,
);
