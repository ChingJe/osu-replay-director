import type { LibraryLocation, LibraryProblem } from '@ord/core';

export interface ProblemWords {
  lead: string;
  path: string;
  advice: string;
  retry: boolean;
  settingsAdvice: string;
}

function aboutSongs(songs: string | undefined): string {
  return songs === undefined ? '' : `${songs} was found before as a Songs folder of osu!. `;
}

const STAY = 'To stay with the default library, choose Reset to default.';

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
    case 'newer':
      return {
        lead: 'The file that names your library folder was made by a newer version of osu-replay-director:',
        path: problem.file,
        advice:
          'The default library is open for now, and imports go there. Update the app to open yours.',
        retry: false,
        settingsAdvice: 'Update the app to open your library.',
      };
    case 'osuData':
      return {
        lead: 'Your library was not opened, because it would write among osu!’s own files:',
        path: problem.folder,
        advice:
          aboutSongs(problem.songs) +
          'The default library is open for now, and imports go there. If this is a link, copy your files from there into a new folder, put that folder in place of the link, then try again. If not, choose another library folder.',
        retry: true,
        settingsAdvice: STAY,
      };
    case 'noAnswer':
      return {
        lead: 'Your library was not opened, because the place this folder of it leads to did not answer in time:',
        path: problem.folder,
        advice:
          'The default library is open for now, and imports go there. Wait until the drive is ready, or connect it, then try again.',
        retry: true,
        settingsAdvice: STAY,
      };
    case 'unconfirmed':
      return {
        lead: 'Your library was not opened, because this folder of it is a link you have not confirmed:',
        path: problem.folder,
        advice:
          'The default library is open for now, and imports go there. If the link leads to a folder that is only for this app, try again and answer Yes. If not, copy your files from there into a new folder, put that folder in place of the link, then try again.',
        retry: true,
        settingsAdvice: STAY,
      };
    case 'writesOsu':
      return {
        lead: 'This folder of your library is, or leads to, one of osu!’s own, so nothing is saved in it now:',
        path: problem.folder,
        advice:
          aboutSongs(problem.songs) +
          'If it is a link, copy your files from there into a new folder, put that folder in place of the link, then try again. While the link is there, trying again opens the default library.',
        retry: true,
        settingsAdvice: 'Try again is on the library screen.',
      };
    case 'folderAway':
      return {
        lead: 'This folder of your library is a link to a place that is not there now:',
        path: problem.folder,
        advice: `It leads to ${problem.place}. Nothing is saved in it until that is back. Connect the drive, then try again.`,
        retry: true,
        settingsAdvice: 'Try again is on the library screen.',
      };
    case 'insideOsu':
      return {
        lead: 'Your library is inside an osu! folder:',
        path: problem.folder,
        advice:
          aboutSongs(problem.songs) +
          'Move it to a folder outside osu!. The files of osu! itself stay as they are.',
        retry: false,
        settingsAdvice: 'Choose Change… to move it out.',
      };
  }
}

export function canReset({ fixed, isDefault, problem }: LibraryLocation): boolean {
  const kept =
    problem !== null && ['insideOsu', 'writesOsu', 'folderAway', 'newer'].includes(problem.kind);
  return !fixed && (!isDefault || (problem !== null && !kept));
}
