import type { BoardQuery } from '@ord/core';
import type { ProjectBoards } from '../src/playback/project-boards.ts';

/** `queries` as the boards of clips alone: a project without a thumbnail's board. */
export function clipBoards(queries: readonly Readonly<BoardQuery>[]): ProjectBoards {
  return { clips: queries, thumbnail: [] };
}
