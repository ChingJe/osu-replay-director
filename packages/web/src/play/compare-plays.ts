import type { ReplayInfo } from '@ord/core';
import type { PlayFacts } from '@ord/core/edit';
import { loadPrefs } from '../prefs/prefs-store.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { PlayBeside } from '../export/export-play.ts';
import { projectPlay, withoutOthers } from '../project/project.ts';
import { openCompareDialog } from '../shell/compare/compare-dialog.ts';
import { createTwoPlays } from '../shell/compare/create-two-plays.ts';
import { readPlay } from '../shell/compare/read-beside.ts';
import type { ImportSettings } from '../shell/import/import-files.ts';
import type { ChangeableOpponent, OtherPlayLoaded } from '../studio/control/other-play.ts';
import { createdNotOpened } from '../messages.ts';
import { playerNames } from '../ui/replay-names.ts';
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
    working: 'Creating…',
    first: replay,
    importSettings: importSettingsOf(ctx),
    take: async (second, closed) => {
      const { setId, filename } = target;
      const [current] = ctx.loaded?.others ?? [];
      const first = {
        replay,
        setId,
        filename,
        title,
        beatmapMd5,
        projectName: project.file.name(),
        songOffsetMs: project.state?.committed.songOffsetMs,
        ...(current === undefined ? {} : { opponent: playerNames([replay, current.info])[1]! }),
      };
      const made = await createTwoPlays(first, second, closed);
      if (made === null) return null;
      return () =>
        void project.file
          .switchTo(made.id)
          .catch((error: unknown) =>
            showToast(createdNotOpened(made.name, error).message, 'error'),
          );
    },
  });
}

/** The second play of the project, which another replay of the difficulty can take the place of. */
export function opponentOf(
  ctx: PlayContext,
  {
    target,
    data,
    others,
  }: {
    readonly target: PlayTarget;
    readonly data: PlayBeside['play']['data'];
    readonly others: readonly OtherPlayLoaded[];
  },
): ChangeableOpponent | null {
  const first = ctx.options.replay;
  const [other] = others;
  if (first === null || other === undefined) return null;
  const namesWith = (second: ReplayInfo): [string, string] => {
    const [one, two] = playerNames([first, second]);
    return [one!, two!];
  };
  const was = namesWith(other.info);
  const put = (second: ReplayInfo, facts: PlayFacts): void => {
    const { state } = ctx.project;
    const replay = projectPlay.replay(second.id);
    if (state === null || replay.kind !== 'replay') return;
    ctx.project.knowReplay(replay.hash, second);
    const { website } = state.committed;
    const rules = loadPrefs().export.timeline;
    const outcome = state.edit(
      { op: 'setOpponent', replay, facts, names: { was, now: namesWith(second) }, rules },
      website === undefined ? {} : { website: withoutOthers(website) },
    );
    if (!outcome.ok) throw new Error(outcome.reason);
  };
  return {
    name: was[1],
    change: () =>
      openCompareDialog({
        title: `Change ${was[1]}…`,
        action: 'Change',
        working: 'Changing…',
        first,
        current: other.info,
        importSettings: importSettingsOf(ctx),
        take: async (second, closed) => {
          const from = { target, skipIntro: ctx.look.skipIntro };
          const { facts } = await readPlay(second, from, { target, play: { data } });
          return closed.aborted ? null : () => put(second, facts);
        },
      }),
  };
}
