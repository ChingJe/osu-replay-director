import { describe, expect, it } from 'vitest';
import { LINK_TIMING, LinkModel, MAX_VERSIONS } from '../src/style-folders/link-state.ts';
import type { ReadOutcome, Task } from '../src/style-folders/link-state.ts';

const id = (n: number): string => `draft-${n.toString(16).padStart(16, '0')}:combo.rules`;
const good = (n: number): ReadOutcome => ({ kind: 'good', id: id(n), type: 'combo' });

/** A machine whose folder holds content 0, and a helper that does what a task asks. */
function machine() {
  const model = new LinkModel('combo', id(0));
  let time = 0;
  const task = (): Task => model.task(time);
  /** Lists the folder as `print` and moves on by one poll. */
  const list = (print: string): void => {
    const asked = task();
    expect(asked.kind).toBe('list');
    model.listed((asked as Extract<Task, { kind: 'list' }>).epoch, time, { kind: 'found', print });
  };
  const read = (print: string, outcome: ReadOutcome, after = print): void => {
    const asked = task();
    expect(asked.kind).toBe('read');
    const { epoch, again } = asked as Extract<Task, { kind: 'read' }>;
    model.readDone(epoch, time, again, outcome, print, { kind: 'found', print: after });
  };
  const keep = (n: number, ok = true, permanent = false): void => {
    const asked = task();
    expect(asked).toMatchObject({ kind: 'keep', id: id(n) });
    model.kept(
      (asked as Extract<Task, { kind: 'keep' }>).epoch,
      time,
      id(n),
      ok ? { ok } : { ok, message: 'full', permanent },
    );
  };
  /** Moves on in poll steps listing `print`, until `ms` have passed. */
  const listFor = (print: string, ms: number): void => {
    for (let spent = 0; spent < ms; spent += LINK_TIMING.pollMs) {
      const asked = task();
      if (asked.kind === 'list') {
        model.listed(asked.epoch, time, { kind: 'found', print });
      }
      time += LINK_TIMING.pollMs;
    }
  };
  const wait = (ms: number): void => {
    time += ms;
  };
  return { model, task, list, read, keep, wait, listFor, now: () => time };
}

