// End-to-end check that each clip is drawn and heard with its own skin, in the preview and in an
// export of the same range:
//  - two skin elements (the halves of a split score): changing the Skin of one changes the picture
//    where it is drawn and no other picture;
//  - a failure effect whose look has another skin than the gameplay clip draws its frozen play in
//    its own skin;
//  - two game sound clips (the halves of a split) with two skins mix each part's hit sounds from
//    its own skin: the audio hash of each window of the export is the one of an export whose
//    clips both have that skin;
//  - the pictures of the export are the preview's, bit for bit.
import { elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { AnyClip, EditTimeline, ElementClip, GameplayAudioClip } from '@ord/core/edit';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { gameSoundClips } from '../test-support/game-sound-clips.ts';
import { toneWav } from '../test-support/sounds.ts';
import { exportEnd, renderWindowOf } from './export-run.ts';
import { chooseClipSkin, waitForInspector } from './inspector.ts';
import { answerImportDialog, invoke } from './launch.ts';
import { untilValue } from './timing.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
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
import { savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;

/** Where the clips are cut: the first part is the first two seconds of the range. */
const CUT_MS = 2000;
const SPAN_MS = 6000;
/** Where the game sound is cut: hit sounds are heard in both parts. */
const SOUND_CUT_MS = 3000;
/** The failure effect covers the last second of the range (it winds the music down, so no sound is compared there). */
const FAIL_AT = 5000;
const FAIL_MS = 1000;
/** The two skins that are told apart by what their hit sounds sound like. */
const TONES = [
  { name: 'Tone Low', frequency: 330 },
  { name: 'Tone High', frequency: 990 },
] as const;
/** The hit sound files of a skin: every kind of hit in every set of samples. */
const HIT_SOUNDS = ['normal', 'soft', 'drum'].flatMap((set) =>
  ['hitnormal', 'hitclap', 'hitwhistle', 'hitfinish'].map((hit) => `${set}-${hit}.wav`),
);

/** The id of an imported skin, by the name it was imported with. */
const skinIds: Record<string, string> = {};

const clipsOf = (timeline: EditTimeline): AnyClip[] =>
  [...timeline.video, ...timeline.audio].flatMap((track) => track.clips as AnyClip[]);

/** Applies `change` to the open project. */
async function edit(change: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

/** The saved time line now. */
const timelineNow = async (): Promise<EditTimeline> => (await savedProject(page)).project.timeline;

/** The preview shows its exact frame again after the project changed. */
const settled = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  // Two skins whose hit sounds are tones of two pitches.
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const files: string[] = [];
  for (const tone of TONES) {
    const file = path.join(picked, `${tone.name}.osk`);
    await writeFile(
      file,
      makeZip([
        { name: 'skin.ini', data: `[General]\nName: ${tone.name}\nAuthor: e2e\n` },
        ...HIT_SOUNDS.map((name) => ({
          name,
          data: toneWav(150, { frequency: tone.frequency, amplitude: 0.6, sampleRate: 44_100 }),
        })),
      ]),
    );
    files.push(file);
  }
  await answerImportDialog(launched.app, files);
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  // The import takes a moment: the library lists the skins once it is done.
  await untilValue(
    () => invoke(page, 'library.listSkins', {}),
    (listed) => TONES.every((tone) => listed.some((skin) => skin.name === tone.name)),
    { timeoutMs: 60_000 },
  );
  for (const skin of await invoke(page, 'library.listSkins', {})) skinIds[skin.name] = skin.id;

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
  await settled();
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The skin elements of the time line that draw the score with the skin's digits. */
const scores = (timeline: EditTimeline): ElementClip[] =>
  elementClipsOf(timeline)
    .filter((clip) => clip.styleId === 'builtin:score.skin')
    .sort((a, b) => a.start - b.start);

/** Clears the selection (a click on the black), which the monitor draws over the picture. */
async function clearSelection(): Promise<void> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  await page.mouse.click(stage.x + 6, stage.y + 6);
}

describe('the skin of one of two skin elements', () => {
  const inFirst = () => from + CUT_MS / 2;
  const inSecond = () => from + CUT_MS + CUT_MS / 2;

  it('changes the picture where that clip is drawn and no other', async () => {
    const [whole] = scores(await timelineNow());
    expect(whole).toBeDefined();
    await edit({ op: 'split', clips: [whole!.id], at: from + CUT_MS, alone: true });
    const [first, second] = scores(await savedWhen(page, (t) => scores(t).length === 2));
    expect(first!.skinId).toBe(second!.skinId);
    await settled();
    await clearSelection();
    const firstBefore = await previewHash(page, inFirst());
    const secondBefore = await previewHash(page, inSecond());

    await clickClip(page, second!.id);
    await waitForInspector(page, [second!.id]);
    await chooseClipSkin(page, 'builtin:flat');
    const after = scores(await savedWhen(page, (t) => scores(t)[1]?.skinId === 'builtin:flat'));
    expect(after[0]!.skinId).toBe(first!.skinId);
    await settled();
    await clearSelection();
    expect(await previewHash(page, inSecond())).not.toBe(secondBefore);
    expect(await previewHash(page, inFirst())).toBe(firstBefore);
  });
});

describe('the playback screen', () => {
  /** The pixels of the picture the playback screen shows. */
  const picture = (): Promise<Buffer> =>
    page.locator('.playback-stage canvas:visible').first().screenshot();

  /** The picture of the moment `offset` ms after the play starts, the playback screen paused there. */
  async function pictureAt(offset: number): Promise<Buffer> {
    const [clip] = playfieldClipsOf(await timelineNow());
    const state = await waitForPlayback(page, () => true);
    await clickTimeline(page, clip!.inPoint + (from + offset - clip!.start), state.range);
    return picture();
  }

  /** Shows the playback screen (paused) for `show`, and back to the studio. */
  async function onPlaybackScreen<T>(show: () => Promise<T>): Promise<T> {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    try {
      return await show();
    } finally {
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
    }
  }

  it('draws each skin element in its own clip’s skin', async () => {
    const [first, second] = scores(await timelineNow());
    const inFirst = CUT_MS / 2;
    const inSecond = CUT_MS + CUT_MS / 2;
    const skinOfSecond = async (skinId: string): Promise<void> => {
      await edit({ op: 'setClipSkin', clips: [second!.id], skinId });
      await savedWhen(page, (t) => scores(t)[1]?.skinId === skinId);
      await settled();
    };
    // Both parts in the skin of the playfield …
    await skinOfSecond(first!.skinId!);
    const [sameFirst, sameSecond] = await onPlaybackScreen(async () => [
      await pictureAt(inFirst),
      await pictureAt(inSecond),
    ]);
    // … then the second part in another skin: its picture changes, the first part's does not.
    await skinOfSecond('builtin:flat');
    const [otherFirst, otherSecond] = await onPlaybackScreen(async () => {
      // The skin is loaded for the screen a moment after it is ready: wait for the picture to change.
      const changed = await untilValue(
        () => pictureAt(inSecond),
        (now) => !now.equals(sameSecond),
        { timeoutMs: 60_000, intervalMs: 500 },
      );
      return [await pictureAt(inFirst), changed];
    });
    expect(otherFirst.equals(sameFirst)).toBe(true);
    expect(otherSecond.equals(sameSecond)).toBe(false);
  });
});

describe('the look of a failure effect', () => {
  it('draws the frozen play in the effect’s own look, not the gameplay clip’s', async () => {
    const timeline = await timelineNow();
    await edit({ op: 'addTrack', kind: 'video', index: timeline.video.length, group: null });
    const track = (await timelineNow()).video.at(-1)!;
    await edit({
      op: 'addClip',
      track: track.id,
      clip: {
        kind: 'fail',
        start: from + FAIL_AT,
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        style: 'classic',
        duration: FAIL_MS,
        theme: elementClipsOf(timeline)[0]!.theme,
        transform: {
          rect: null,
          position: { value: [0, 0], keys: [] },
          scale: { value: 1, keys: [] },
          rotation: { value: 0, keys: [] },
          opacity: { value: 1, keys: [] },
          crop: { value: [0, 0, 0, 0], keys: [] },
        },
        look: playfieldClipsOf(timeline)[0]!.look,
      },
    });
    const fail = clipsOf(await timelineNow()).find((clip) => clip.kind === 'fail')!;
    await settled();
    await clearSelection();
    const at = from + FAIL_AT + FAIL_MS / 2;
    const same = await previewHash(page, at);
    // Another skin on the effect alone: its frozen play is drawn with that skin.
    await edit({
      op: 'setPlayfieldLook',
      clips: [fail.id],
      patch: { skinId: 'builtin:flat' },
    });
    await settled();
    expect(await previewHash(page, at)).not.toBe(same);
    // The gameplay clip before it keeps its picture.
    const playfield = playfieldClipsOf(await timelineNow());
    expect(playfield.every((clip) => clip.look.skinId === 'builtin:clean')).toBe(true);
  });
});

describeWithFfmpeg('the pictures of the export', () => {
  it('are the preview’s, bit for bit, for the two skin elements and the failure effect', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'first score', at: CUT_MS / 2 },
        { name: 'second score', at: CUT_MS + CUT_MS / 2 },
        { name: 'failure effect', at: FAIL_AT + FAIL_MS / 2 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(3);
    expect(render.errors).toEqual([]);
  }, 900_000);
});

/** The samples of `windows` ([from, to) in ms of the export) of the mix of export `id`, both channels one after the other. */
async function windowSamples(
  id: string,
  windows: readonly (readonly [number, number])[],
): Promise<number[][]> {
  return renderWindowOf(page).evaluate(
    ([jobId, spans]) => {
      const mix = window.__ordTestExports?.exports[jobId as string]?.audioPcm?.mix;
      if (mix === undefined) throw new Error('The export kept no samples of its mix');
      return (spans as [number, number][]).map(([start, end]) => {
        const first = Math.round((start * mix.sampleRate) / 1000);
        const last = Math.round((end * mix.sampleRate) / 1000);
        return mix.channels.flatMap((channel) => [...channel.subarray(first, last)]);
      });
    },
    [id, windows] as const,
  );
}

/**
 * How far `a` is from `b` once `a` is given the gain that fits best (the mix is scaled by the
 * loudness it was measured at, which depends on the sounds in it): the energy of what is left, as
 * a share of the energy of `a`. 0 for the same sound at another level.
 */
function mismatch(a: readonly number[], b: readonly number[]): number {
  let ab = 0;
  let bb = 0;
  let aa = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i]! * b[i]!;
    bb += b[i]! * b[i]!;
    aa += a[i]! * a[i]!;
  }
  const gain = bb === 0 ? 0 : ab / bb;
  return aa === 0 ? 0 : Math.max(0, aa - gain * ab) / aa;
}

