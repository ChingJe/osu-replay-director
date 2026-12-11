// End-to-end check that two playfield clips of one project draw with their own skins: the
// Skin row of the Inspector changes the picture of that clip in the preview and of no other clip,
// and an export of the same range draws the same pictures (bit for bit) as the preview. On the
// same two clips, the {skin} of a text is the name of the skin drawn at the moment of the text:
// the preview shows each part with its skin's name (the same pixels as a text that writes that
// name), and an export of the range draws the preview's pictures bit for bit.
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { chooseClipSkin, waitForInspector } from './inspector.ts';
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
import { clickClip } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;

/** Where the play is cut: the first clip is the first two seconds of the range. */
const CUT_MS = 2000;
const SPAN_MS = 4000;

/** The playfield clips of a saved time line, in time order. */
function playClips(timeline: EditTimeline): PlayfieldClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is PlayfieldClip => clip.kind === 'playfield')
    .sort((a, b) => a.start - b.start);
}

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
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the skin of a playfield clip', () => {
  it('draws that clip with the skin the Inspector names, and no other clip', async () => {
    const refused = await page.evaluate(
      ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
      [playClips(await savedTimeline(page))[0]!.id, from + CUT_MS] as const,
    );
    expect(refused).toBeNull();
    const [first, second] = playClips(await savedWhen(page, (t) => playClips(t).length === 2));
    expect([first!.look.skinId, second!.look.skinId]).toEqual(['builtin:clean', 'builtin:clean']);
    const inFirst = from + CUT_MS / 2;
    const inSecond = from + CUT_MS + CUT_MS / 2;
    const firstBefore = await previewHash(page, inFirst);
    const secondBefore = await previewHash(page, inSecond);

    await clickClip(page, second!.id);
    await waitForInspector(page, [second!.id]);
    await chooseClipSkin(page, 'builtin:flat');
    const after = playClips(
      await savedWhen(page, (t) => playClips(t)[1]!.look.skinId === 'builtin:flat'),
    );
    expect(after[0]!.look.skinId).toBe('builtin:clean');
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);

    // A selected clip is drawn on the monitor: clear the selection (a click on the black).
    const stage = (await page.locator('.playback-stage').boundingBox())!;
    await page.mouse.click(stage.x + 6, stage.y + 6);
    expect(await previewHash(page, inSecond)).not.toBe(secondBefore);
    expect(await previewHash(page, inFirst)).toBe(firstBefore);
  });
});

describeWithFfmpeg('the skins of two clips in an export', () => {
  it('are drawn as the preview draws them, bit for bit, in both clips', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'first clip', at: CUT_MS / 2 },
        { name: 'second clip', at: CUT_MS + CUT_MS / 2 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);
    expect(render.errors).toEqual([]);
  }, 900_000);
});

/** The skins of the two parts, as the first test of this file left them. */
const FIRST_SKIN = 'builtin:clean';
const SECOND_SKIN = 'builtin:flat';
/** A moment in each part. */
const IN_FIRST = CUT_MS / 2;
const IN_SECOND = CUT_MS + CUT_MS / 2;
const names: Record<string, string> = {};
let textId = '';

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

describe('the skin a text writes', () => {
  beforeAll(async () => {
    for (const skin of await invoke(page, 'library.listSkins', {})) names[skin.id] = skin.name;
    // A text over the whole range, on the play cut in two by the tests above.
    const known = new Set(elementClipsOf(await timelineNow()).map((clip) => clip.id));
    await edit({ op: 'addElement', type: 'text', at: from });
    const added = elementClipsOf(
      await savedWhen(page, (t) => elementClipsOf(t).some((clip) => !known.has(clip.id))),
    ).find((clip) => !known.has(clip.id))!;
    textId = added.id;
    await edit({ op: 'trim', clips: [textId], edge: 'end', to: from + SPAN_MS, alone: false });
    await write('{skin}');
  }, 120_000);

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