describe('the rules of a watched folder', () => {
  it('lists first, and reads only after two listings in a row are alike', () => {
    const m = machine();
    expect(m.task()).toMatchObject({ kind: 'list' });
    m.list('a');
    // Not due for half a second.
    expect(m.task()).toEqual({ kind: 'wait', until: LINK_TIMING.pollMs });
    m.wait(LINK_TIMING.pollMs);
    m.list('b');
    m.wait(LINK_TIMING.pollMs);
    m.list('b');
    expect(m.task()).toMatchObject({ kind: 'read', print: 'b', again: false });
  });

  it('makes a version only when the read content differs from the newest, and shows it', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(0));
    expect(m.model.snapshot().versions).toHaveLength(1);
    m.wait(500);
    m.list('b');
    m.wait(500);
    m.list('b');
    m.read('b', good(1));
    expect(m.task()).toMatchObject({ kind: 'keep', id: id(1) });
    m.keep(1);
    const { versions, shown, families } = m.model.snapshot();
    expect(versions.map((v) => v.number)).toEqual([1, 2]);
    expect(shown).toBe(2);
    expect(families['']).toEqual([id(0), id(1)]);
  });

  it('drops what a read saw when the folder changed while it was read', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1), 'changed');
    expect(m.model.snapshot().versions).toHaveLength(1);
    // The new print is the previous one now: one more listing alike and it is read.
    m.wait(500);
    m.list('changed');
    expect(m.task()).toMatchObject({ kind: 'read', print: 'changed' });
  });

  it('reads once more after each change, and only once', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(0));
    // A little before the time: the listing is alike, and nothing is read.
    m.wait(LINK_TIMING.rereadMs - 100);
    m.list('a');
    expect(m.task().kind).toBe('wait');
    m.wait(LINK_TIMING.pollMs);
    m.list('a');
    expect(m.task()).toMatchObject({ kind: 'read', again: true });
    // The same listing and a different content: it is a version.
    m.read('a', good(1));
    expect(m.task()).toMatchObject({ kind: 'keep' });
    m.keep(1);
    // That read was the second: no third.
    m.wait(LINK_TIMING.rereadMs * 3);
    m.list('a');
    expect(m.task().kind).toBe('wait');
  });

  it('lists the problems of an unusable folder once it has stood so for two seconds, and keeps the versions', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', { kind: 'problems', lines: ['style.json: is missing'], omitted: 3 });
    // A picture saved a moment before the style.json that names it is no error: not yet.
    expect(m.model.snapshot().problems).toEqual([]);
    m.wait(LINK_TIMING.problemsAfterMs - 500 - 1);
    m.list('a');
    expect(m.model.snapshot().problems).toEqual([]);
    expect(m.task()).toEqual({ kind: 'wait', until: LINK_TIMING.problemsAfterMs });
    m.wait(1);
    m.task();
    const state = m.model.snapshot();
    expect(state.problems).toEqual(['style.json: is missing']);
    expect(state.omitted).toBe(3);
    expect(state.versions).toHaveLength(1);
    m.wait(500);
    m.list('b');
    m.wait(500);
    m.list('b');
    m.read('b', good(0));
    expect(m.model.snapshot().problems).toEqual([]);
    expect(m.model.snapshot().versions).toHaveLength(1);
  });

  it('does not tell the problems of a content that changed again before the two seconds', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', {
      kind: 'problems',
      lines: ['images/x.png: is not listed in style.json'],
      omitted: 0,
    });
    // The style.json that names it is saved: a usable folder, and the error was never told.
    m.wait(900);
    m.list('b');
    m.wait(500);
    m.list('b');
    m.read('b', good(1));
    m.keep(1);
    expect(m.model.snapshot().problems).toEqual([]);
    m.wait(LINK_TIMING.problemsAfterMs * 2);
    m.list('b');
    expect(m.model.snapshot().problems).toEqual([]);
    expect(m.model.snapshot().versions).toHaveLength(2);
  });

  it('waits for a file it cannot read, and lists it as an error only after five seconds', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', { kind: 'unreadable', message: 'The folder could not be read (EBUSY).' });
    expect(m.model.snapshot().problems).toEqual([]);
    for (let i = 0; i < 9; i++) {
      m.wait(500);
      m.list('a');
      m.wait(500);
      m.list('a');
      const asked = m.task();
      if (asked.kind === 'read') {
        m.read('a', { kind: 'unreadable', message: 'The folder could not be read (EBUSY).' });
      }
    }
    expect(m.model.snapshot().problems).toEqual(['The folder could not be read (EBUSY).']);
    // It reads, and the error goes.
    m.wait(500);
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(0));
    expect(m.model.snapshot().problems).toEqual([]);
  });

  it('says the folder is gone after two looks that find nothing, and not before', () => {
    const m = machine();
    const missing = (): void => {
      const asked = m.task() as Extract<Task, { kind: 'list' }>;
      m.model.listed(asked.epoch, m.now(), { kind: 'missing' });
    };
    missing();
    expect(m.model.snapshot().problems).toEqual([]);
    m.wait(LINK_TIMING.missingPollMs);
    missing();
    expect(m.model.snapshot().problems).toEqual(['The folder is not there any more.']);
    // A look finds it: the note goes.
    m.wait(LINK_TIMING.missingPollMs);
    m.list('a');
    expect(m.model.snapshot().problems).toEqual([]);
  });

  it('says the style changed type, and makes no version of it', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', { kind: 'good', id: 'draft-0000000000000009:pp.other', type: 'pp' });
    expect(m.model.snapshot().problems).toEqual([
      'The style changed from combo to pp; this folder is used by combo clips.',
    ]);
    expect(m.model.snapshot().versions).toHaveLength(1);
  });

  it('keeps at most 20 versions, numbered on', () => {
    const m = machine();
    for (let n = 1; n <= 25; n++) {
      m.wait(500);
      m.list(`p${n}`);
      m.wait(500);
      m.list(`p${n}`);
      m.read(`p${n}`, good(n));
      m.keep(n);
    }
    const { versions, shown } = m.model.snapshot();
    expect(versions).toHaveLength(MAX_VERSIONS);
    expect(versions[0]!.number).toBe(7);
    expect(versions[MAX_VERSIONS - 1]!.number).toBe(26);
    expect(shown).toBe(26);
  });

  it('retries keeping a version after a wait that grows from five to sixty seconds, and lists why', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1, false);
    expect(m.model.snapshot().problems).toEqual(['full']);
    expect(m.model.snapshot().versions).toHaveLength(1);
    for (const waitMs of [5000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
      m.wait(waitMs - 1);
      expect(m.task().kind).not.toBe('keep');
      m.wait(1);
      expect(m.task()).toMatchObject({ kind: 'keep', id: id(1) });
      m.keep(1, false);
    }
    m.wait(60_000);
    m.keep(1);
    expect(m.model.snapshot().problems).toEqual([]);
    expect(m.model.snapshot().versions).toHaveLength(2);
  });

  it('does not try again to keep a content that can never be kept, until the content changes', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1, false, true);
    expect(m.model.snapshot().problems).toEqual(['full']);
    // Hours later, with the same content read again and again: no second try.
    for (let i = 0; i < 20; i++) {
      m.wait(10 * 60_000);
      const asked = m.task();
      if (asked.kind === 'read') m.read('a', good(1));
      else m.list('a');
      expect(m.task().kind).not.toBe('keep');
    }
    expect(m.model.snapshot().problems).toEqual(['full']);
    // The content changes to another that can be kept: the line goes and a version is made.
    m.wait(500);
    m.list('b');
    m.wait(500);
    m.list('b');
    m.read('b', good(2));
    m.keep(2);
    expect(m.model.snapshot().problems).toEqual([]);
    // Back to the first content: tried once more, as the contents changed in between.
    m.wait(500);
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    expect(m.task()).toMatchObject({ kind: 'keep', id: id(1) });
  });

  it('drops a version it could not keep when the folder turns bad meanwhile', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1, false);
    m.wait(500);
    m.list('b');
    m.wait(500);
    m.list('b');
    m.read('b', { kind: 'problems', lines: ['style.json: bad'], omitted: 0 });
    m.wait(LINK_TIMING.keepRetryMs);
    expect(m.task().kind).not.toBe('keep');
    expect(m.model.snapshot().versions).toHaveLength(1);
  });
});

