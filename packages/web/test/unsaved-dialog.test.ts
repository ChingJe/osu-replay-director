/** Why the question about changes that are not saved is asked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushProjects, saveProject } from '../src/project/project-files.ts';
import { setSaveProblem } from '../src/save-problems.ts';
import { askUnsaved } from '../src/shell/projects/unsaved-dialog.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { ID_A, META } from './project-files-fake.ts';

/** Answers the write that is on its way; false: it fails. */
let answer: (written: boolean) => void;

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  Object.assign(document, { hasFocus: () => true });
  const invoke = async (channel: string) => {
    if (channel !== 'projects.save') return { ok: true, value: null };
    const written = await new Promise<boolean>((resolve) => (answer = resolve));
    return written
      ? { ok: true, value: null }
      : { ok: false, error: { code: 'NO_SPACE', message: 'full' } };
  };
  vi.stubGlobal('window', {
    ord: { invoke },
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  saveProject(ID_A, META, { edited: true }, false);
});
afterEach(async () => {
  void flushProjects();
  await vi.advanceTimersByTimeAsync(0);
  answer(true);
  await flushProjects();
  setSaveProblem('projects', null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ask = (): Promise<boolean> =>
  askUnsaved({
    title: 'Quit with changes not saved?',
    consequence: 'Closing now loses them.',
    stay: 'Cancel',
    goOn: 'Quit anyway',
  });
const said = (): string[] => allOf(FakeElement.body, 'p').map((p) => p.textContent);
const press = (action: string): void =>
  allOf(FakeElement.body, `[data-action="${action}"]`)[0]!.click();

describe('the question about changes that are not saved', () => {
  it.each([
    [
      'why they could not be written',
      { short: 'Not saved — the drive is full.', detail: 'Make room.' },
      ['Not saved — the drive is full.', 'Make room.', 'Closing now loses them.'],
    ],
    [
      'that they are being written still',
      null,
      ['Your changes are still being saved.', 'Closing now loses them.'],
    ],
  ])('says %s', async (_, problem, paragraphs) => {
    setSaveProblem('projects', problem);
    const asked = ask();
    expect(said()).toEqual(paragraphs);
    press('go-on');
    expect(await asked).toBe(true);
  });

  it('goes on by itself once they are written, however long that takes', async () => {
    const asked = vi.fn();
    void ask().then(asked);
    await vi.advanceTimersByTimeAsync(17_000);
    expect(asked).not.toHaveBeenCalled();
    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveBeenCalledExactlyOnceWith(true);
    expect(said()).toEqual([]);
  });

  it('says why when the write fails after all, and waits for the user', async () => {
    const asked = ask();
    await vi.advanceTimersByTimeAsync(0);
    answer(false);
    await vi.advanceTimersByTimeAsync(17_000);
    expect(said()).toEqual([
      'Not saved — the drive is full.',
      expect.stringContaining('could not be saved'),
      'Closing now loses them.',
    ]);
    press('stay');
    expect(await asked).toBe(false);
  });

  it('keeps to the answer of the user when they are written after it', async () => {
    const asked = ask();
    press('stay');
    expect(await asked).toBe(false);
    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(await asked).toBe(false);
  });
});
