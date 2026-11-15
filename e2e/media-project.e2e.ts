// End-to-end check of the Project section of the studio's Media tab: the project's own media
// (the song, the play, its sound, the background, the failure effect of a failed play, the cards)
// listed with a used or not used mark, put back on the time line with Add or by dragging a row onto
// a track, on a free track of the same kind or a new one, never over a clip; one step of the undo
// history each. Screenshots go to test-results/e2e.
import { clipEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import {
  readPlaysManifest,
  playReplayPath,
  stableSongsFolder,
} from '../test-support/plays-manifest.ts';
import { importRealPlays } from './export-run.ts';
import { launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { saveShot } from './shots.ts';
import { openReplayStudio } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import path from 'node:path';

const row = (item: string): string => `[data-project="${item}"]`;
const add = (item: string): string => `${row(item)} [data-project-add]`;

/** What a row says of its use: `used · 2 clips`, `not used`. */
async function useOf(page: Page, item: string): Promise<string> {
  return (await page.locator(`${row(item)} [data-use]`).textContent())!.trim();
}

/** Presses the Add button of a row (it shows while the row is hovered). */
async function press(page: Page, item: string): Promise<void> {
  await page.hover(row(item));
  await page.click(add(item));
}

/** Puts the playhead at video time `ms` with a click on the ruler. */
async function playheadAt(page: Page, ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
}

const clipsOf = (timeline: EditTimeline, track: string) =>
  [...timeline.video, ...timeline.audio].find((candidate) => candidate.id === track)!.clips;
const trackOfClip = (timeline: EditTimeline, kind: string, near: number) =>
  [...timeline.video, ...timeline.audio].find((track) =>
    track.clips.some((clip) => clip.kind === kind && Math.abs(clip.start - near) < 60),
  );

describe('the Project section (Auto)', () => {
  let launched: LaunchedApp;
  let page: Page;

  beforeAll(async () => {
    ({ launched, page } = await launchWithLongMap());
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.click('[data-tab="media"]');
    await page.waitForSelector('[data-bin="media-project"]');
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('lists the project’s own media with how much of the project uses each, and no failure effect for a play that passed', async () => {
    for (const item of [
      'songPreview',
      'songStart',
      'gameplayAudio',
      'playfield',
      'background',
      'playerCard',
      'beatmapCard',
      'results',
    ]) {
      await page.waitForSelector(row(item));
    }
    expect(await page.locator(row('failure')).count()).toBe(0);
    const timeline = await savedTimeline(page);
    expect(await useOf(page, 'beatmapCard')).toBe('used · 1 clip');
    expect(await useOf(page, 'playfield')).toBe('used · 1 clip');
    expect(await useOf(page, 'gameplayAudio')).toBe('used · 1 clip');
    expect(await useOf(page, 'background')).toBe(
      `used · ${timeline.video.find((t) => t.id === 'background')!.clips.length} clips`,
    );
    // The two song rows are one source: they show one number.
    expect(await useOf(page, 'songPreview')).toBe(await useOf(page, 'songStart'));
    await saveShot(page, 'media-project-section');
  });

  it('puts a deleted card back where it was, undoes, and opens a new track where the time is taken', async () => {
    const before = await savedTimeline(page);
    const card = clipsOf(before, 'cards').find(
      (clip) => clip.kind === 'scene' && clip.scene === 'beatmapCard',
    )!;
    await page.locator(`[data-clip="${card.id}"]`).click();
    await page.keyboard.press('Delete');
    await savedWhen(page, (t) => clipsOf(t, 'cards').every((clip) => clip.id !== card.id));
    expect(await useOf(page, 'beatmapCard')).toBe('not used');
    await saveShot(page, 'media-project-not-used');

    await playheadAt(page, card.start + 40);
    await press(page, 'beatmapCard');
    const back = await savedWhen(page, (t) =>
      clipsOf(t, 'cards').some((clip) => clip.kind === 'scene' && clip.scene === 'beatmapCard'),
    );
    expect(back.video.length).toBe(before.video.length);
    expect(await useOf(page, 'beatmapCard')).toBe('used · 1 clip');

    // One step: Undo takes it away again.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) =>
      clipsOf(t, 'cards').every((clip) => !(clip.kind === 'scene' && clip.scene === 'beatmapCard')),
    );
    // The row is drawn again after the saved project changes, a moment later.
    await until(
      () => useOf(page, 'beatmapCard'),
      (text) => text === 'not used',
    );

    // Add twice at the same time: the second finds the cards track busy and opens a new one.
    await press(page, 'beatmapCard');
    await savedWhen(page, (t) =>
      clipsOf(t, 'cards').some((clip) => clip.kind === 'scene' && clip.scene === 'beatmapCard'),
    );
    await press(page, 'beatmapCard');
    const again = await savedWhen(page, (t) => t.video.length === before.video.length + 1);
    const made = again.video.find((track) => !before.video.some((old) => old.id === track.id))!;
    expect(made.name).toBe('Cards');
    expect(made.clips.length).toBe(1);
    expect(again.video.indexOf(made)).toBe(again.video.findIndex((t) => t.id === 'cards') + 1);
    expect(await useOf(page, 'beatmapCard')).toBe('used · 2 clips');
    await saveShot(page, 'media-project-new-track');
    // Nothing that was there moved.
    expect(clipsOf(again, 'playfield')).toEqual(clipsOf(before, 'playfield'));
  });

  it('drags the gameplay audio onto a sound track, and onto a busy one for a new track', async () => {
    // An empty sound track to drop on (the play's sound is about 43 s: the others are busy).
    const before = await savedTimeline(page);
    await page.locator('[data-act="add-audio"]').first().click();
    const withTrack = await savedWhen(page, (t) => t.audio.length === before.audio.length + 1);
    const empty = withTrack.audio.find(
      (track) => !before.audio.some((old) => old.id === track.id),
    )!;
    const lane = page.locator(`[data-lane="${empty.id}"]`);
    await lane.scrollIntoViewIfNeeded();
    const box = (await lane.boundingBox())!;
    const x = await xOfTime(page, 12_000);
    await page.locator(row('gameplayAudio')).dragTo(lane, {
      targetPosition: { x: x - box.x, y: box.height / 2 },
    });
    const dropped = await savedWhen(page, (t) =>
      clipsOf(t, empty.id).some((clip) => clip.kind === 'gameplayAudio'),
    );
    const clip = clipsOf(dropped, empty.id).find((entry) => entry.kind === 'gameplayAudio')!;
    expect(dropped.audio.length).toBe(withTrack.audio.length);
    expect(Math.abs(clip.start - 12_000)).toBeLessThan(40);
    expect(clip).toMatchObject({ part: 'play' });
    expect(await useOf(page, 'gameplayAudio')).toBe('used · 2 clips');

    // Over the play's own sound: busy, so it goes on a new track after the last game sound track.
    const game = page.locator('[data-lane="gameplay-audio"]');
    await game.scrollIntoViewIfNeeded();
    const gameBox = (await game.boundingBox())!;
    await page.locator(row('gameplayAudio')).dragTo(game, {
      targetPosition: { x: (await xOfTime(page, 14_000)) - gameBox.x, y: gameBox.height / 2 },
    });
    const third = await savedWhen(page, (t) => t.audio.length === dropped.audio.length + 1);
    const made = third.audio.find((track) => !dropped.audio.some((old) => old.id === track.id))!;
    expect(made.name).toBe('Gameplay audio');
    expect(made.clips).toHaveLength(1);
    await saveShot(page, 'media-project-dragged');
  });

  it('adds the playfield and the background over the whole play on tracks that are free or new', async () => {
    const before = await savedTimeline(page);
    const playfield = clipsOf(before, 'playfield')[0]!;
    if (playfield.kind !== 'playfield') throw new Error('expected a playfield clip');
    // The playhead: a click on the ruler, clear of the track headers at the left.
    await playheadAt(page, 14_000);
    await press(page, 'playfield');
    const withPlay = await savedWhen(page, (t) => t.video.length === before.video.length + 1);
    const made = withPlay.video.find((track) => !before.video.some((old) => old.id === track.id))!;
    const clip = made.clips[0]!;
    expect(Math.abs(clip.start - 14_000)).toBeLessThan(60);
    expect(clip).toMatchObject({
      kind: 'playfield',
      inPoint: playfield.inPoint,
      outPoint: playfield.outPoint,
    });
    expect(made.name).toBe('Playfield');
    expect(await useOf(page, 'playfield')).toBe('used · 2 clips');

    await press(page, 'background');
    const withBackground = await savedWhen(
      page,
      (t) => t.video.length === withPlay.video.length + 1,
    );
    const background = withBackground.video.find(
      (track) => !withPlay.video.some((old) => old.id === track.id),
    )!;
    expect(background.name).toBe('Background');
    const length = clipEnd(background.clips[0]!, 1) - background.clips[0]!.start;
    expect(length).toBeCloseTo((playfield.outPoint - playfield.inPoint) / before.clockRate, 3);
    await saveShot(page, 'media-project-play-background');
  });

  it('adds the song from its preview point to its end, under no card', async () => {
    const before = await savedTimeline(page);
    await playheadAt(page, 14_000);
    await press(page, 'songPreview');
    const after = await savedWhen(
      page,
      (t) =>
        t.audio.flatMap((track) => track.clips).filter((c) => c.kind === 'song').length >
        before.audio.flatMap((track) => track.clips).filter((c) => c.kind === 'song').length,
    );
    const track = trackOfClip(after, 'song', 14_000)!;
    expect(track.name).toBe('Card music');
    const song = track.clips.find(
      (clip) => clip.kind === 'song' && Math.abs(clip.start - 14_000) < 60,
    )!;
    expect(song).toMatchObject({ kind: 'song', speed: 'normal' });
    expect(after.links).toEqual(before.links);
  });
});

describeWithLocalData(
  'the failure effect row (a failed replay)',
  [LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    let launched: LaunchedApp;
    let page: Page;

    beforeAll(async () => {
      const manifest = await readPlaysManifest();
      const failed = manifest.cases.find((entry) => entry.failed === true);
      if (failed === undefined) throw new Error('The manifest has no failed play');
      launched = await launchApp();
      page = launched.page;
      const [imported] = await importRealPlays(launched, [
        {
          replayFile: playReplayPath(failed.replayFile),
          beatmapFile: path.join(stableSongsFolder(), failed.osuPath),
        },
      ]);
      await openReplayStudio(page, imported!);
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.click('[data-tab="media"]');
      await page.waitForSelector('[data-bin="media-project"]');
    }, 300_000);

    afterAll(async () => {
      await launched?.close();
    });

    it('is listed, and puts the effect back with its sound, linked', async () => {
      await page.waitForSelector(row('failure'));
      expect(await useOf(page, 'failure')).toBe('used · 1 clip');
      const before = await savedTimeline(page);
      const fail = clipsOf(before, 'playfield').find((clip) => clip.kind === 'fail')!;
      await page.locator(`[data-clip="${fail.id}"]`).click();
      await page.keyboard.press('Delete');
      await savedWhen(page, (t) => clipsOf(t, 'playfield').every((clip) => clip.kind !== 'fail'));
      expect(await useOf(page, 'failure')).toBe('not used');
      await playheadAt(page, fail.start);
      await press(page, 'failure');
      const after = await savedWhen(page, (t) =>
        clipsOf(t, 'playfield').some((clip) => clip.kind === 'fail'),
      );
      const effect = clipsOf(after, 'playfield').find((clip) => clip.kind === 'fail')!;
      const sound = clipsOf(after, 'gameplay-audio').find(
        (clip) => clip.kind === 'gameplayAudio' && clip.part === 'fail',
      )!;
      expect(
        after.links.some((link) => link.clips.includes(effect.id) && link.clips.includes(sound.id)),
      ).toBe(true);
      expect(await useOf(page, 'failure')).toBe('used · 1 clip');
      await saveShot(page, 'media-project-failure');
    });
  },
);
