/**
 * Exports and imports under way and closing the application: closing ends them, so the user is
 * asked first, once for both. What is asked is what the main process runs (a page that reloaded no
 * longer knows of the imports it started), and the question is skipped when nothing runs by the
 * time it would be asked.
 */
import type { ExportQueueState } from '@ord/core';
import { plural } from './text-format.ts';

/** What the application is doing that closing ends. */
export interface Running {
  /** The title of the video being made (the queue makes one at a time); null when none is. */
  readonly video: string | null;
  /** How many exports wait in the queue: closing does not end them. */
  readonly waiting: number;
  readonly imports: number;
}

export interface RunningAtClose {
  read(): Promise<Running>;
  /** Shows the question; true to quit anyway. */
  confirm(question: QuitQuestion): Promise<boolean>;
}

export interface QuitQuestion {
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export function exportsOf({ items }: ExportQueueState): Pick<Running, 'video' | 'waiting'> {
  return {
    video: items.find((item) => item.state === 'running')?.title ?? null,
    waiting: items.filter((item) => item.state === 'queued').length,
  };
}

const isIdle = ({ video, imports }: Running): boolean => video === null && imports === 0;

export async function nothingRunning(work: Pick<RunningAtClose, 'read'>): Promise<boolean> {
  return isIdle(await work.read());
}

/** Asks about what is under way; true when nothing is or the user chose to quit anyway. */
export async function askAboutRunning(work: RunningAtClose): Promise<boolean> {
  const running = await work.read();
  return isIdle(running) ? true : work.confirm(quitQuestion(running));
}

function quitQuestion({ video, waiting, imports }: Running): QuitQuestion {
  const paragraphs: string[] = [];
  if (video !== null) {
    paragraphs.push(
      `“${video}” is still being made. Closing now stops it and deletes the unfinished file.`,
    );
  }
  if (video !== null && waiting > 0) {
    paragraphs.push(
      'Exports that are waiting stay in the queue, which is paused when you open the app again.',
    );
  }
  if (imports > 0) {
    paragraphs.push(
      'Files are still being copied, linked or converted. Closing now stops them, and nothing of them is added to the library.',
    );
  }
  const importsText = plural(imports, 'import');
  if (video === null) return { title: `${importsText} will be cancelled`, paragraphs };
  if (imports === 0) return { title: '1 export will be stopped', paragraphs };
  return { title: `1 export and ${importsText} will be stopped`, paragraphs };
}