/** Exports the marked range through the dialog and resolves to the id of the finished job. */
async function exportMarks(): Promise<string> {
  await page.evaluate(() => localStorage.setItem('ordTestKeepAudio', '1'));
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
  await page.click('#export-start');
  const warned = await page
    .waitForSelector('dialog[data-dialog="offline"][open]', { timeout: 5000 })
    .catch(() => null);
  if (warned !== null) await page.click('[data-offline-action="export"]');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
  const item = await exportEnd(page, queued.id);
  if (item.state !== 'done') throw new Error(`The export ended ${item.state}: ${item.error}`);
  return item.id;
}

describeWithFfmpeg('the game sound of two clips in an export', () => {
  /** The mismatch of the same sound at another level (rounding only), and of another skin's. */
  const SAME = 1e-6;
  const MUCH = 1e-3;
  // The first part is cut a little short and the second starts a little after the cut, so that a
  // hit sound that rings over the cut is in neither window.
  const WINDOWS = [
    [0, SOUND_CUT_MS - 100],
    [SOUND_CUT_MS + 500, FAIL_AT - 100],
  ] as const;

  /** The game sound clips of the project, in time order. */
  const sounds = async (): Promise<GameplayAudioClip[]> =>
    gameSoundClips(await timelineNow())
      .filter((clip) => clip.part === 'play')
      .sort((a, b) => a.start - b.start);

  /** Gives the two parts the skins named, and exports; resolves to the samples of each window. */
  async function heard(first: string, second: string): Promise<number[][]> {
    const [one, two] = await sounds();
    // An edit that changes nothing is refused.
    if (one!.skinId !== skinIds[first]) {
      await edit({ op: 'setClipSkin', clips: [one!.id], skinId: skinIds[first]! });
    }
    if (two!.skinId !== skinIds[second]) {
      await edit({ op: 'setClipSkin', clips: [two!.id], skinId: skinIds[second]! });
    }
    await savedWhen(page, (t) => {
      const now = gameSoundClips(t)
        .filter((clip) => clip.part === 'play')
        .sort((a, b) => a.start - b.start);
      return (
        now.length === 2 && now[0]!.skinId === skinIds[first] && now[1]!.skinId === skinIds[second]
      );
    });
    return windowSamples(await exportMarks(), WINDOWS);
  }

  it('mixes each part’s hit sounds from its own skin, as an export of that skin alone does', async () => {
    const [whole] = await sounds();
    expect(whole).toBeDefined();
    await edit({ op: 'split', clips: [whole!.id], at: from + SOUND_CUT_MS, alone: true });
    await savedWhen(
      page,
      (t) => gameSoundClips(t).filter((clip) => clip.part === 'play').length === 2,
    );
    // Only the skins' samples are heard.
    for (const clip of await sounds())
      await edit({ op: 'setHitsounds', clips: [clip.id], ignore: true });
    const [low, high] = TONES.map((tone) => tone.name);
    const mixed = await heard(low!, high!);
    const allLow = await heard(low!, low!);
    const allHigh = await heard(high!, high!);
    // The skins sound different in each window (so the windows tell them apart) …
    expect(mismatch(allLow[0]!, allHigh[0]!)).toBeGreaterThan(MUCH);
    expect(mismatch(allLow[1]!, allHigh[1]!)).toBeGreaterThan(MUCH);
    // … and each part of the mixed export is that skin's.
    expect(mismatch(mixed[0]!, allLow[0]!)).toBeLessThan(SAME);
    expect(mismatch(mixed[1]!, allHigh[1]!)).toBeLessThan(SAME);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
