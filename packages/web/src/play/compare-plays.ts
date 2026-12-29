import { loadPrefs } from '../prefs/prefs-store.ts';
import { openCompareDialog } from '../shell/compare/compare-dialog.ts';
import { createTwoPlays } from '../shell/compare/create-two-plays.ts';
import type { ImportSettings } from '../shell/import/import-files.ts';
import { describeError } from '../messages.ts';
import { showToast } from '../ui/toast.ts';
import { playerLabel } from '../library/replay-model.ts';
import type { PlayContext } from './playback-types.ts';

const importSettingsOf = ({ options }: PlayContext): ImportSettings => ({
  now: () => loadPrefs().library,
  save(settings) {
    const prefs = loadPrefs();
    options.onPrefsChange({ ...prefs, library: { ...prefs.library, ...settings } });
  },
});

/** Asks for a replay to compare the one of the open project with, and opens the project made of the two. */
export function comparePlay(ctx: PlayContext): void {
  const { options, project } = ctx;
  const { replay, target, title, beatmapMd5 } = options;
  if (replay === null) return;
  openCompareDialog({
    title: `Compare ${playerLabel(replay)} with…`,
    action: 'Create',
    first: replay,
    importSettings: importSettingsOf(ctx),
    take: async (second, closed) => {
      const { setId, filename } = target;
      const first = {
        replay,
        setId,
        filename,
        title,
        beatmapMd5,
        projectName: project.file.name(),
      };
      const id = await createTwoPlays(first, second, closed);
      return id === null
        ? null
        : () =>
            void project.file
              .switchTo(id)
              .catch((error: unknown) => showToast(describeError(error), 'error'));
    },
  });
}
