import { describe, expect, it, vi } from 'vitest';
import type { ExportQueueState } from '@ord/core';
import { answerCloseRequest } from '../src/close-request.ts';
import { askAboutRunning, exportsOf, nothingRunning } from '../src/close-running.ts';
import type { QuitQuestion, Running } from '../src/close-running.ts';

const IDLE: Running = { video: null, waiting: 0, kept: true, imports: 0 };
const video = (title: string, id = title) => ({ id, title });
const shown = () => {};

/** The question `running` is asked with. */
async function questionOf(running: Partial<Running>): Promise<QuitQuestion> {
  const confirm = vi.fn(async (_question: QuitQuestion) => true);
  await askAboutRunning({ read: async () => ({ ...IDLE, ...running }), confirm }, shown);
  expect(confirm).toHaveBeenCalledTimes(1);
  return confirm.mock.calls[0]![0];
}

describe('closing with exports or imports under way', () => {
  it('goes on at once when nothing runs any more by the time the user would be asked', async () => {
    const states = [{ ...IDLE, video: video('A'), imports: 1 }, IDLE];
    const confirm = vi.fn(async () => false);
    const work = { read: async () => states.shift()!, confirm };
    expect(await nothingRunning(work)).toBe(false);
    expect(await askAboutRunning(work, shown)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keeps the window open while the user is asked, and does what they answer', async () => {
    for (const [quit, last] of [
      [true, 'close'],
      [false, 'stay'],
    ] as const) {
      const answers: string[] = [];
      const work = {
        read: async () => ({ ...IDLE, video: video('A') }),
        confirm: async () => quit,
      };
      await answerCloseRequest({
        settle: async () => true,
        idle: () => nothingRunning(work),
        ask: (_saved, onScreen) => askAboutRunning(work, onScreen),
        answer: async (answer) => {
          answers.push(answer);
        },
      });
      expect(answers).toEqual(['asking', 'shown', last]);
    }
  });

  it.each([
    ['another video', { video: video('A', 'second') }, '1 export will be stopped'],
    ['a video, when only imports were named', { video: video('B'), imports: 1 }, '1 export and 1'],
    ['more imports', { video: video('A', 'first'), imports: 2 }, '1 export and 2 imports'],
  ])('asks again when what it would end now is %s', async (_what, now, title) => {
    const first = title.startsWith('1 export and 1')
      ? { ...IDLE, imports: 1 }
      : { ...IDLE, video: video('A', 'first') };
    const states = [first, { ...IDLE, ...now }, { ...IDLE, ...now }];
    const asked: string[] = [];
    const confirm = async (question: QuitQuestion) => {
      asked.push(question.title);
      return true;
    };
    expect(await askAboutRunning({ read: async () => states.shift()!, confirm }, shown)).toBe(true);
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain(title);
    expect(states).toEqual([]);
  });

  it('quits when some of what it named has ended meanwhile', async () => {
    const states = [
      { ...IDLE, video: video('A'), waiting: 1, imports: 2 },
      { ...IDLE, waiting: 1, imports: 1 },
    ];
    const confirm = vi.fn(async () => true);
    expect(await askAboutRunning({ read: async () => states.shift()!, confirm }, shown)).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('says that the waiting ones are lost when the queue is not kept', async () => {
    const { paragraphs } = await questionOf({ video: video('A'), waiting: 1, kept: false });
    expect(paragraphs[1]).toBe(
      'Any exports you added since the app was opened are lost too, as the file of the queue could not be used.',
    );
  });

  it('asks nothing for exports that only wait', async () => {
    const waiting = { ...IDLE, waiting: 3 };
    expect(await nothingRunning({ read: async () => waiting })).toBe(true);
  });

  it('names the video that stops, and says what becomes of the ones that wait', async () => {
    const MADE =
      '“Artist - Title [Hard]” is still being made. Closing now stops it and deletes the unfinished file.';
    expect(await questionOf({ video: video('Artist - Title [Hard]') })).toEqual({
      title: '1 export will be stopped',
      paragraphs: [MADE],
    });
    expect(await questionOf({ video: video('Artist - Title [Hard]'), waiting: 2 })).toEqual({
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
    const both = await questionOf({ video: video('A'), imports: 2 });
    expect(both.title).toBe('1 export and 2 imports will be stopped');
    expect(both.paragraphs).toEqual([expect.stringContaining('“A” is still being made'), IMPORTS]);
    expect(await questionOf({ imports: 1, waiting: 2 })).toEqual({
      title: '1 import will be cancelled',
      paragraphs: [IMPORTS],
    });
  });

  it('reads the videos being made and the ones waiting from the queue', () => {
    const items = ['done', 'running', 'queued', 'queued', 'failed', 'cancelling'].map(
      (state, index) => ({ state, id: `i${index}`, title: `T${index}` }),
    );
    expect(exportsOf({ items, paused: false } as unknown as ExportQueueState)).toEqual({
      video: { id: 'i1', title: 'T1' },
      waiting: 2,
      kept: true,
    });
    expect(exportsOf({ items: [], paused: false, unsaved: true }).kept).toBe(false);
  });
});
