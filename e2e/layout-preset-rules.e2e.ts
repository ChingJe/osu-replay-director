// End-to-end check, on real plays (local data), of the time line rules a layout preset keeps. A
// layout preset is saved from the studio of a first play and its rules made unlike the defaults
// (no player card, a frozen failure effect of 2 s, no music under the results). A new
// project of it, for a play that passed and for one that failed, is not marked as modified; only
// one HUD element moved and saved back leaves the rules of the layout preset as they were; and
// applying the layout preset to a project (a click on its row, then Revert) moves no clip, though
// the layout preset has another length for the results card, which the Modified box lists. A card
// longer than a layout preset can keep is saved at 60 s, which the saving dialog says.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseOsr } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import { stableBeatmapIndex } from '../test-support/osu-songs.ts';
import { importRealPlays } from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { layoutPresetNamed, savedProject, savedProjectWhen } from './saved.ts';
import { openReplayStudio, placeElement, selectClip } from './studio-elements.ts';
import { startNewProjectsFrom } from './settings-start-rows.ts';

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

const SAVE = 'dialog[data-dialog="layout-preset-save"]';
const MODIFIED = '[data-studio="modified"]';
const NAME = 'Rules';

let launched: LaunchedApp;
let page: Page;
let passed: ImportedPlay;
let failed: ImportedPlay;
let another: ImportedPlay;
let stored: StoredLayoutPreset;

/** Where every clip of `timeline` is: its place, length and the part of its source it shows. */
function placesOf(timeline: EditTimeline): unknown[] {
  return [...timeline.video, ...timeline.audio].map((track) =>
    track.clips.map((clip) => {
      const own = clip as { duration?: number; inPoint?: number; outPoint?: number };
      return [
        track.id,
        clip.id,
        clip.start,
        own.duration ?? null,
        own.inPoint ?? null,
        own.outPoint ?? null,
        clip.disabled === true,
      ];
    }),
  );
}

/** The layout preset `stored` with its rules changed by `change`, written to the library. */
async function rewriteRules(
  change: (rules: NonNullable<StoredLayoutPreset['layoutPreset']['parts']['timeline']>) => void,
): Promise<void> {
  const layoutPreset = structuredClone(stored.layoutPreset);
  change(layoutPreset.parts.timeline!);
  await invoke(page, 'layoutPresets.save', { id: stored.id, layoutPreset });
  stored = (await invoke(page, 'layoutPresets.list', {})).find((entry) => entry.id === stored.id)!;
}

/** The Layouts tab of the studio open now, with the layout preset the project is made with shown. */
async function openLayoutsTab(): Promise<void> {
  await page.click('[data-tab="layouts"]');
  await page.waitForSelector(
    `[data-layout-preset="layoutPreset:${stored.id}"][aria-pressed="true"]`,
  );
}

/** Clicks `selector` and waits for the toast that says the layout preset was applied by it. */
async function clickToApply(selector: string): Promise<void> {
  const told = (): Promise<number> =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('.toast')].filter((toast) =>
          toast.textContent?.includes('Applied Rules'),
        ).length,
    );
  // The toast of an earlier apply says the same and is not shown twice: it is let go first.
  await untilValue(told, (now) => now === 0, { timeoutMs: 30_000 });
  await page.click(selector);
  await untilValue(told, (now) => now > 0);
}

/** Whether the status line marks the project as modified from its layout preset. */
const markedModified = (): Promise<boolean> =>
  page.locator('[data-studio="status"] .studio-modified-badge').isVisible();

