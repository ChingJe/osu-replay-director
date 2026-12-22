/** What the user is told while something is wrong with where the library is. Pure. */

import type { LibraryLocation, LibraryProblem, OsuDoubt } from '@ord/core';

export interface ProblemWords {
  /** What is wrong, before the path of the folder or file. */
  lead: string;
  path: string;
  /** What that means and what to do. */
  advice: string;
  /** Trying again without a choice of the user may open the chosen library. */
  retry: boolean;
  /** What the row of the settings says instead of `advice`. */
  settingsAdvice: string;
}

const STAY = 'To stay with the default library, choose Reset to default.';
const RETRY_THERE = 'Try again is on the library screen.';

/** What keeps it from being told where osu! is, and what the user can do about it. */
const DOUBTS: Readonly<Record<OsuDoubt, { reason: string; remedy: string }>> = {
  damaged: {
    reason: 'The settings of the osu! folders are damaged.',
    remedy: 'Choose your osu! folders again in the settings',
  },
  unreadable: {
    reason: 'The settings of the osu! folders cannot be read.',
    remedy: 'Close what uses the app’s settings',
  },
  songs: {
    reason: 'osu! stable keeps its Songs in another folder, which is not known.',
    remedy: 'Choose that Songs folder in the settings, under osu! folders',
  },
  noAnswer: {
    reason: 'The place it leads to, or one where osu! may be, does not answer.',
    remedy: 'Connect its drive',
  },
};

export function libraryProblemWords(problem: LibraryProblem): ProblemWords {
  switch (problem.kind) {
    case 'missing':
      return {
        lead: 'Library folder not found:',
        path: problem.folder,
        advice:
          'The default library is open for now, and imports go there. Connect the drive, then try again.',
        retry: true,
        settingsAdvice: STAY,
      };
    case 'damaged':
      return {
        lead: 'The file that names your library folder is damaged. A copy is kept:',
        path: problem.file,
        advice:
          'The default library is open, and imports go there. If yours is elsewhere, choose it again with Use an existing library folder.',
        retry: false,
        settingsAdvice: STAY,
      };
    case 'unreadable':
      return {
        lead: 'The file that names your library folder cannot be read:',
        path: problem.file,
        advice:
          'The default library is open for now, and imports go there. Close what uses the file, then try again.',
        retry: true,
        settingsAdvice: STAY,
      };
    case 'osuData':
      return {
        lead: 'Your library was not opened, because it would write among osu!’s own files:',
        path: problem.folder,
        advice:
          'The default library is open for now, and imports go there. If this is a link, copy your files from there into a new folder, put that folder in place of the link, then try again. If not, choose another library folder.',
        retry: true,
        settingsAdvice: STAY,
      };
    case 'unknownOsu':
      return {
        lead: problem.open
          ? 'Nothing is saved now in this folder of your library, because it cannot be told whether it leads into osu!:'
          : 'Your library was not opened, because it cannot be told whether this link leads into osu!:',
        path: problem.folder,
        advice: [
          DOUBTS[problem.why].reason,
          ...(problem.open ? [] : ['The default library is open for now, and imports go there.']),
          `${DOUBTS[problem.why].remedy}, then try again.`,
        ].join(' '),
        retry: true,
        settingsAdvice: problem.open ? RETRY_THERE : STAY,
      };
    case 'writesOsu':
      return {
        lead: 'This folder of your library is, or leads to, one of osu!’s own, so nothing is saved in it now:',
        path: problem.folder,
        advice:
          'If it is a link, copy your files from there into a new folder, put that folder in place of the link, then try again. While the link is there, trying again opens the default library.',
        retry: true,
        settingsAdvice: RETRY_THERE,
      };
    case 'linkedOsu':
      return {
        lead: 'A folder of your library is a link into an osu! folder:',
        path: problem.folder,
        advice:
          'Copy your files from there into a new folder, put that folder in place of the link, then try again. The files of osu! itself stay as they are.',
        retry: true,
        settingsAdvice: 'Copy your files into a new folder, then put it in place of the link.',
      };
    case 'insideOsu':
      return {
        lead: 'Your library is inside an osu! folder:',
        path: problem.folder,
        advice: 'Move it to a folder outside osu!. The files of osu! itself stay as they are.',
        retry: false,
        settingsAdvice: 'Choose Change… to move it out.',
      };
  }
}

/** Whether "Reset to default" does something: moves the library, or gives up the one chosen. */
export function canReset({ fixed, isDefault, problem }: LibraryLocation): boolean {
  // With these the library open is the one chosen.
  const chosenOpen =
    problem?.kind === 'unknownOsu'
      ? problem.open
      : ['insideOsu', 'linkedOsu', 'writesOsu'].includes(problem?.kind ?? '');
  return !fixed && (!isDefault || (problem !== null && !chosenOpen));
}