describe('a folder that cannot be listed', () => {
  const failed = { kind: 'failed' as const, message: 'The folder could not be listed (EBUSY).' };

  /** Lists `listing` at the time the machine asks, then moves on half a second. */
  function listAs(
    m: ReturnType<typeof machine>,
    listing: Parameters<LinkModel['listed']>[2],
  ): void {
    const asked = m.task();
    if (asked.kind === 'list') m.model.listed(asked.epoch, m.now(), listing);
    m.wait(LINK_TIMING.pollMs);
  }

  it('says so once it has lasted five seconds, and not before', () => {
    const m = machine();
    listAs(m, { kind: 'found', print: 'a' });
    for (let i = 0; i < 9; i++) listAs(m, failed);
    expect(m.model.snapshot().problems).toEqual([]);
    listAs(m, failed);
    listAs(m, failed);
    expect(m.model.snapshot().problems).toEqual([failed.message]);
  });

  it('forgets the error when listing works again, whether or not the files changed', () => {
    for (const print of ['a', 'other']) {
      const m = machine();
      // The folder was read and is known as 'a'.
      m.list('a');
      m.wait(500);
      m.list('a');
      m.read('a', good(0));
      for (let i = 0; i < 14; i++) listAs(m, failed);
      expect(m.model.snapshot().problems).toEqual([failed.message]);
      // It lists again (as it was, or changed) and nothing else asks the error to go: it goes.
      listAs(m, { kind: 'found', print });
      expect(m.model.snapshot().problems).toEqual([]);
      for (let i = 0; i < 100; i++) listAs(m, { kind: 'found', print });
      expect(m.model.snapshot().problems).toEqual([]);
    }
  });
});

describe('the fresh read before a version is put back', () => {
  function started(replace: boolean) {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1);
    const start = m.model.beginUse(1);
    if (start.kind !== 'reread') throw new Error('not started');
    const unreadable: ReadOutcome = {
      kind: 'unreadable',
      message: 'The folder could not be read (EBUSY).',
    };
    return { m, epoch: start.epoch, unreadable, replace };
  }

  it('is tried again a few times, after a moment each, before the person is asked', () => {
    const { m, epoch, unreadable } = started(false);
    for (let tries = 0; tries < 3; tries++) {
      expect(m.model.checked(epoch, m.now(), unreadable, false)).toEqual({ kind: 'again' });
      // Not before the moment is over.
      expect(m.task()).toEqual({ kind: 'wait', until: m.now() + LINK_TIMING.rereadRetryMs });
      m.wait(LINK_TIMING.rereadRetryMs);
      expect(m.task()).toEqual({ kind: 'reread', epoch });
    }
    expect(m.model.checked(epoch, m.now(), unreadable, false)).toEqual({ kind: 'unsaved' });
  });

  it('is read as it is when it can be read at a later try', () => {
    const { m, epoch, unreadable } = started(false);
    expect(m.model.checked(epoch, m.now(), unreadable, false)).toEqual({ kind: 'again' });
    m.wait(LINK_TIMING.rereadRetryMs);
    expect(m.model.checked(epoch, m.now(), good(1), false)).toMatchObject({ kind: 'write' });
  });

  it('writes nothing over a folder that cannot be read even when told to replace', () => {
    const { m, epoch, unreadable } = started(true);
    for (let tries = 0; tries < 3; tries++) {
      m.model.checked(epoch, m.now(), unreadable, true);
      m.wait(LINK_TIMING.rereadRetryMs);
    }
    expect(m.model.checked(epoch, m.now(), unreadable, true)).toEqual({
      kind: 'failed',
      message: 'The folder could not be read (EBUSY). Nothing was written.',
    });
    // Watching goes on: the folder is listed and read like any other change.
    expect(m.task()).toMatchObject({ kind: 'list' });
  });
});

