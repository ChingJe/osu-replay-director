/** "Remove unused files…" of the media library window: lists what would go, and removes just that once confirmed. */

import { forgetAsset, refreshAssets } from '../../assets/asset-catalogue.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { judgeLibrary, removeUnusedAssets } from '../../project/asset-keep.ts';
import type { KeepJudgement, UnusedRemoval } from '../../project/asset-keep.ts';
import { plural } from '../../text-format.ts';
import { confirmUnused } from './confirm.ts';

export interface RemoveUnusedHost {
  say(message: string, kind?: ToastKind): void;
  /** Shows the judgement the question is asked by: the list and the removal must agree. */
  judged(judgement: KeepJudgement): void;
  /** Starts reading who uses the files again, after some went; the removal does not wait for it. */
  readUsage(): void;
}

/** Never rejects. */
export async function removeUnusedFiles(host: RemoveUnusedHost): Promise<void> {
  try {
    const judgement = await judgeLibrary();
    host.judged(judgement);
    const { files } = judgement;
    if (files.length === 0) {
      const { text, kind } = nothingToRemove(judgement);
      host.say(text, kind);
      return;
    }
    if (!(await confirmUnused(files))) return;
    const removal = await removeUnusedAssets(files);
    for (const file of files) if (!removal.stayed.has(file.sha256)) forgetAsset(file.sha256);
    await refreshAssets();
    host.say(removalText(removal), removal.problem === null ? 'success' : 'error');
    host.readUsage();
  } catch (error) {
    host.say(describeError(error), 'error');
  }
}

function nothingToRemove({ kept }: KeepJudgement): { text: string; kind?: ToastKind } {
  const reasons = [...kept.values()];
  const note = reasons.find((entry) => entry.note !== undefined)?.note;
  if (note !== undefined) return { text: `No unused file is removed. ${note}`, kind: 'error' };
  const recent = reasons.filter((entry) => entry.reason === 'recent').length;
  if (recent === 0) return { text: 'No unused files.' };
  return {
    text: `No unused files to remove · ${plural(recent, 'file')} kept for a few minutes after being added`,
  };
}

/** `Moved 2 unused files to the trash · removed 1 link · 1 file is in use now and stays. Could not move …`. */
export function removalText({ moved, links, used, problem }: UnusedRemoval): string {
  const link = `removed ${plural(links, 'link')}`;
  const done = [
    ...(moved > 0 ? [`Moved ${plural(moved, 'unused file')} to the trash`] : []),
    ...(links > 0 ? [moved > 0 ? link : `R${link.slice(1)}`] : []),
    ...(used > 0
      ? [
          `${plural(used, 'file')} ${used === 1 ? 'is' : 'are'} in use now and ${used === 1 ? 'stays' : 'stay'}`,
        ]
      : []),
  ].join(' · ');
  if (problem === null) return done === '' ? 'No unused file was left to remove.' : done;
  return done === '' ? problem : `${done}. ${problem}`;
}
