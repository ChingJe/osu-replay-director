/**
 * Asks the helper for the library's background computation so that a beatmap it cannot finish
 * costs only itself. A batch is one request: an item that hangs or crashes the helper takes the
 * answers of the others with it. Whatever a batch leaves open is asked for again alone.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HelperError } from '../helper/client.ts';
import type { HelperClient, HelperClientErrorCode } from '../helper/client.ts';
import type { HelperRequestOptions } from '../helper/pp-requests.ts';
import type { PpItemResult } from '../helper/protocol.ts';

export interface ItemFailure {
  ok: false;
  error: { code: HelperClientErrorCode; message: string };
  /** Asking again would end the same way. */
  lasting: boolean;
}

/** An item's values, or why it has none. */
export type ItemOutcome<V> = ({ ok: true } & V) | ItemFailure;

export interface BatchAnswer<V> {
  calculatorVersion: string;
  results: PpItemResult<V>[];
}

export interface HelperWork<I, V> {
  /** Null is answered when the helper turns out to compute with another version than this. */
  calculatorVersion: string;
  ask(items: readonly I[]): Promise<BatchAnswer<V>>;
  /** Rejects when the helper does not compute anything (see {@link probeHelper}). */
  probe(): Promise<void>;
}

/** The outcome of an item in a batch; `open` when it is to be asked for alone. */
export type BatchOutcome<V> = ItemOutcome<V> | 'open';

/**
 * The outcome of every item, in order. Rejects when the helper itself does not work, and then
 * nothing is known about any item.
 */
export async function computeBatch<I, V>(
  work: HelperWork<I, V>,
  items: readonly I[],
): Promise<BatchOutcome<V>[] | null> {
  const answer = await answerTo(work, items);
  if (answer instanceof HelperError) {
    await work.probe();
    return items.map(() => 'open');
  }
  if (answer.calculatorVersion !== work.calculatorVersion) return null;
  return answer.results.map((result) => (gaveUp(result) ? 'open' : outcomeOf(result)));
}

/**
 * The outcome of an item that a batch left open. What fails here is the item's own doing:
 * neither the others nor what the computer was doing then can be the reason twice.
 */
export async function computeAlone<I, V>(
  work: HelperWork<I, V>,
  item: I,
): Promise<ItemOutcome<V> | null> {
  const answer = await answerTo(work, [item]);
  if (answer instanceof HelperError) {
    await work.probe();
    return { ok: false, error: answer, lasting: true };
  }
  if (answer.calculatorVersion !== work.calculatorVersion) return null;
  return outcomeOf(answer.results[0]!);
}

/** The helper's answer, or the error when the request ended without one that names an item. */
async function answerTo<I, V>(
  work: HelperWork<I, V>,
  items: readonly I[],
): Promise<BatchAnswer<V> | HelperError> {
  try {
    return await work.ask(items);
  } catch (error) {
    if (error instanceof HelperError && (error.code === 'TIMEOUT' || error.code === 'EXITED')) {
      return error;
    }
    throw error;
  }
}

/** Whether the helper gave up on an item for want of time or memory, which the others share. */
function gaveUp(result: PpItemResult<unknown>): boolean {
  return (
    !result.ok && (result.error.code === 'TIME_LIMIT' || result.error.code === 'OUT_OF_MEMORY')
  );
}

function outcomeOf<V>(result: PpItemResult<V>): ItemOutcome<V> {
  if (result.ok) return result;
  const lasting = result.error.code === 'INVALID_BEATMAP' || gaveUp(result);
  return { ok: false, error: result.error, lasting };
}

const PROBE_BEATMAP = `osu file format v14

[General]
Mode: 0

[Difficulty]
HPDrainRate:5
CircleSize:4
OverallDifficulty:5
ApproachRate:5
SliderMultiplier:1.4
SliderTickRate:1

[TimingPoints]
0,500,4,2,0,100,1,0

[HitObjects]
100,100,1000,1,0
200,200,1500,1,0
300,100,2000,1,0
`;

/**
 * Tells a helper that does not work from an item it cannot finish: asks it for a small beatmap
 * of our own, written to `folder`. Rejects when it does not compute that one either.
 */
export async function probeHelper(
  helper: Pick<HelperClient, 'ppStars'>,
  folder: string,
  options: HelperRequestOptions,
): Promise<void> {
  const file = path.join(folder, 'probe.osu');
  await mkdir(folder, { recursive: true });
  await writeFile(file, PROBE_BEATMAP);
  const { results } = await helper.ppStars({ beatmaps: [{ path: file, mods: [] }] }, options);
  const result = results[0];
  if (result?.ok !== true) {
    throw new HelperError('UNAVAILABLE', `The helper computes nothing (${result?.error.message})`);
  }
}