describe('answers that were asked before something else began', () => {
  it('are not applied: a listing asked before a pause, a write asked before a pause', () => {
    const m = machine();
    const asked = m.task() as Extract<Task, { kind: 'list' }>;
    m.model.pause();
    m.model.resume(m.now());
    // Two alike listings would ask for a read if they were taken.
    m.model.listed(asked.epoch, m.now(), { kind: 'found', print: 'x' });
    m.wait(500);
    m.model.listed(asked.epoch, m.now(), { kind: 'found', print: 'x' });
    expect(m.task().kind).toBe('list');
    // The listing of the same epoch is not taken while the machine is paused either.
    const fresh = m.task() as Extract<Task, { kind: 'list' }>;
    m.model.pause();
    m.model.listed(fresh.epoch, m.now(), { kind: 'found', print: 'y' });
    m.model.resume(m.now());
    const current = (m.task() as Extract<Task, { kind: 'list' }>).epoch;
    expect(current).toBeGreaterThan(fresh.epoch);
    m.model.listed(current, m.now(), { kind: 'found', print: 'y' });
    m.wait(500);
    m.model.listed(current, m.now(), { kind: 'found', print: 'y' });
    expect(m.task()).toMatchObject({ kind: 'read', print: 'y' });
  });

  it('are not applied to a version put back: the write of a stopped put-back changes no version', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1);
    const start = m.model.beginUse(1);
    if (start.kind !== 'reread') throw new Error('not started');
    const check = m.model.checked(start.epoch, m.now(), good(1), false);
    if (check.kind !== 'write') throw new Error('no write');
    m.model.pause();
    expect(m.model.usingEpoch(check.epoch)).toBe(false);
    expect(m.model.wrote(check.epoch, m.now(), true)).toBe(false);
    expect(m.model.snapshot().versions.map((version) => version.number)).toEqual([1, 2]);
    // A machine that was stopped does not take the answer of a write either.
    const stopped = machine();
    stopped.list('a');
    stopped.wait(500);
    stopped.list('a');
    stopped.read('a', good(1));
    stopped.keep(1);
    const begun = stopped.model.beginUse(1);
    if (begun.kind !== 'reread') throw new Error('not started');
    const toWrite = stopped.model.checked(begun.epoch, stopped.now(), good(1), false);
    if (toWrite.kind !== 'write') throw new Error('no write');
    stopped.model.stop();
    expect(stopped.model.wrote(toWrite.epoch, stopped.now(), true)).toBe(false);
    expect(stopped.model.snapshot().versions).toHaveLength(2);
    // Nor to a later put-back of the same machine.
    m.model.resume(m.now());
    const again = m.model.beginUse(1);
    if (again.kind !== 'reread') throw new Error('not started');
    expect(m.model.wrote(check.epoch, m.now(), true)).toBe(false);
    expect(m.model.snapshot().versions.map((version) => version.number)).toEqual([1, 2]);
  });

  it('are not applied after a pause when the pause was the only thing that changed the epoch', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    const read = m.task() as Extract<Task, { kind: 'read' }>;
    m.model.pause();
    m.model.resume(m.now());
    m.model.readDone(read.epoch, m.now(), false, good(5), 'a', { kind: 'found', print: 'a' });
    expect(m.model.snapshot().versions).toHaveLength(1);
    expect(m.task()).toMatchObject({ kind: 'list' });
  });
});

describe('the content of the newest version, read again', () => {
  it('makes no version while an older version is the one shown, and shows the older one still', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1);
    expect(m.model.show(1)).toBe(true);
    // The read that follows each change, a few seconds later, finds the newest content again.
    m.wait(LINK_TIMING.rereadMs);
    const asked = m.task();
    if (asked.kind === 'list') m.list('a');
    m.wait(500);
    if (m.task().kind === 'read') m.read('a', good(1));
    for (let i = 0; i < 4; i++) {
      m.wait(LINK_TIMING.rereadMs);
      const next = m.task();
      if (next.kind === 'list') m.list('a');
      else if (next.kind === 'read') m.read('a', good(1));
      expect(m.task().kind).not.toBe('keep');
    }
    expect(m.model.snapshot().versions.map((version) => version.number)).toEqual([1, 2]);
    expect(m.model.snapshot().shown).toBe(1);
  });
});

