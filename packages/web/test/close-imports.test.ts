import { describe, expect, it, vi } from 'vitest';
import { answerCloseRequest } from '../src/close-request.ts';
import { askAboutImports, noImportsRunning } from '../src/close-imports.ts';

describe('closing with imports under way', () => {
  it('asks how many the main process runs, and goes on at once when none is left by then', async () => {
    const counts = [2, 0];
    const confirm = vi.fn(async () => false);
    const imports = { count: async () => counts.shift() ?? 0, confirm };
    // Two are running when the page is asked to settle, none when it asks the user.
    expect(await noImportsRunning(imports)).toBe(false);
    expect(await askAboutImports(imports)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks the user while some are under way, and takes the answer', async () => {
    const confirm = vi.fn(async (count: number) => count === 3);
    expect(await askAboutImports({ count: async () => 3, confirm })).toBe(true);
    expect(confirm).toHaveBeenCalledWith(3);
    expect(await askAboutImports({ count: async () => 1, confirm })).toBe(false);
  });

  it('keeps the window open while the user is asked, and closes it on yes', async () => {
    const answers: string[] = [];
    const imports = { count: async () => 2, confirm: async () => true };
    await answerCloseRequest({
      settle: async () => noImportsRunning(imports),
      ask: () => askAboutImports(imports),
      answer: async (answer) => {
        answers.push(answer);
      },
    });
    expect(answers).toEqual(['asking', 'close']);
  });
});
