/** What the user is told while the default library is open instead of the one they chose. Pure. */

import type { LibraryLocation, LibraryProblem } from '@ord/core';

export interface ProblemWords {
  /** What is wrong, before the path of the folder or file. */
  lead: string;
  path: string;
  /** What that means and what to do. */
  advice: string;
  /** Trying again without a choice of the user may open the chosen library. */
  retry: boolean;
}

export function libraryProblemWords(problem: LibraryProblem): ProblemWords {
  switch (problem.kind) {
    case 'missing':
      return {
        lead: 'Library folder not found:',
        path: problem.folder,
        advice:
          'The default library is open for now, and imports go there. Connect the drive, then try again.',
        retry: true,
      };
    case 'damaged':
      return {
        lead: 'The file that names your library folder is damaged. A copy is kept:',
        path: problem.file,
        advice:
          'The default library is open, and imports go there. If yours is elsewhere, choose it again with Use an existing library folder.',
        retry: false,
      };
    case 'unreadable':
      return {
        lead: 'The file that names your library folder cannot be read:',
        path: problem.file,
        advice:
          'The default library is open for now, and imports go there. Close what uses the file, then try again.',
        retry: true,
      };
  }
}

/** Whether "Reset to default" does something: moves the library, or gives up the one chosen. */
export function canReset({ fixed, isDefault, problem }: LibraryLocation): boolean {
  return !fixed && (!isDefault || problem !== null);
}
