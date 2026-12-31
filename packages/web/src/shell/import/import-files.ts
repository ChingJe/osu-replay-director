import type { ImportResult } from '@ord/core';
import { call } from '../../ipc.ts';
import { importSummary } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';
import { askImportVideos } from './import-videos-dialog.ts';
import { chooseImportVideos } from './import-videos.ts';
import type { ImportVideoSettings } from './import-videos.ts';

export interface ImportSettings {
  now(): ImportVideoSettings;
  save(settings: ImportVideoSettings): void;
}

/**
 * Whether an import of the files the tokens name keeps the videos; null when the user cancels it.
 * Imports are asked one after another: one that comes while the question is open waits for the
 * answer, which may settle it ("Don't ask again").
 */
export function videoQuestion(
  settings: ImportSettings,
): (tokens: readonly string[]) => Promise<boolean | null> {
  let asking: Promise<unknown> = Promise.resolve();
  return (tokens) => {
    const ask = (): Promise<boolean | null> =>
      chooseImportVideos(settings.now(), tokens, {
        list: (listed) => call('library.listImportVideos', { tokens: [...listed] }),
        ask: askImportVideos,
        save: (next) => settings.save(next),
      });
    const answer = asking.then(ask, ask);
    asking = answer.catch(() => undefined);
    return answer;
  };
}

export function tellImported(results: readonly ImportResult[]): void {
  for (const message of importSummary(results)) showToast(message.text, message.kind);
}
