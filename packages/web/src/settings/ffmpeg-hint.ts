/**
 * The one line under the FFmpeg row when no ffmpeg was found: how to install it on this
 * computer, then to search again. As pieces (text, a command to show as code, a link), so that
 * the row can build them and a test can read them.
 */

/** Where ffmpeg's own builds and the links to them are. */
export const FFMPEG_DOWNLOAD_PAGE = 'https://ffmpeg.org/download.html';

/** The command that installs ffmpeg with winget (Windows), which the app searches. */
export const WINGET_COMMAND = 'winget install Gyan.FFmpeg';

export type HintPart =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

/** What to say for `platform` (Node's name: `win32`, `linux`; anything else, or none yet, gets the general line). */
export function ffmpegHint(platform: string | null): HintPart[] {
  const download: HintPart = { kind: 'link', text: 'ffmpeg.org', href: FFMPEG_DOWNLOAD_PAGE };
  const again: HintPart = { kind: 'text', text: ', then choose Search again.' };
  if (platform === 'win32') {
    return [
      { kind: 'text', text: 'FFmpeg is not part of the app. Install it with ' },
      { kind: 'code', text: WINGET_COMMAND },
      { kind: 'text', text: ' or from ' },
      download,
      again,
    ];
  }
  if (platform === 'linux') {
    return [
      {
        kind: 'text',
        text: 'FFmpeg is not part of the app. Install your distribution’s ffmpeg package (',
      },
      { kind: 'code', text: 'sudo apt install ffmpeg' },
      { kind: 'text', text: ' on Debian and Ubuntu) or get it from ' },
      download,
      again,
    ];
  }
  return [
    { kind: 'text', text: 'FFmpeg is not part of the app. Install it from ' },
    download,
    again,
  ];
}
