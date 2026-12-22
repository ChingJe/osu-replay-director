/** Why the question about changes that are not saved is asked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSaveProblem } from '../src/save-problems.ts';
import { askUnsaved } from '../src/shell/projects/unsaved-dialog.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

beforeEach(() => {
  installFakeDom();
  Object.assign(document, { hasFocus: () => true });
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(() => {
  setSaveProblem('projects', null);
  vi.unstubAllGlobals();
});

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
    const answer = askUnsaved({
      title: 'Quit with changes not saved?',
      consequence: 'Closing now loses them.',
      stay: 'Cancel',
      goOn: 'Quit anyway',
    });
    expect(allOf(FakeElement.body, 'p').map((p) => p.textContent)).toEqual(paragraphs);
    allOf(FakeElement.body, '[data-action="go-on"]')[0]!.click();
    expect(await answer).toBe(true);
  });
});
