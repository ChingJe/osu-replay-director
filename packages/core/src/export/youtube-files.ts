/** The thumbnail and the text with the title and description that go beside a video. */

import type { YoutubeText } from '../thumbnail/youtube-text.ts';

export const YOUTUBE_FILE_EXTENSIONS = Object.freeze({ png: '.png', text: '.txt' });

/** Which of the two files an export has. */
export const YOUTUBE_FILES_KEPT = Object.freeze(['both', 'text'] as const);
export type YoutubeFilesKept = (typeof YOUTUBE_FILES_KEPT)[number];

export function youtubeExtensions(kept: YoutubeFilesKept): string[] {
  const { png, text } = YOUTUBE_FILE_EXTENSIONS;
  return kept === 'both' ? [png, text] : [text];
}

/** The most characters of the text file: what the longest templates hold, filled in, many times over. */
export const MAX_YOUTUBE_TEXT = 1_000_000;

export interface YoutubeFiles {
  /** Null when the thumbnail could not be drawn. */
  readonly png: Uint8Array | null;
  readonly text: string;
}

export function youtubeFileText({ title, description }: YoutubeText): string {
  return `${title.text}\n\n${description.text}\n`;
}

/** `Song.mp4 + .png + .txt` */
export function withYoutubeFiles(fileName: string, kept: YoutubeFilesKept = 'both'): string {
  return [fileName, ...youtubeExtensions(kept)].join(' + ');
}
