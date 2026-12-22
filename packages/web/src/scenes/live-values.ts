import { movePlayValues } from '@ord/core';
import type { BoardQuery, SceneData, Value } from '@ord/core';
import type { HudState } from '../render/types.ts';
import { sceneDataAt } from './build-scene-data.ts';

/**
 * The values a card reads of the play at a moment. Between two judgements nothing changes: the
 * same moment gives the same values without working them out again.
 */
export class LiveValues {
  private readonly data: SceneData;
  private readonly query: Readonly<BoardQuery>;
  private readonly make: (data: SceneData) => Map<string, Value>;
  private values: Map<string, Value> | null = null;
  private shown = '';

  constructor(
    data: SceneData,
    query: Readonly<BoardQuery>,
    make: (data: SceneData) => Map<string, Value>,
  ) {
    this.data = data;
    this.query = query;
    this.make = make;
  }

  /** Null while the information the HUD draws from is not loaded. */
  at(state: Readonly<HudState>): Map<string, Value> | null {
    const data = sceneDataAt(this.data, state, this.query);
    if (data === null) return null;
    const { play, online } = data;
    const shown = JSON.stringify([
      play.score,
      play.accuracy,
      play.maxCombo,
      play.counts,
      play.grade,
      play.pp,
      play.fcPp,
      play.failed,
      online?.leaderboardRank,
      online?.leaderboardFilter,
    ]);
    if (this.values === null) this.values = this.make(data);
    else if (shown !== this.shown) movePlayValues(this.values, data);
    this.shown = shown;
    return this.values;
  }

  /** What the values are made with changed (the icons of the mods arrived). */
  reset(): void {
    this.values = null;
  }
}
