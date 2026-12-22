/**
 * One batch of the library's background computation, asked of the helper so that a beatmap it
 * cannot finish costs only itself. A batch is one request, and an item that hangs or crashes the
 * helper takes the answers of the others with it; the items are then asked for one at a time.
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

interface BatchAnswer<V> {
  calculatorVersion: string;
  results: PpItemResult<V>[];
}

export interface BatchRequest<I, V> {
  items: readonly I[];
  /** Null is answered when the helper turns out to compute with another version than this. */
  calculatorVersion: string;
  ask(items: readonly I[]): Promise<BatchAnswer<V>>;
  /** Rejects when the helper does not compute anything (see {@link probeHelper}). */
  probe(): Promise<void>;
}

/**
 * The outcome of every item, in order. An item that was not finished is asked for once more,
 * alone: neither the others nor what the computer was doing then can be the reason twice.
 * Rejects when the helper itself does not work, and then nothing is known about any item.
 */
export async function computeBatch<I, V>(
  request: BatchRequest<I, V>,
): Promise<ItemOutcome<V>[] | null> {
  const together = await answerTo(request, request.items);
  if (together instanceof HelperError) return computeAlone(request, request.items);
  if (together.calculatorVersion !== request.calculatorVersion) return null;
  const slow = request.items.filter((_, index) => isSlow(together.results[index]));
  const alone = await computeAlone(request, slow);
  if (alone === null) return null;
  return together.results.map((result) => (isSlow(result) ? alone.shift()! : outcomeOf(result)));
}

async function computeAlone<I, V>(
  request: BatchRequest<I, V>,
  items: readonly I[],
): Promise<ItemOutcome<V>[] | null> {
  const outcomes: ItemOutcome<V>[] = [];
  for (const item of items) {
    const answer = await answerTo(request, [item]);
    if (answer instanceof HelperError) {
      await request.probe();
      outcomes.push({ ok: false, error: answer, lasting: true });
    } else if (answer.calculatorVersion !== request.calculatorVersion) return null;
    else outcomes.push(outcomeOf(answer.results[0]!));
  }
  return outcomes;
}

/** The helper's answer, or the error when the request ended without one that names an item. */
async function answerTo<I, V>(
  request: BatchRequest<I, V>,
  items: readonly I[],
): Promise<BatchAnswer<V> | HelperError> {
  try {
    return await request.ask(items);
  } catch (error) {
    if (error instanceof HelperError && (error.code === 'TIMEOUT' || error.code === 'EXITED')) {
      return error;
    }
    throw error;
  }
}

function isSlow(result: PpItemResult<unknown> | undefined): boolean {
  return result?.ok === false && result.error.code === 'TIME_LIMIT';
}

function outcomeOf<V>(result: PpItemResult<V>): ItemOutcome<V> {
  if (result.ok) return result;
  const lasting = result.error.code === 'INVALID_BEATMAP' || result.error.code === 'TIME_LIMIT';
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
