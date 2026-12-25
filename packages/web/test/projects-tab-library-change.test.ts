import { afterEach, expect, it, vi } from 'vitest';
import { openProjects } from './several-projects.ts';

afterEach(() => vi.unstubAllGlobals());

it('shows in the open tab that a beatmap has come into the library', async () => {
  const projects = await openProjects();
  expect(projects.row('a1').dataset.state).toBe('missing');

  const replay = {
    id: `stable:${'a'.repeat(32)}`,
    info: {},
    difficulty: { info: { background: null } },
  };
  projects.listed.replays.push(replay as never);
  // What the screen does each time it has listed the library again.
  projects.library.setShown(true, '');

  expect(projects.row('a1').dataset.state).toBe('ready');
});
