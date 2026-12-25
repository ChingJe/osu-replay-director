import type { ExportJob } from '@ord/core';
import { OrdError } from '../errors.ts';
import { knownSongsText } from '../installs/known-songs.ts';

export interface OutputFolderRules {
  defaultFolder: string;
  /**
   * Whether a folder overlaps an osu! folder (`OsuFolders`), which videos are never written into
   * (checked when a job is queued and again when it starts). None does when absent.
   */
  overlapsOsu?(folder: string): Promise<boolean>;
  knownSongsAt?(folder: string): Promise<string | null>;
}

export async function checkOutputFolder(rules: OutputFolderRules, job: ExportJob): Promise<void> {
  const folder = job.output.folder ?? rules.defaultFolder;
  if ((await rules.overlapsOsu?.(folder)) !== true) return;
  const songs = (await rules.knownSongsAt?.(folder)) ?? null;
  const where = songs === null ? 'an osu! folder, or contain one' : knownSongsText(songs);
  throw new OrdError(
    'BAD_REQUEST',
    `The folder for videos cannot be inside ${where}. Choose another folder (Change… in the video settings).`,
  );
}