describeWithLocalData(
  'The rules a layout preset keeps (local data)',
  [
    LOCAL_FILES.replaySetR1Manifest,
    LOCAL_FILES.stableInstall,
    LOCAL_FILES.failedReplaysManifest,
    LOCAL_FILES.osuPaths,
  ],
  () => {
    describeWithFfmpeg('layout preset rules', () => {
      beforeAll(async () => {
        const r1 = localPath(LOCAL_FILES.replaySetR1Manifest);
        const stable = localPath(LOCAL_FILES.stableInstall);
        const manifest = JSON.parse(readFileSync(r1, 'utf8')) as { replays: ManifestReplay[] };
        const songs = path.join(stable, 'Songs');
        const stableReplays = manifest.replays.filter((replay) => replay.client === 'stable');
        const one = stableReplays[0]!;
        const other = stableReplays.find((replay) => replay.osuPath !== one.osuPath)!;
        const failedManifest = JSON.parse(
          readFileSync(localPath(LOCAL_FILES.failedReplaysManifest), 'utf8'),
        ) as { replays: { replayFile: string; reproduced: boolean }[] };
        const lost = failedManifest.replays.find((replay) => replay.reproduced)!;
        const lostFile = path.join(stable, /^stable:(.*)$/.exec(lost.replayFile)![1]!);
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const lostMap = beatmaps.get(parseOsr(readFileSync(lostFile)).beatmapMd5!)!;

        launched = await launchApp();
        page = launched.page;
        await page.setViewportSize({ width: 1600, height: 900 });
        const plays = await importRealPlays(launched, [
          {
            replayFile: path.join(path.dirname(r1), one.replayFile),
            beatmapFile: path.join(songs, one.osuPath),
          },
          { replayFile: lostFile, beatmapFile: lostMap },
          {
            replayFile: path.join(path.dirname(r1), other.replayFile),
            beatmapFile: path.join(songs, other.osuPath),
          },
        ]);
        [passed, failed, another] = [plays[0]!, plays[1]!, plays[2]!];
        // The layout preset: saved from the studio of the first play, its rules then made unlike
        // the defaults (what the studio of a play that passed cannot make: a frozen failure effect).
        await openReplayStudio(page, passed);
        await page.click('[data-tab="layouts"]');
        await page.click('[data-studio="save-layout-preset"]');
        await page.waitForSelector(`${SAVE}[open]`);
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, NAME);
        await page.click(`${SAVE} [data-action="confirm"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
        stored = await layoutPresetNamed(page, NAME);
        // Saving does not choose it: new projects are told to start from it.
        await startNewProjectsFrom(page, `layoutPreset:${stored.id}`);
        await rewriteRules((rules) => {
          rules.intro.playerCard = { enabled: false, duration: 7000 };
          // Unlike the default (continue): a play that failed has no such music to read it from.
          rules.outro.music = 'none';
          rules.failure.style = 'freeze';
          rules.failure.effectMs = 2000;
        });
      }, 300_000);

      afterAll(async () => {
        await launched?.close();
      });

      it('is not marked modified in a new project of it for a play that passed', async () => {
        await openReplayStudio(page, another);
        await openLayoutsTab();
        expect(await page.textContent('[data-studio="status"]')).toContain(NAME);
        expect(await markedModified()).toBe(false);
        expect(await page.locator(MODIFIED).count()).toBe(0);
        // The project is laid out by the rules: no player card, no failure effect.
        const { timeline } = (await savedProject(page)).project;
        const cards = cardClipsOf(timeline);
        expect(cards.some((card) => card.scene === 'playerCard' && !card.disabled)).toBe(false);
        expect(cards.some((card) => card.scene === 'beatmapCard' && !card.disabled)).toBe(true);
      });

      it('is not marked modified in a new project of it for a play that failed', async () => {
        await openReplayStudio(page, failed);
        await openLayoutsTab();
        expect(await page.textContent('[data-studio="status"]')).toContain(NAME);
        expect(await markedModified()).toBe(false);
        expect(await page.locator(MODIFIED).count()).toBe(0);
        // The failure effect is the layout preset's: frozen, for 2 s.
        const { timeline } = (await savedProject(page)).project;
        const fail = timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'fail');
        expect(fail).toMatchObject({ style: 'freeze', duration: 2000 });
      });

      it('keeps every rule of the layout preset when only a HUD element moved and was saved back', async () => {
        await openReplayStudio(page, another);
        await openLayoutsTab();
        const before = structuredClone(stored.layoutPreset.parts.timeline);
        const [health] = elementClipsOf((await savedProject(page)).project.timeline).filter(
          (clip) => clip.type === 'health',
        );
        await selectClip(page, health!.id);
        await placeElement(page, health!.id, 120, 90);
        await page.waitForSelector(MODIFIED);
        const listed = (await page.textContent(MODIFIED)) ?? '';
        expect(listed).toContain('Elements & tracks');
        // Nothing of the rules is listed as changed.
        for (const rule of ['Player card', 'Beatmap card', 'Results', 'music', 'Failure']) {
          expect(listed, rule).not.toContain(rule);
        }
        await page.click('[data-studio="save-to-layout-preset"]');
        await page.waitForSelector(MODIFIED, { state: 'detached' });
        const after = await untilValue(
          () => invoke(page, 'layoutPresets.list', {}),
          (list) =>
            JSON.stringify(
              list.find((entry) => entry.id === stored.id)!.layoutPreset.parts.tracks,
            ) !== JSON.stringify(stored.layoutPreset.parts.tracks),
        );
        stored = after.find((entry) => entry.id === stored.id)!;
        expect(stored.layoutPreset.parts.timeline).toEqual(before);
      });

      it('moves no clip when applied, or reverted, though the results are longer in it', async () => {
        await rewriteRules((rules) => {
          rules.outro.results = { enabled: true, duration: 12_000 };
        });
        // The project, as the studio has it, lists what is different: the results card.
        await page.waitForSelector(MODIFIED);
        const lines = (await page.locator(`${MODIFIED} li`).allTextContents()).map((text) =>
          text.replace(/\s+/g, ' ').trim(),
        );
        expect(lines).toContain('Results: 12 s → 9 s');
        const before = placesOf((await savedProject(page)).project.timeline);
        // A click on the layout preset's row applies it.
        await clickToApply(`[data-layout-preset="layoutPreset:${stored.id}"]`);
        expect(placesOf((await savedProject(page)).project.timeline)).toEqual(before);
        // Reverting takes back the look, not the cards' lengths.
        await clickToApply('[data-studio="revert-layout-preset"]');
        const reverted = await savedProject(page);
        expect(placesOf(reverted.project.timeline)).toEqual(before);
        // The results are still 9 s there, and the box still says so.
        expect(await page.textContent(MODIFIED)).toContain('Results: 12 s → 9 s');
      });

      it('keeps a results card of 61 s at 60 s, says so before saving, and leaves the project', async () => {
        const resultsOf = (timeline: EditTimeline) =>
          cardClipsOf(timeline).find((card) => card.scene === 'results')!;
        const { start } = resultsOf((await savedProject(page)).project.timeline);
        const trimmed = await page.evaluate(
          (to) =>
            window.__ordTestEdit!({
              op: 'trim',
              clips: ['results'],
              edge: 'end',
              to,
              alone: false,
            }),
          start + 61_000,
        );
        expect(trimmed).toBeNull();
        // Trimmed to the frame nearest to 61 s.
        const { duration } = resultsOf((await savedProject(page)).project.timeline);
        expect(duration).toBeGreaterThan(60_900);
        await page.click('[data-studio="save-as-new"]');
        await page.waitForSelector(`${SAVE}[open]`);
        expect(await page.textContent(`${SAVE} [data-save-note="shortened"]`)).toBe(
          'A layout preset keeps a card for at most 60 s: Results.',
        );
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Long card');
        await page.click(`${SAVE} [data-action="confirm"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
        const { id, layoutPreset } = await layoutPresetNamed(page, 'Long card');
        expect(layoutPreset.parts.timeline!.outro.results.duration).toBe(60_000);
        // The project is made to follow what was saved, and the card keeps its length.
        const { project } = await savedProjectWhen(
          page,
          (saved) => saved.project.layoutPresetId === `layoutPreset:${id}`,
        );
        expect(resultsOf(project.timeline).duration).toBe(duration);
      });
    });
  },
);
