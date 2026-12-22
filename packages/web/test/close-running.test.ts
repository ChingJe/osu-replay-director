import { describe, expect, it, vi } from 'vitest';
import type { ExportQueueState } from '@ord/core';
import { answerCloseRequest } from '../src/close-request.ts';
import { askAboutRunning, exportsOf, nothingRunning } from '../src/close-running.ts';
import type { QuitQuestion, Running } from '../src/close-running.ts';

const IDLE: Running = { video: null, waiting: 0, imports: 0 };

/** The question `running` is asked with. */
async function questionOf(running: Partial<Running>): Promise<QuitQuestion> {
  const confirm = vi.fn(async (_question: QuitQuestion) => true);
  await askAboutRunning({ read: async () => ({ ...IDLE, ...running }), confirm });
  expect(confirm).toHaveBeenCalledTimes(1);
  return confirm.mock.calls[0]![0];
}

describe('closing with exports or imports under way', () => {
  it('goes on at once when nothing runs any more by the time the user would be asked', async () => {
    const states = [{ ...IDLE, video: 'A', imports: 1 }, IDLE];
    const confirm = vi.fn(async () => false);
    const work = { read: async () => states.shift()!, confirm };
    expect(await nothingRunning(work)).toBe(false);
    expect(await askAboutRunning(work)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keeps the window open while the user is asked, and does what they answer', async () => {
    for (const [quit, last] of [
      [true, 'close'],
      [false, 'stay'],
    ] as const) {
      const answers: string[] = [];
      const work = { read: async () => ({ ...IDLE, video: 'A' }), confirm: async () => quit };
      await answerCloseRequest({
        settle: () => nothingRunning(work),
        ask: () => askAboutRunning(work),
        answer: async (answer) => {
          answers.push(answer);
        },
      });
      expect(answers).toEqual(['asking', last]);
    }
  });

  it('asks nothing for exports that only wait', async () => {
    const waiting = { ...IDLE, waiting: 3 };
    expect(await nothingRunning({ read: async () => waiting })).toBe(true);
  });

  it('names the video that stops, and says what becomes of the ones that wait', async () => {
    const MADE =
      '“Artist - Title [Hard]” is still being made. Closing now stops it and deletes the unfinished file.';
    expect(await questionOf({ video: 'Artist - Title [Hard]' })).toEqual({
      title: '1 export will be stopped',
      paragraphs: [MADE],
    });
    expect(await questionOf({ video: 'Artist - Title [Hard]', waiting: 2 })).toEqual({
      title: '1 export will be stopped',
      paragraphs: [
        MADE,
        'Exports that are waiting stay in the queue, which is paused when you open the app again.',
      ],
    });
  });

  it('says both in one question when imports run too, and only the imports when no video is made', async () => {
    const IMPORTS =
      'Files are still being copied, linked or converted. Closing now stops them, and nothing of them is added to the library.';
    const both = await questionOf({ video: 'A', imports: 2 });
    expect(both.title).toBe('1 export and 2 imports will be stopped');
    expect(both.paragraphs).toEqual([expect.stringContaining('“A” is still being made'), IMPORTS]);
    expect(await questionOf({ imports: 1, waiting: 2 })).toEqual({
      title: '1 import will be cancelled',
      paragraphs: [IMPORTS],
    });
  });

  it('reads the videos being made and the ones waiting from the queue', () => {
    const items = ['done', 'running', 'queued', 'queued', 'failed', 'cancelling'].map(
      (state, index) => ({ state, title: `T${index}` }),
    );
    expect(exportsOf({ items, paused: false } as unknown as ExportQueueState)).toEqual({
      video: 'T1',
      waiting: 2,
    });
  });
});