describe('what a person asks of a watched folder', () => {
  it('shows another version until a new one comes, and refuses a number that is not listed', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1);
    expect(m.model.show(1)).toBe(true);
    expect(m.model.snapshot().shown).toBe(1);
    expect(m.model.show(9)).toBe(false);
    m.wait(500);
    m.list('b');
    m.wait(500);
    m.list('b');
    m.read('b', good(2));
    m.keep(2);
    expect(m.model.snapshot().shown).toBe(3);
  });

  it('puts a version back: reads afresh, asks when the folder holds what no version does, writes, adds one', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1);
    const start = m.model.beginUse(1);
    expect(start).toMatchObject({ kind: 'reread' });
    if (start.kind !== 'reread') return;
    // The folder holds something that is in no version.
    expect(m.model.checked(start.epoch, m.now(), good(7), false)).toEqual({ kind: 'unsaved' });
    // Asked again, with the person's say-so.
    const again = m.model.beginUse(1);
    if (again.kind !== 'reread') throw new Error('not started');
    const check = m.model.checked(again.epoch, m.now(), good(7), true);
    expect(check).toMatchObject({ kind: 'write', number: 1, id: id(0) });
    if (check.kind !== 'write') return;
    expect(m.model.wrote(check.epoch, m.now(), true)).toBe(true);
    const { versions, shown } = m.model.snapshot();
    expect(versions.map((v) => v.number)).toEqual([1, 2, 3]);
    expect(versions[2]!.styles['']).toBe(id(0));
    expect(shown).toBe(3);
  });

  it('writes without asking when the folder holds one of the versions', () => {
    const m = machine();
    const start = m.model.beginUse(1);
    if (start.kind !== 'reread') throw new Error('not started');
    expect(m.model.checked(start.epoch, m.now(), good(0), false)).toMatchObject({ kind: 'write' });
  });

  it('leaves the versions as they were when the write fails, and reads the folder afresh', () => {
    const m = machine();
    m.list('a');
    m.wait(500);
    m.list('a');
    m.read('a', good(1));
    m.keep(1);
    const start = m.model.beginUse(1);
    if (start.kind !== 'reread') throw new Error('not started');
    const check = m.model.checked(start.epoch, m.now(), good(1), false);
    if (check.kind !== 'write') throw new Error('no write');
    m.model.wrote(check.epoch, m.now(), false);
    expect(m.model.snapshot().versions).toHaveLength(2);
    // The next thing is a listing, and then the folder is read, whatever it holds.
    expect(m.task()).toMatchObject({ kind: 'list' });
  });

  it('ignores the answer to anything asked before it was paused, stopped or sent to put a version back', () => {
    const m = machine();
    const asked = m.task() as Extract<Task, { kind: 'list' }>;
    m.model.pause();
    m.model.listed(asked.epoch, m.now(), { kind: 'missing' });
    m.model.resume(m.now());
    expect(m.model.snapshot().problems).toEqual([]);
    // A read asked for, then a put-back starts: the read's answer is not applied.
    m.list('a');
    m.wait(500);
    m.list('a');
    const read = m.task() as Extract<Task, { kind: 'read' }>;
    const start = m.model.beginUse(1);
    expect(start.kind).toBe('reread');
    m.model.readDone(read.epoch, m.now(), false, good(5), 'a', { kind: 'found', print: 'a' });
    expect(m.model.snapshot().versions).toHaveLength(1);
    // A task is never given while paused or stopped.
    m.model.pause();
    expect(m.model.beginUse(1)).toEqual({ kind: 'refused', reason: 'busy' });
    m.model.stop();
    expect(m.task()).toEqual({ kind: 'halt' });
  });

  it('counts a revision for every change of what the page is told, and for nothing else', () => {
    const m = machine();
    const start = m.model.snapshot().revision;
    m.list('a');
    m.wait(500);
    m.list('a');
    expect(m.model.snapshot().revision).toBe(start);
    m.read('a', good(1));
    m.keep(1);
    expect(m.model.snapshot().revision).toBe(start + 1);
    m.model.show(1);
    expect(m.model.snapshot().revision).toBe(start + 2);
    m.model.show(1);
    expect(m.model.snapshot().revision).toBe(start + 2);
  });
});
