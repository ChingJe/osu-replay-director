/** What the page answers when the window is being closed. */
import { describe, expect, it } from 'vitest';
import { answerCloseRequest } from '../src/close-request.ts';

function run(settled: boolean, quit = false) {
  const answers: string[] = [];
  let asked = 0;
  const done = answerCloseRequest({
    settle: async () => settled,
    ask: async (shown) => {
      asked++;
      shown();
      return quit;
    },
    answer: async (answer) => {
      answers.push(answer);
    },
  });
  return { done, answers, asked: () => asked };
}

describe('closing the window', () => {
  it('may go on at once when everything is saved, and asks the user nothing', async () => {
    const saved = run(true);
    await saved.done;
    expect(saved.answers).toEqual(['close']);
    expect(saved.asked()).toBe(0);
  });

  it('waits for the user when something is not saved: quit anyway closes, cancel stays', async () => {
    const quit = run(false, true);
    await quit.done;
    expect(quit.answers).toEqual(['asking', 'shown', 'close']);
    const stay = run(false, false);
    await stay.done;
    expect(stay.answers).toEqual(['asking', 'shown', 'stay']);
    expect(stay.asked()).toBe(1);
  });
});
