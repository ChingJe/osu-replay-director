// End-to-end check that an export started from the command line draws the style of a watched
// folder, as an export started in the interface does. A folder is made from a combo style, its
// style is changed to a large white slab, and the combo of a replay's project is drawn in it; the
// project is exported in the interface and, with the app closed, from the command line, and a
// frame of the two videos is compared where the slab is. The same is done again after the folder
// was deleted and the program started again: the project keeps drawing the version it was made in.
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { greyFrame, runExport } from './export-run.ts';
import { playStart } from './preview-rig.ts';
import {
  openReplayStudio,
  playerJob,
  quickJob,
  savedClipIdsOfType,
  savedElementClip,
  selectClip,
} from './studio-elements.ts';
import { chooseStyleMenuItem } from './style-menu.ts';
import { savedProject } from './saved.ts';
import { SLAB, expectSlab, onlyVideo, openReplayInStudio, runCli } from './cli-export-rig.ts';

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
  // The combo element is drawn in a style of a folder made from a combo style, which is then
  // saved as the slab: by the interface, as a person does it.
  const [combo] = await savedClipIdsOfType(page, 'combo');
  const refused = await page.evaluate(
    ([id, styleId]) =>
      window.__ordTestEdit!({ op: 'setLook', clips: [id as string], styleId: styleId as string }),
    [combo, 'builtin:combo.small'],
  );
  expect(refused).toBeNull();
  await selectClip(page, combo!);
  folder = path.join(launched.tempDir, 'slab-folder');
  await answerSaveDialog(launched.app, folder);
  await chooseStyleMenuItem(page, 'new-style-folder');
  await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
  await page.click('dialog[data-dialog="new-style-folder"] [data-action="create"]');
  await page.waitForSelector('[data-studio="style-folder"]');
  const file = path.join(folder, 'style.json');
  const manifest = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  delete manifest.params;
  delete manifest.vars;
  await writeFile(
    file,
    JSON.stringify({ ...manifest, box: SLAB.box, place: SLAB.place, root: SLAB.root }, null, 2),
  );
  await page.waitForSelector('[data-studio="folder-version"] >> text=Version 2 of 2');
  draftId = (await savedElementClip(page, combo!)).styleId;
  expect(draftId).toMatch(/^draft-/);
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
  // The export of the interface: the whole video at the size and rate the command line is given.
  const job = quickJob(await playerJob(page), path.join(launched.tempDir, 'interface-out'), 'v');
  expect(job.look.stylePacks.map((pack) => pack.manifest.id)).toEqual([draftId]);
  const item = await runExport(page, job);
  expect(item.state).toBe('done');
  interfaceVideo = await onlyVideo(path.join(launched.tempDir, 'interface-out'));
  // Closed so that the command line has the library to itself; the folders stay.
  await launched.app.close();
}, 600_000);

afterAll(async () => {
  await rm(launched.tempDir, { recursive: true, force: true });
});

/** The command line's export of the replay into `out`, and what it drew where the slab is. */
async function exportedSlab(out: string): Promise<{ here: Buffer; there: Buffer }> {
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

describeWithFfmpeg('a command line export of a project drawn in the style of a folder', () => {
  it('draws the folder’s style as the export of the interface does', async () => {
    expectSlab(await exportedSlab(path.join(launched.tempDir, 'cli-out')));
  }, 320_000);

  it('draws it again after the folder was deleted and the program started again', async () => {
    await rm(folder, { recursive: true, force: true });
    expectSlab(await exportedSlab(path.join(launched.tempDir, 'cli-out-deleted')));
  }, 320_000);
});
