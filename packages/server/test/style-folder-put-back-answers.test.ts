/**
 * A put-back or a save is answered by its own steps only, also when the link is paused and
 * resumed while they run.
 */
import { expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { LinkModel } from '../src/style-folders/link-state.ts';
import { LinkRunner } from '../src/style-folders/link-watch.ts';
import type { LinkEnvironment, UseResult, WriteResult } from '../src/style-folders/link-watch.ts';

const idOf = (n: number): string => `draft-${String(n).padStart(16, '0')}:combo.model`;

interface Later<T> {
  readonly promise: Promise<T>;
  done(value: T): void;
  fail(error: Error): void;
}

function later<T>(): Later<T> {
  let done!: (value: T) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    done = resolve;
    fail = reject;
  });
  return { promise, done, fail };
}

const GOOD = {
  outcome: { kind: 'good', id: idOf(0), content: { styles: { '': idOf(0) }, layout: null } },
  proof: 'proof',
};

/** A link whose fresh reads and writes end only when the test says so. */
function link() {
  const rereads: Later<void>[] = [];
  const writes: { layoutOnly: boolean; end: Later<WriteResult> }[] = [];
  const env = {
    list: async () => ({ kind: 'ok', print: 'print' }),
    read: async () => ({ ...GOOD, payload: null }),
    keep: async () => ({ ok: true }),
    retain() {},
    reread: async () => {
      const read = later<void>();
      rereads.push(read);
      await read.promise;
      return GOOD;
    },
    writeBack: (_id: string, _proof: string, _stop: () => boolean, layoutOnly: boolean) => {
      const end = later<WriteResult>();
      writes.push({ layoutOnly, end });
      return end.promise;
    },
  } as unknown as LinkEnvironment<{ id: string }, string>;
  const model = new LinkModel(null, idOf(0), {
    styles: { '': idOf(0) },
    layout: { sha256: 'a', text: '{}' },
  });
  const runner = new LinkRunner(
    model,
    env,
    () => 1_000_000,
    () => {},
  );
  /** Saves the layout of version `n`; `answer` is what it was told, `never` until then. */
  const save = (n: number) => {
    const seen: { answer: UseResult['status'] | 'refused' | 'never' } = { answer: 'never' };
    void runner
      .saveVersion(
        idOf(0),
        { styles: { '': idOf(0) }, layout: { sha256: String(n), text: '{}' } },
        false,
        true,
      )
      .then((result) => {
        seen.answer = result.status;
      });
    return seen;
  };
  return { runner, rereads, writes, save };
}

it('does not answer a save with the fresh read of a save asked for before a pause', async () => {
  const { runner, rereads, writes, save } = link();
  const first = save(1);
  const read = runner.step();
  runner.pause();
  runner.resume();
  const second = save(2);
  rereads[0]!.done();
  await read;
  await nextTurn();
  expect([first.answer, second.answer]).toEqual(['gone', 'never']);
  const own = runner.step();
  await nextTurn();
  rereads[1]!.done();
  await own;
  void runner.step();
  await nextTurn();
  expect(writes.map((write) => write.layoutOnly)).toEqual([true]);
});

it('answers a save whose write was under way when the link was paused, and only that one', async () => {
  const { runner, rereads, writes, save } = link();
  const first = save(1);
  const read = runner.step();
  await nextTurn();
  rereads[0]!.done();
  await read;
  const write = runner.step();
  await nextTurn();
  runner.pause();
  runner.resume();
  const second = save(2);
  writes[0]!.end.done({ ok: true });
  await write;
  await nextTurn();
  expect([first.answer, second.answer]).toEqual(['done', 'never']);
});

it.each([
  ['stays paused', false],
  ['is resumed and saves another', true],
])(
  'answers a save whose write failed after the link was paused, then %s: it is gone',
  async (_, again) => {
    const { runner, rereads, writes, save } = link();
    const first = save(1);
    const read = runner.step();
    await nextTurn();
    rereads[0]!.done();
    await read;
    const write = runner.step();
    await nextTurn();
    runner.pause();
    if (again) runner.resume();
    const second = again ? save(2) : { answer: 'never' };
    writes[0]!.end.fail(new Error('the disk is full'));
    await expect(write).rejects.toThrow('the disk is full');
    await nextTurn();
    expect([first.answer, second.answer]).toEqual(['gone', 'never']);
  },
);

it('answers a save whose write threw by the write that is tried again', async () => {
  const { runner, rereads, writes, save } = link();
  const first = save(1);
  const read = runner.step();
  await nextTurn();
  rereads[0]!.done();
  await read;
  const write = runner.step();
  await nextTurn();
  writes[0]!.end.fail(new Error('the disk is full'));
  await expect(write).rejects.toThrow('the disk is full');
  await nextTurn();
  expect(first.answer).toBe('never');
  const again = runner.step();
  await nextTurn();
  writes[1]!.end.done({ ok: true });
  await again;
  await nextTurn();
  expect(first.answer).toBe('done');
});

it('answers a save asked for while the write of another failed by its own write', async () => {
  const { runner, rereads, writes, save } = link();
  const first = save(1);
  const read = runner.step();
  await nextTurn();
  rereads[0]!.done();
  await read;
  const write = runner.step();
  await nextTurn();
  runner.pause();
  runner.resume();
  const second = save(2);
  writes[0]!.end.fail(new Error('the disk is full'));
  await expect(write).rejects.toThrow('the disk is full');
  const own = runner.step();
  await nextTurn();
  rereads[1]!.done();
  await own;
  const again = runner.step();
  await nextTurn();
  writes[1]!.end.done({ ok: true });
  await again;
  await nextTurn();
  expect([first.answer, second.answer]).toEqual(['gone', 'done']);
});
