// Real skins in a frame case: importing skin files of the local data folder into the app's library,
// and giving the later part of a project that was cut in two a second skin, with the editor's own
// edits (the project files an earlier version stored name one skin for the whole video).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { clipEnd, playfieldClipsOf, shapeOf } from '@ord/core/edit';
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
    if (!existsSync(path.join(LOCAL_DIR, file))) {
      throw new Error(`The skin file ${file} is not in the local data folder`);
    }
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
    .filter((clip) => clipHasSkin(clip, shapeOf(timeline)) && clip.start >= from - 1e-6);
}

/**
 * Cuts the play in two at video time `at`: the playfield clip, and the clips linked to it (the
 * game sound), are split there.
 */
export async function splitPlayAt(page: Page, at: number): Promise<void> {
  const [playfield] = playfieldClipsOf((await savedProject(page)).project.timeline);
  if (playfield === undefined) throw new Error('The project has no playfield clip');
  await edit(page, { op: 'split', clips: [playfield.id], at, alone: false });
  await savedWhen(page, (t) => playfieldClipsOf(t).length >= 2);
}

/**
 * Gives every clip that has a skin and starts at or after video time `from` the skin `skinId`
 * (the playfield, failure effect, skin element and game sound clips); the skin elements that run
 * across `from` are cut there first, so that only their later part changes. Waits until the
 * playback has loaded the skin. Throws unless a clip of each kind in `required` takes it.
 */
export async function giveSkinFrom(
  page: Page,
  from: number,
  skinId: string,
  required: readonly AnyClip['kind'][] = ['playfield'],
): Promise<void> {
  const before = (await savedProject(page)).project.timeline;
  const across = before.video
    .flatMap((track) => track.clips)
    .filter(
      (clip) =>
        clip.kind === 'element' &&
        clipHasSkin(clip, shapeOf(before)) &&
        clip.start < from &&
        clipEnd(clip, before.clockRate) > from,
    );
  for (const clip of across) {
    await edit(page, { op: 'split', clips: [clip.id], at: from, alone: true });
  }
  const wanted = skinClipsFrom(before, from).length + across.length;
  const timeline = await savedWhen(page, (t) => skinClipsFrom(t, from).length >= wanted);
  const later = skinClipsFrom(timeline, from);
  for (const kind of required) {
    if (!later.some((clip) => clip.kind === kind)) {
      throw new Error(`No ${kind} clip with a skin starts at ${from} ms or later`);
    }
  }
  const ids = later.map((clip) => clip.id);
  await edit(page, { op: 'setClipSkin', clips: ids, skinId });
  const done = await savedWhen(page, (t) =>
    skinClipsFrom(t, from).every((clip) => skinIdOf(clip) === skinId),
  );
  // Each of those clips, found again by id, has the skin (a check over none would pass).
  const now = skinClipsFrom(done, from);
  const missing = ids.filter(
    (id) => !now.some((clip) => clip.id === id && skinIdOf(clip) === skinId),
  );
  if (missing.length > 0) throw new Error(`The skin did not reach ${missing.join(', ')}`);
  // A skin that changes what the playback is loaded with loads it again: wait for that to start
  // (nothing starts when only a later clip's skin changed), then for it to be ready.
  await page
    .waitForSelector('.playback[data-state="loading"]', { timeout: 5000 })
    .catch(() => undefined);
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 180_000 });
}

/**
 * Gives everything from the second playfield clip on the skin `skinId` (a play cut in two).
 */
export async function giveSecondPartSkin(page: Page, skinId: string): Promise<void> {
  const playfield = playfieldClipsOf((await savedProject(page)).project.timeline);
  if (playfield.length < 2) throw new Error('The project has no play cut in two');
  await giveSkinFrom(page, playfield[1]!.start, skinId, ['playfield', 'element', 'gameplayAudio']);
}

/** The skin a clip with one has. */
function skinIdOf(clip: AnyClip): string | undefined {
  return clip.kind === 'playfield' || clip.kind === 'fail'
    ? clip.look?.skinId
    : (clip as { skinId?: string }).skinId;
}
