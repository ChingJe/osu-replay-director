/**
 * Exports and imports under way and closing the application: closing ends them, so the user is
 * asked first, once for both. What is asked is what the main process runs (a page that reloaded no
 * longer knows of the imports it started), and the question is skipped when nothing runs by the
 * time it would be asked.
 */
import type { ExportQueueState } from '@ord/core';
import { plural } from './text-format.ts';

export interface Running {
  /** The video being made (the queue makes one at a time); null when none is. */
  readonly video: { readonly id: string; readonly title: string } | null;
  /** How many exports wait in the queue: closing does not end them, unless it is not `kept`. */
  readonly waiting: number;
  readonly kept: boolean;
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

export function exportsOf({ items, unsaved }: ExportQueueState): Omit<Running, 'imports'> {
  const running = items.find((item) => item.state === 'running');
  return {
    video: running === undefined ? null : { id: running.id, title: running.title },
    kept: unsaved !== true,
    waiting: items.filter((item) => item.state === 'queued').length,
  };
}

const isIdle = ({ video, imports }: Running): boolean => video === null && imports === 0;

export async function nothingRunning(work: Pick<RunningAtClose, 'read'>): Promise<boolean> {
  return isIdle(await work.read());
}

/** Whether `now` ends something the question about `asked` did not name. */
function endsMore(now: Running, asked: Running): boolean {
  return (now.video !== null && now.video.id !== asked.video?.id) || now.imports > asked.imports;
}

/**
 * Asks about what is under way, and again when something else is by the time of the answer; true
 * when nothing is or the user chose to quit anyway. `shown` is called with the question on screen.
 */
export async function askAboutRunning(work: RunningAtClose, shown: () => void): Promise<boolean> {
  let running = await work.read();
  while (!isIdle(running)) {
    const answer = work.confirm(quitQuestion(running));
    shown();
    if (!(await answer)) return false;
    const now = await work.read();
    if (!endsMore(now, running)) return true;
    running = now;
  }
  return true;
}

function quitQuestion({ video, waiting, kept, imports }: Running): QuitQuestion {
  const paragraphs: string[] = [];
  if (video !== null) {
    paragraphs.push(
      `“${video.title}” is still being made. Closing now stops it and deletes the unfinished file.`,
    );
  }
  if (video !== null && waiting > 0) {
    paragraphs.push(
      kept
        ? 'Exports that are waiting stay in the queue, which is paused when you open the app again.'
        : 'Exports that are waiting are lost too, as the file of the queue could not be used.',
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
