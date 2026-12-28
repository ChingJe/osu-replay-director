/** What the row of a project says in the Projects tab. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectMeta, ProjectSummary } from '@ord/core';
import { versionRow } from '../src/shell/projects/project-rows.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

beforeEach(() => void installFakeDom());
afterEach(() => vi.unstubAllGlobals());

const [FIRST, SECOND] = ['a', 'b'].map((of) => ({ kind: 'replay', hash: of.repeat(32) }) as const);

function lineOf(meta: Partial<ProjectMeta>): string {
  const project: ProjectSummary = {
    id: 'aaaaaaaaaaaa',
    meta: {
      name: 'Cut',
      plays: [FIRST!],
      title: 'Song',
      subtitle: 'Replay by Ostrelle',
      beatmapMd5: null,
      durationMs: 1000,
      mediaCount: 2,
      createdAt: 0,
      ...meta,
    },
    modifiedAt: 0,
    bytes: 10,
    damaged: false,
  };
  const art = document.createElement('span');
  const row = versionRow(project, { state: 'ready', tag: null, art, menu: [], onOpen: () => {} });
  return (row as unknown as FakeElement).querySelector('.faint')!.textContent;
}

it('names both players of a project of two plays, and nobody of a project of one', () => {
  const plays = [FIRST!, SECOND!];
  expect(lineOf({})).toBe('2 media items');
  expect(lineOf({ plays, players: ['Ostrelle', 'Marlowick'] })).toBe(
    'Ostrelle and Marlowick · 2 media items',
  );
  expect(lineOf({ plays, players: ['', 'Marlowick'] })).toBe('Marlowick · 2 media items');
});
