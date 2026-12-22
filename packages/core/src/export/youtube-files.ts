/** The thumbnail and the text with the title and description that go beside a video. */

import type { YoutubeText } from '../thumbnail/youtube-text.ts';

/** What follows the video's name in the names of the two files. */
export const YOUTUBE_FILE_EXTENSIONS = Object.freeze({ png: '.png', text: '.txt' });

/** The most characters of the text file: what the longest templates hold, filled in, many times over. */
export const MAX_YOUTUBE_TEXT = 1_000_000;

export interface YoutubeFiles {
  readonly png: Uint8Array;
  readonly text: string;
}

/** The title on the first line, an empty line, the description. */
export function youtubeFileText({ title, description }: YoutubeText): string {
  return `${title.text}\n\n${description.text}\n`;
}

/** `Song.mp4 + .png + .txt`: the files of the video `fileName`, for the user. */
export function withYoutubeFiles(fileName: string): string {
  return [fileName, ...Object.values(YOUTUBE_FILE_EXTENSIONS)].join(' + ');
}
