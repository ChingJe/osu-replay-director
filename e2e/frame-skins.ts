// Real skins in a frame case: importing skin files of the local data folder into the app's library,
// and giving the later part of a project that was cut in two a second skin, with the editor's own
// edits (the project files an earlier version stored name one skin for the whole video).
import path from 'node:path';
import { clipEnd, playfieldClipsOf } from '@ord/core/edit';
import type { AnyClip, EditTimeline, TimelineEdit } from '@ord/core/edit';
import { clipHasSkin } from '@ord/core/edit';
import type { Page } from 'playwright';
import { LOCAL_DIR } from '../test-support/local-data.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { savedWhen } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

/** The id of the skin the library lists that is not in `known`; the import of one file adds one. */
async function newSkinId(page: Page, known: ReadonlySet<string>): Promise<string> {
  const skin = await untilValue(
    async () => (await invoke(page, 'library.listSkins', {})).find((s) => !known.has(s.id)),
    (found) => found !== undefined,
    { timeoutMs: 120_000, intervalMs: 250 },
  );
  return skin!.id;
}

/**
 * Imports the skin files `files` (relative to the local data folder) through the library's import
 * button, one at a time, and returns the id each got. The library screen must be showing.
 */
export async function importLocalSkins(
  launched: LaunchedApp,
  files: readonly string[],
): Promise<string[]> {
  const { page } = launched;
  const ids: string[] = [];
  for (const file of files) {
    const known = new Set((await invoke(page, 'library.listSkins', {})).map((s) => s.id));
    await answerImportDialog(launched.app, [path.join(LOCAL_DIR, file)]);
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    ids.push(await newSkinId(page, known));
  }
  if (new Set(ids).size !== ids.length) throw new Error('Two of the skin files made one skin');
  return ids;
}

/** Applies `edit` to the open project and throws when the studio refuses it. */
async function edit(page: Page, change: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((e) => window.__ordTestEdit!(e), change);
  if (refused !== null) throw new Error(`The studio refused ${change.op}: ${refused}`);
}

/** The clips of `timeline` with a skin of their own that start at or after `from` ms. */
function skinClipsFrom(timeline: EditTimeline, from: number): AnyClip[] {
  return [...timeline.video, ...timeline.audio]
    .flatMap((track) => track.clips as AnyClip[])
    .filter((clip) => clipHasSkin(clip) && clip.start >= from - 1e-6);
}

/**
 * Gives everything the video shows and plays from the second playfield clip on the skin
 * `skinId`: the skin elements that run across the cut are cut there first, then the playfield,
 * failure, skin element and game sound clips from the cut on take the skin. The project must have
 * two playfield clips (a play cut in two).
 */
export async function giveSecondPartSkin(page: Page, skinId: string): Promise<void> {
  const playfield = playfieldClipsOf((await savedProject(page)).project.timeline);
  if (playfield.length < 2) throw new Error('The project has no play cut in two');
  const cut = playfield[1]!.start;
  const across = [...(await savedProject(page)).project.timeline.video]
    .flatMap((track) => track.clips)
    .filter(
      (clip) =>
        clip.kind === 'element' && clipHasSkin(clip) && clip.start < cut && clipEnd(clip) > cut,
    );
  for (const clip of across)
    await edit(page, { op: 'split', clips: [clip.id], at: cut, alone: true });
  const timeline = await savedWhen(page, (t) => skinClipsFrom(t, cut).length >= across.length + 2);
  const second = skinClipsFrom(timeline, cut);
  await edit(page, { op: 'setClipSkin', clips: second.map((clip) => clip.id), skinId });
  await savedWhen(page, (t) => skinClipsFrom(t, cut).every((clip) => skinIdOf(clip) === skinId));
  // The playback loads the skin again; wait until it is ready.
  await page
    .waitForSelector('.playback[data-state="loading"]', { timeout: 5000 })
    .catch(() => undefined);
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 180_000 });
}

/** The skin a clip with one has. */
function skinIdOf(clip: AnyClip): string | undefined {
  return clip.kind === 'playfield' || clip.kind === 'fail'
    ? clip.look.skinId
    : (clip as { skinId?: string }).skinId;
}
