/**
 * Seeded random interleavings of the preview's asks for the scene data (`SceneAsks`): the boards
 * change, the preview is hidden and shown, asks are answered with data, nothing or an error. After
 * every step, one rule is checked against a model: no ask is under way beside another, and once
 * the preview is shown with nothing under way, the last ask began after the last change of the
 * boards that came once data had been asked for.
 */
import { describe, expect, it } from 'vitest';
import type { SceneData } from '@ord/core';
import type { PlayScenes } from '../src/studio/preview/play-scenes.ts';
import { SceneAsks } from '../src/studio/preview/scene-asks.ts';
import { random } from '../../../test-support/random.ts';

const SEEDS = 300;
const STEPS = 80;

interface Pending {
  resolve(made: PlayScenes | null): void;
  reject(error: unknown): void;
}

function scenes(id: number): PlayScenes {
  return {
    data: { id } as unknown as SceneData,
    dataFor: () => ({ id }) as unknown as SceneData,
    avatarUrl: null,
    covers: async () => [],
  };
}

/** Lets the promise callbacks of an answer run. */
async function flush(): Promise<void> {
  for (let tick = 0; tick < 6; tick++) await Promise.resolve();
}

async function run(seed: number) {
  const next = random(seed);
  const pending: Pending[] = [];
  const taken: PlayScenes[] = [];
  let visible = true;
  let disposed = false;
  let made = 0;
  // The model: a change of the boards is owed an ask that begins after it.
  let owed = false;
  let answeredWithData = false;
  let asked = 0;
  let owedWhileAsking = 0;
  const asks = new SceneAsks({
    ask: () => {
      expect(pending, `seed ${seed}: an ask began beside one under way`).toHaveLength(0);
      owed = false;
      asked += 1;
      return new Promise<PlayScenes | null>((resolve, reject) => {
        pending.push({ resolve, reject });
      });
    },
    visible: () => visible,
    disposed: () => disposed,
    took: (data) => {
      expect(disposed, `seed ${seed}: data taken after the preview was gone`).toBe(false);
      expect(taken.at(-1), `seed ${seed}: the same data taken twice`).not.toBe(data);
      taken.push(data);
    },
  });
  let expectedTaken = 0;

  for (let step = 0; step < STEPS; step++) {
    const pick = next();
    if (pick < 0.15 && !disposed) {
      asks.first();
    } else if (pick < 0.4) {
      if (!disposed && (answeredWithData || pending.length > 0)) owed = true;
      if (!disposed && pending.length > 0) owedWhileAsking += 1;
      asks.boardsChanged();
    } else if (pick < 0.5) {
      visible = !visible;
      if (visible) asks.shown();
    } else if (pick < 0.97 && pending.length > 0) {
      const [ask] = pending.splice(0, 1);
      const how = next();
      if (how < 0.7) {
        ask!.resolve(scenes(++made));
        if (!disposed) {
          answeredWithData = true;
          expectedTaken += 1;
        }
      } else if (how < 0.85) {
        ask!.resolve(null);
      } else {
        ask!.reject(new Error('cannot be made'));
      }
    } else if (pick >= 0.97) {
      disposed = true;
    }
    await flush();
    expect(taken.length, `seed ${seed} step ${step}: every answer with data is taken`).toBe(
      expectedTaken,
    );
    expect(asks.asking, `seed ${seed} step ${step}`).toBe(pending.length > 0);
    if (!disposed && visible && pending.length === 0) {
      // A change that came while the only asks so far gave nothing needs no ask: nothing is on show.
      expect(
        owed && answeredWithData,
        `seed ${seed} step ${step}: a change of the boards was not asked about`,
      ).toBe(false);
    }
  }
  return { asks: asked, taken: taken.length, owedWhileAsking };
}

describe('the preview’s asks for the scene data, in random order', () => {
  it('ask again after every change of the boards, one at a time, and take what answers', async () => {
    const total = { asks: 0, taken: 0, owedWhileAsking: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const ran = await run(seed);
      total.asks += ran.asks;
      total.taken += ran.taken;
      total.owedWhileAsking += ran.owedWhileAsking;
    }
    // The sequences reach the cases the rule is about: asks, data taken, and a change of the
    // boards that came while an ask was under way.
    expect(total.asks).toBeGreaterThan(SEEDS * 3);
    expect(total.taken).toBeGreaterThan(SEEDS * 2);
    expect(total.owedWhileAsking).toBeGreaterThan(SEEDS / 2);
  });
});

describe('the state of the preview’s first ask for the scene data', () => {
  it('stays failed while a card asks again, until an ask gives data', async () => {
    const answers: ((made: PlayScenes | null) => void)[] = [];
    const asks = new SceneAsks({
      ask: () => new Promise<PlayScenes | null>((resolve) => answers.push(resolve)),
      visible: () => true,
      disposed: () => false,
      took: () => {},
    });
    asks.first();
    expect(asks.load).toBe('loading');
    answers.shift()!(null);
    await flush();
    expect(asks.load).toBe('failed');
    // A frame that shows a card asks again: the panel that tells of the failure is not drawn anew.
    asks.first();
    expect(answers).toHaveLength(1);
    expect(asks.load).toBe('failed');
    answers.shift()!(null);
    await flush();
    expect(asks.load).toBe('failed');
    asks.first();
    answers.shift()!(scenes(1));
    await flush();
    expect(asks.load).toBeNull();
  });
});
