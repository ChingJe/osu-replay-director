// End-to-end pictures of the mods element in its four looks, for a play with one mod, four mods,
// every mod Auto offers, the widest letter spacing with capitals, and a skin's icons. Each picture
// is a whole frame of 1920 by 1080 saved under ORD_MODS_SHOTS (or the screenshot folder), and the
// ends of what is drawn are measured on it: with Align Right the last thing drawn ends where the
// box does (the real font's width, not an estimate), and with Align Left the first thing starts
// where the box does.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterEach, describe, expect, it } from 'vitest';
import { invoke, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { ICON_SKIN, importIconSkins } from './mod-icons-skins.ts';
import { clearSelection, settle } from './mod-icons-wait.ts';
import { onFrameGrid, playStart, previewHash, previewPixels } from './preview-rig.ts';
import type { Bounds } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

const SHOTS = process.env.ORD_MODS_SHOTS ?? path.join(screenshotDir, 'mods-element');
const LOOKS = ['arc', 'block', 'hairline', 'arcade'] as const;
/**
 * How far before the box's right end the last pixel may be, px. A text is measured with its
 * shadow's length added (Arc's is 2, Arcade's 4), so a text with no plate ends that far early, and
 * a glyph has a little space of its own after it; Block, with no shadow, ends at the box.
 */
const SHORT = { arc: 4, block: 1, hairline: 4, arcade: 7 } as const;
/** The natural box of the element in the frame. */
const BOX = { x: 1604, y: 206, width: 296, height: 40 };

interface Case {
  readonly name: string;
  /** The Auto mods to switch on. */
  readonly mods: readonly string[];
  /** The speed Auto plays at, when it is not the speed mod's own. */
  readonly speed?: number;
  readonly spaced?: boolean;
  readonly icons?: boolean;
}

const CASES: readonly Case[] = [
  { name: 'one-mod', mods: ['HR'] },
  { name: 'four-mods', mods: ['HD', 'HR', 'DT', 'FL'], speed: 1.3 },
  { name: 'every-mod', mods: ['NF', 'HR', 'HD', 'DT', 'FL'], speed: 1.3 },
  { name: 'spaced-capitals', mods: ['HD', 'DT'], speed: 1.3, spaced: true },
  { name: 'skin-icons', mods: ['HD', 'DT'], speed: 1.3, icons: true },
];

let launched: LaunchedApp | undefined;
afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** Where two pictures of 1920 by 1080 differ; null when they do not. */
function differing(a: Buffer, b: Buffer): Bounds | null {
  let box: Bounds | null = null;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue;
    const pixel = i / 4;
    const x = pixel % 1920;
    const y = Math.floor(pixel / 1920);
    box =
      box === null
        ? { left: x, top: y, right: x, bottom: y }
        : {
            left: Math.min(box.left, x),
            top: Math.min(box.top, y),
            right: Math.max(box.right, x),
            bottom: Math.max(box.bottom, y),
          };
  }
  return box;
}

const modsOf = (timeline: EditTimeline): ElementClip[] =>
  timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'mods');

async function edit(page: Page, change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

async function shoot(page: Page, ms: number, name: string): Promise<void> {
  await clearSelection(page);
  await settle(page);
  await previewHash(page, ms);
  const whole = (await page.evaluate(() => window.__ordTestPreview!.png()))!;
  await mkdir(SHOTS, { recursive: true });
  await writeFile(path.join(SHOTS, `${name}.png`), Buffer.from(whole.split(',')[1]!, 'base64'));
}

describe('the mods element in its four looks', () => {
  for (const one of CASES) {
    it(`draws ${one.name} inside its box, the end it keeps at the box's end`, async () => {
      const app = await launchWithLongMap();
      launched = app.launched;
      const { page } = app;
      await page.click('[data-subtab="auto"]');
      for (const mod of one.mods) await page.click(`[data-auto-mod="${mod}"]`);
      if (one.speed !== undefined) {
        await page.$eval(
          '[data-field="auto-speed"]',
          (input, value) => {
            (input as HTMLInputElement).value = String(value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          },
          one.speed,
        );
      }
      if (one.icons === true) await importIconSkins(app.launched);
      await openStudioWith(
        page,
        true,
        () => undefined,
        () => {},
      );
      await page.setViewportSize({ width: 1920, height: 1080 });
      const start = onFrameGrid(
        playStart(
          (structuredClone((await savedProject(page)).project) as SavedProjectData).timeline,
        ),
      );
      const at = start + 1000;
      await settle(page);
      const without = await previewPixels(page, at);
      await page.click('[data-tab="elements"]');
      await page.dblclick('[data-studio="library"] [data-add="mods"]');
      const [clip] = modsOf(await savedWhen(page, (timeline) => modsOf(timeline).length === 1));
      const id = clip!.id;
      for (const look of LOOKS) {
        await edit(page, { op: 'setLook', clips: [id], styleId: `builtin:mods.${look}` });
        await edit(page, { op: 'setThemeBase', clips: [id], base: look });
        if (one.spaced === true) {
          await edit(page, { op: 'setThemeItem', clips: [id], item: 'letterSpacing', value: 0.5 });
          await edit(page, {
            op: 'setThemeItem',
            clips: [id],
            item: 'uppercaseLabels',
            value: true,
          });
        }
        if (one.icons === true) {
          const skin = (await invoke(page, 'library.listSkins', {})).find(
            (s) => s.name === ICON_SKIN,
          )!.id;
          await edit(page, { op: 'setModIcons', clips: [id], skinId: skin });
        }
        for (const align of ['right', 'left'] as const) {
          await edit(page, { op: 'setLook', clips: [id], option: { key: 'align', value: align } });
          await settle(page);
          await shoot(page, at, `${one.name}-${look}${align === 'left' ? '-left' : ''}`);
          const box = differing(without, await previewPixels(page, at));
          expect(box, `${one.name} ${look} ${align}`).not.toBeNull();
          // Inside the box; a shadow reaches 3 px past it.
          expect(box!.left).toBeGreaterThanOrEqual(BOX.x - 4);
          expect(box!.right).toBeLessThanOrEqual(BOX.x + BOX.width + 4);
          expect(box!.top).toBeGreaterThanOrEqual(BOX.y - 4);
          expect(box!.bottom).toBeLessThanOrEqual(BOX.y + BOX.height + 4);
          // A letter spacing is part of a text's width, so a spaced text ends that far early.
          const spacing = one.spaced === true ? 14 : 0;
          if (align === 'right') {
            expect(box!.right, `${one.name} ${look} right end`).toBeGreaterThanOrEqual(
              BOX.x + BOX.width - SHORT[look] - spacing,
            );
          } else {
            expect(box!.left, `${one.name} ${look} left end`).toBeLessThanOrEqual(BOX.x + 5);
          }
        }
        await edit(page, { op: 'setLook', clips: [id], option: { key: 'align', value: 'right' } });
      }
      expect((await savedTimeline(page)).video.length).toBeGreaterThan(0);
    }, 300_000);
  }
});
