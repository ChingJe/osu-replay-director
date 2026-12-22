/** What the page answers when the window is being closed. */
import { describe, expect, it, vi } from 'vitest';
import { answerCloseRequest } from '../src/close-request.ts';

function run(saved: boolean, { quit = false, idle = true } = {}) {
  const answers: string[] = [];
  const asked: boolean[] = [];
  const settle = vi.fn(async () => saved);
  const done = answerCloseRequest({
    settle,
    idle: async () => idle,
    ask: async (saved, shown) => {
      asked.push(saved);
      shown();
      return quit;
    },
    answer: async (answer) => {
      answers.push(answer);
    },
  });
  return { done, answers, asked, settle };
}

describe('closing the window', () => {
  it('may go on at once when everything is saved, and asks the user nothing', async () => {
    const saved = run(true);
    await saved.done;
    expect(saved.answers).toEqual(['close']);
    expect(saved.asked).toEqual([]);
  });

  it('waits for the user when something is not saved: quit anyway closes, cancel stays', async () => {
    const quit = run(false, { quit: true });
    await quit.done;
    expect(quit.answers).toEqual(['asking', 'shown', 'close']);
    const stay = run(false);
    await stay.done;
    expect(stay.answers).toEqual(['asking', 'shown', 'stay']);
    expect(stay.asked).toEqual([false]);
    // The page has written once what it could, for as long as it may take.
    expect(stay.settle).toHaveBeenCalledTimes(1);
  });

  it('asks about what is under way when everything is saved', async () => {
    const busy = run(true, { idle: false });
    await busy.done;
    expect(busy.answers).toEqual(['asking', 'shown', 'stay']);
    expect(busy.asked).toEqual([true]);
  });
});
