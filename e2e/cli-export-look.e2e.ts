// End-to-end check that an export started from the command line draws the version of a look
// folder the project names, as an export started in the interface does. A folder of a whole look
// is made from the built-in Arc look in the Layouts tab, its combo style is changed to a large
// white slab, and the project (a replay's) follows it; the project is exported in the interface
// and, with the app closed, from the command line, and a frame of the two videos is compared where
// the slab is. The same is done again after the folder was deleted.
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { SLAB, expectSlab, onlyVideo, openReplayInStudio, runCli } from './cli-export-rig.ts';
import { greyFrame, runExport } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playStart } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import { answerSaveDialog } from './save-dialog.ts';
import {
  openReplayStudio,
  playerJob,
  quickJob,
  savedClipIdsOfType,
  savedElementClip,
} from './studio-elements.ts';

let launched: LaunchedApp;
let replayFile: string;
let slabFrameSeconds: number;
let interfaceVideo: string;
let folder: string;
let draftId: string;

beforeAll(async () => {
  launched = await launchApp();
  const { page } = launched;
  replayFile = await openReplayInStudio(launched);
  folder = path.join(launched.tempDir, 'slab-look');
  await answerSaveDialog(launched.app, folder);
  await page.click('[data-tab="layouts"]');
  await page.click('[data-studio="new-style-folder"]');
  await page.waitForSelector('dialog[data-dialog="new-look-folder"][open]');
  await page.click('dialog[data-dialog="new-look-folder"] [data-select="look-start"] .select__btn');
  await page.click(
    'dialog[data-dialog="new-look-folder"] [data-select="look-start"] [role="option"][data-value="built-in:builtin:arc"]',
  );
  await page.waitForSelector(
    'dialog[data-dialog="new-look-folder"] [data-action="create"]:not([disabled])',
  );
  await page.click('dialog[data-dialog="new-look-folder"] [data-action="create"]');
  await page.waitForSelector('[data-studio="style-folder"]');
  // The layout gives the combo a box of its own; without it the style's place is the element's.
  const layoutFile = path.join(folder, 'layout.json');
  const layout = JSON.parse(await readFile(layoutFile, 'utf8')) as {
    elements: Record<string, { box?: unknown }>;
  };
  delete layout.elements.combo!.box;
  await writeFile(layoutFile, JSON.stringify(layout, null, 2));
  await page.waitForSelector('[data-studio="folder-version"] >> text=Version 2 of 2');
  const file = path.join(folder, 'styles', 'combo', 'style.json');
  const manifest = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  delete manifest.params;
  delete manifest.vars;
  await writeFile(
    file,
    JSON.stringify({ ...manifest, box: SLAB.box, place: SLAB.place, root: SLAB.root }, null, 2),
  );
  await page.waitForSelector('[data-studio="folder-version"] >> text=Version 3 of 3');
  // The look's tracks are the project's now, with clips of their own.
  const [combo] = await savedClipIdsOfType(page, 'combo');
  draftId = (await savedElementClip(page, combo!)).styleId;
  expect(draftId).toMatch(/^draft-.*:combo\./);
  await page.evaluate(() => window.__ordTestFlush?.());
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  const [replay] = await invoke(page, 'library.listReplays', {});
  const sets = await invoke(page, 'library.listBeatmapSets', {});
  await openReplayStudio(page, {
    beatmap: { setId: sets[0]!.id, md5: replay!.beatmapMd5! },
    replay: replay!,
  });
  const saved = await savedProject(page);
  slabFrameSeconds = (playStart(saved.project.timeline) + 1500) / 1000;
  const job = quickJob(await playerJob(page), path.join(launched.tempDir, 'interface-out'), 'v');
  expect(job.look.stylePacks.map((pack) => pack.manifest.id)).toContain(draftId);
  const item = await runExport(page, job);
  expect(item.state).toBe('done');
  interfaceVideo = await onlyVideo(path.join(launched.tempDir, 'interface-out'));
  await launched.app.close();
}, 600_000);

afterAll(async () => {
  await rm(launched.tempDir, { recursive: true, force: true });
});

/** The command line's export of the replay into `out`, and the interface's, to compare. */
async function exported(out: string): Promise<{ here: Buffer; there: Buffer }> {
  const result = await runCli(launched.tempDir, [
    '--export',
    '--out',
    out,
    '--resolution',
    '1280x720',
    '--fps',
    '30',
    replayFile,
  ]);
  expect(result.stderr).not.toContain('could not');
  expect(result.code).toBe(0);
  return {
    here: greyFrame(await onlyVideo(out), slabFrameSeconds),
    there: greyFrame(interfaceVideo, slabFrameSeconds),
  };
}

describeWithFfmpeg('a command line export of a project that follows a look folder', () => {
  it('draws the folder’s version as the export of the interface does', async () => {
    expectSlab(await exported(path.join(launched.tempDir, 'cli-out')));
  }, 320_000);

  it('draws it again after the folder was deleted', async () => {
    await rm(folder, { recursive: true, force: true });
    expectSlab(await exported(path.join(launched.tempDir, 'cli-out-deleted')));
  }, 320_000);
});
