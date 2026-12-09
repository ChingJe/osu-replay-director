// End-to-end check that the {skin} of a text is the name of the skin drawn at the moment of the
// text: a play cut into two playfield clips of two skins, a text writing {skin} over both. The
// preview shows each part with its skin's name (the same pixels as a text that writes that name),
// and an export of the range draws the preview's pictures bit for bit.
import { elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;
let textId = '';

/** Where the play is cut: the first part is the first two seconds of the range. */
const CUT_MS = 2000;
const SPAN_MS = 4000;
/** A moment in each part. */
const IN_FIRST = CUT_MS / 2;
const IN_SECOND = CUT_MS + CUT_MS / 2;
/** The skins of the two parts. */
const FIRST_SKIN = 'builtin:clean';
const SECOND_SKIN = 'builtin:flat';
const names: Record<string, string> = {};

/** Applies `change` to the open project. */
async function edit(change: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

const timelineNow = async (): Promise<EditTimeline> => (await savedProject(page)).project.timeline;

/** The preview shows its exact frame again after the project changed. */
const settled = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

/** Clears the selection (a click on the black), which the monitor draws over the picture. */
async function clearSelection(): Promise<void> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  await page.mouse.click(stage.x + 6, stage.y + 6);
}

/** Makes the text clip write `text`, and the preview draw it. */
async function write(text: string): Promise<void> {
  await edit({ op: 'setLook', clips: [textId], option: { key: 'text', value: text } });
  await savedWhen(
    page,
    (t) => elementClipsOf(t).find((c) => c.id === textId)?.options.text === text,
  );
  await settled();
  await clearSelection();
}

/** What the preview draws at `at` ms into the range. */
const hashAt = (at: number): Promise<string> => previewHash(page, from + at);

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
  // The range of the export is marked in the project, so the studio is opened again on it.
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + SPAN_MS };
    },
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  for (const skin of await invoke(page, 'library.listSkins', {})) names[skin.id] = skin.name;
  // The play cut in two, the second part in another skin.
  const [whole] = playfieldClipsOf(await timelineNow());
  await edit({ op: 'split', clips: [whole!.id], at: from + CUT_MS, alone: true });
  const parts = playfieldClipsOf(
    await savedWhen(page, (t) => playfieldClipsOf(t).length === 2),
  ).sort((a, b) => a.start - b.start);
  await edit({ op: 'setPlayfieldLook', clips: [parts[0]!.id], patch: { skinId: FIRST_SKIN } });
  await edit({ op: 'setPlayfieldLook', clips: [parts[1]!.id], patch: { skinId: SECOND_SKIN } });
  // A text over the whole range.
  const known = new Set(elementClipsOf(await timelineNow()).map((clip) => clip.id));
  await edit({ op: 'addElement', type: 'text', at: from });
  const added = elementClipsOf(
    await savedWhen(page, (t) => elementClipsOf(t).some((clip) => !known.has(clip.id))),
  ).find((clip) => !known.has(clip.id))!;
  textId = added.id;
  await edit({ op: 'trim', clips: [textId], edge: 'end', to: from + SPAN_MS, alone: false });
  await write('{skin}');
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the skin a text writes', () => {
  it('knows the two skins by two different names', () => {
    expect(names[FIRST_SKIN]).toBeTruthy();
    expect(names[SECOND_SKIN]).toBeTruthy();
    expect(names[FIRST_SKIN]).not.toBe(names[SECOND_SKIN]);
  });

  it('is, in the preview, the name of the skin of the part drawn at the moment', async () => {
    const first = await hashAt(IN_FIRST);
    const second = await hashAt(IN_SECOND);
    await write(names[FIRST_SKIN]!);
    const firstName = await hashAt(IN_FIRST);
    const secondUnderFirstName = await hashAt(IN_SECOND);
    await write(names[SECOND_SKIN]!);
    const firstUnderSecondName = await hashAt(IN_FIRST);
    const secondName = await hashAt(IN_SECOND);
    // Each part writes its own skin's name …
    expect(first).toBe(firstName);
    expect(second).toBe(secondName);
    // … and not the other's (the words look different, so the pictures do).
    expect(first).not.toBe(firstUnderSecondName);
    expect(second).not.toBe(secondUnderFirstName);
    await write('{skin}');
  });
});

describeWithFfmpeg('the pictures of the export', () => {
  it('are the preview’s, bit for bit, in both parts', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'first part', at: IN_FIRST },
        { name: 'second part', at: IN_SECOND },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
