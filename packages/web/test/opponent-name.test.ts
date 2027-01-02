/** A comparison's name follows who it compares with, through undo and redo, unless the user named it. */
import { describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import { OpponentName } from '../src/studio/versions/opponent-name.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

function project(name: string, others: readonly string[] = []) {
  const file = { id: 'own' as string | null, name, opponent: 'Marlowick' as string | undefined };
  const version = (id: string, named: string) => ({ id, meta: { name: named } }) as ProjectSummary;
  const renames: string[] = [];
  const follower = new OpponentName({
    id: () => file.id,
    name: () => file.name,
    opponent: () => file.opponent,
    versions: async () => [
      version('own', file.name),
      ...others.map((other, at) => version(`other-${at}`, other)),
    ],
    rename: async (next) => {
      renames.push(next);
      file.name = next;
    },
  });
  const becomes = async (opponent: string | undefined): Promise<void> => {
    file.opponent = opponent;
    follower.follow();
    await follower.settled();
  };
  return { file, renames, becomes, follower };
}

describe('the name of a comparison', () => {
  it('names the new opponent, and the old one again when the change is undone', async () => {
    const { file, renames, becomes } = project('Copper Tide (vs Marlowick) (Vertical)');
    await becomes('Fennisk');
    expect(file.name).toBe('Copper Tide (vs Fennisk) (Vertical)');
    await becomes('Fennisk');
    await becomes('Marlowick');
    expect(file.name).toBe('Copper Tide (vs Marlowick) (Vertical)');
    expect(renames).toHaveLength(2);
  });

  it('gives back the name it had, numbered too, until the user renames it', async () => {
    const { file, becomes } = project('Copper Tide (vs Marlowick) 2 (Vertical)', [
      'Copper Tide (vs Marlowick) (Vertical)',
    ]);
    await becomes('Fennisk');
    expect(file.name).toBe('Copper Tide (vs Fennisk) (Vertical)');
    await becomes('Marlowick');
    expect(file.name).toBe('Copper Tide (vs Marlowick) 2 (Vertical)');
    await becomes('Fennisk');
    file.name = 'Lantern Drift (vs Fennisk)';
    await becomes('Marlowick');
    expect(file.name).toBe('Lantern Drift (vs Marlowick)');
  });

  it('takes a number when another version of the play has the name', async () => {
    const { file, becomes } = project('Copper Tide (vs Marlowick)', ['Copper Tide (vs Fennisk)']);
    await becomes('Fennisk');
    expect(file.name).toBe('Copper Tide (vs Fennisk) 2');
  });

  it('is left as it is when the user gave it, or the project has one play', async () => {
    const mine = project('Duel of the week');
    await mine.becomes('Fennisk');
    expect(mine.renames).toEqual([]);
    const alone = project('Copper Tide (vs Marlowick)');
    await alone.becomes(undefined);
    expect(alone.renames).toEqual([]);
  });

  it('is not given to another version opened before the rename', async () => {
    const { file, renames, follower } = project('Copper Tide (vs Marlowick)');
    file.opponent = 'Fennisk';
    follower.follow();
    file.id = 'another';
    await follower.settled();
    expect(renames).toEqual([]);
  });
});
