/** What the row of a project says in the Projects tab. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import { versionRow } from '../src/shell/projects/project-rows.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

beforeEach(() => void installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function lineOf(replays: readonly string[]): string {
  const project: ProjectSummary = {
    id: 'aaaaaaaaaaaa',
    meta: {
      name: 'Cut',
      plays: [{ kind: 'replay', hash: 'a'.repeat(32) }],
      title: 'Song',
      subtitle: 'Replay by Ostrelle',
      beatmapMd5: null,
      durationMs: 1000,
      mediaCount: 2,
      createdAt: 0,
    },
    modifiedAt: 0,
    bytes: 10,
    damaged: false,
  };
  const art = document.createElement('span');
  const row = versionRow(project, {
    state: 'ready',
    tag: null,
    replays,
    art,
    menu: [],
    onOpen: () => {},
  });
  return (row as unknown as FakeElement).querySelector('.faint')!.textContent;
}

it('names the replays it is given before the media', () => {
  expect(lineOf([])).toBe('2 media items');
  expect(lineOf(['Ostrelle · NM', 'Marlowick · HR'])).toBe(
    'Ostrelle · NM and Marlowick · HR · 2 media items',
  );
});
