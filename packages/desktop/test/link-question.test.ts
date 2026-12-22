import { expect, it, vi } from 'vitest';
import { askLinks, linkQuestionBox } from '../src/windows/link-question.ts';

const songs = { name: 'songs', place: 'D:\\Songs' };

it('asks about one folder, with No as what Enter and closing answer', () => {
  expect(linkQuestionBox({ links: [songs], no: 'default' })).toMatchObject({
    title: 'A folder of your library is a link',
    message:
      '“songs” in your library leads to D:\\Songs. The app saves, changes and deletes files there. Is that folder only for this app?',
    detail: 'Answer No if it belongs to osu! or to another program.',
    buttons: ['Yes, open the library', 'No, open the default library'],
    defaultId: 1,
    cancelId: 1,
  });
});

it('names every folder, and says what a no does', () => {
  const links = [songs, { name: 'assets', place: 'E:\\Files' }];
  const box = linkQuestionBox({ links, no: 'quit' });
  expect(box.message).toContain(
    '“songs” in your library leads to D:\\Songs.\n“assets” in your library leads to E:\\Files. The app',
  );
  expect(box.message).toContain('Are those folders only for this app?');
  expect(box.buttons![1]).toBe('No, quit');
  expect(linkQuestionBox({ links, no: 'stay' }).buttons![1]).toBe(
    'No, keep the library that is open',
  );
});

it.each([
  ['quit', 0, true, 0],
  ['quit', 1, false, 1],
  ['default', 1, false, 0],
  ['stay', 1, false, 0],
] as const)('with %s, button %i answers %s', async (no, button, yes, quits) => {
  const quit = vi.fn();
  expect(await askLinks({ links: [songs], no }, async () => button, quit)).toBe(yes);
  expect(quit).toHaveBeenCalledTimes(quits);
});
