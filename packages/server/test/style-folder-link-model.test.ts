/**
 * The model test of a watched folder: the real state machine and runner against a made-up folder
 * and a clock the test turns. Every seed is one long run of events in a random order (saves that
 * are good, bad or written in two halves, a save that changes nothing but a time, a return to
 * an earlier content, the folder going away and coming back, a file that cannot be read, a draft
 * that cannot be kept, a version shown or put back while a step is under way, the project
 * closing and opening), and the rules of `link-state.ts` are checked after every one of them,
 * and once more after the folder was left quiet.
 */
import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { LinkModel, MAX_VERSIONS } from '../src/style-folders/link-state.ts';
import type { KeepResult, Listing, ReadOutcome } from '../src/style-folders/link-state.ts';
import { LinkRunner } from '../src/style-folders/link-watch.ts';
import type {
  FolderRead,
  LinkEnvironment,
  UseResult,
  WriteResult,
} from '../src/style-folders/link-watch.ts';

const TYPE = 'combo' as const;
/** How many different contents a folder can hold: few, so that it often goes back to one. */
const CONTENTS = 6;

/** The id of the draft kept for the content `n`. */
const idOf = (n: number): string => `draft-${n.toString(16).padStart(16, '0')}:combo.model`;
/** What a good folder holds for the content `n`: of the same length for every `n`, so that only the time tells two saves apart. */
const goodText = (n: number): string => `good:${n.toString().padStart(4, '0')}`;

interface Deferred {
  promise: Promise<void>;
  resolve(): void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A made-up folder of one file, and what the real one does to the machine. */
class FakeFolder implements LinkEnvironment<{ id: string }, string> {
  text = goodText(0);
  there = true;
  /** When the file was last written, as the disk keeps it. */
  written = 0;
  /** How coarse the disk's clock is, ms. */
  grain: number;
  listFails = false;
  readFails = false;
  keepFails = false;
  writeFails = false;
  /** What every effect waits for: the test lets it go after the events it wants to happen meanwhile. */
  gate: Deferred = deferred();
  /** Every content that was ever on the disk in a form that was usable. */
  everUsable = new Set<string>();
  kept = new Set<string>();
  writes = 0;
  retained: readonly string[] = [];
  now: () => number;

  constructor(grain: number, now: () => number) {
    this.grain = grain;
    this.now = now;
    this.everUsable.add(idOf(0));
    this.retained = [idOf(0)];
  }

  /** Writes `text` to the file: the time it is written at is the disk's, not the clock's. */
  save(text: string): void {
    this.text = text;
    this.written = Math.floor(this.now() / this.grain) * this.grain;
    const match = /^good:(\d+)$/.exec(text);
    if (match !== null) this.everUsable.add(idOf(Number(match[1])));
  }

  /** What listing the folder shows now: the name, size and time of the file. */
  print(): string {
    return `${this.text.length}@${this.written}`;
  }

  /** The id of the content the folder holds now, when it is usable. */
  usableId(): string | null {
    const match = /^good:(\d+)$/.exec(this.text);
    return this.there && match !== null ? idOf(Number(match[1])) : null;
  }

  async list(): Promise<Listing> {
    const print = this.print();
    const there = this.there;
    const fails = this.listFails;
    await this.gate.promise;
    if (!there) return { kind: 'missing' };
    if (fails) return { kind: 'failed', message: 'The folder could not be listed.' };
    return { kind: 'found', print };
  }

  async read(): Promise<FolderRead<{ id: string }>> {
    const id = this.usableId();
    const there = this.there;
    const fails = this.readFails;
    const text = this.text;
    await this.gate.promise;
    if (!there || fails) {
      return {
        outcome: { kind: 'unreadable', message: 'The folder could not be read.' },
        payload: null,
      };
    }
    if (id === null) {
      return {
        outcome: { kind: 'problems', lines: [`style.json: ${text} is not usable`], omitted: 0 },
        payload: null,
      };
    }
    return { outcome: { kind: 'good', id, type: TYPE }, payload: { id } };
  }

  async keep(payload: { id: string }): Promise<KeepResult> {
    const fails = this.keepFails;
    await this.gate.promise;
    if (fails)
      return { ok: false, message: 'The drive ran out of space; the version was not kept.' };
    this.kept.add(payload.id);
    return { ok: true };
  }

  /** What a fresh read before a put-back sees: the read, and the print as the proof. */
  async reread(): Promise<{ outcome: ReadOutcome; proof: string | null }> {
    const read = await this.read();
    return {
      outcome: read.outcome,
      proof: read.outcome.kind === 'unreadable' ? null : this.print(),
    };
  }

  async writeBack(id: string, proof: string, shouldStop: () => boolean): Promise<WriteResult> {
    await this.gate.promise;
    if (shouldStop()) return { ok: false, reason: 'stopped' };
    // A save after the fresh read is not written over.
    if (proof !== this.print()) return { ok: false, reason: 'changed' };
    this.writes += 1;
    if (this.writeFails) {
      return { ok: false, reason: 'failed', message: 'style.json: could not be written' };
    }
    this.save(goodText(Number.parseInt(id.slice('draft-'.length, 'draft-'.length + 16), 16)));
    return { ok: true };
  }

  retain(ids: readonly string[]): void {
    this.retained = ids;
  }
}

/** One run: what happens, and the rules checked after each event. */
async function run(seed: number): Promise<void> {
  const rng = random(seed);
  const pick = (count: number): number => Math.floor(rng() * count);
  let time = 1_000;
  const now = (): number => time;
  const folder = new FakeFolder(pick(2) === 0 ? 1 : 2000, now);
  const model = new LinkModel(TYPE, idOf(0));
  let announced = 0;
  const runner = new LinkRunner(model, folder, now, () => {
    announced += 1;
  });
  /** Whether the person looked at a version that is not the newest, since a version last came. */
  let picked = false;
  let paused = false;
  let previous = JSON.stringify({ ...model.snapshot(), revision: 0 });
  let previousRevision = model.snapshot().revision;
  let previousLatest = model.latest.number;
  /** The put-backs not answered yet. */
  const asked: { number: number; id: string; writesBefore: number; result: Promise<unknown> }[] =
    [];
  const answers: Promise<void>[] = [];

  /** The rules that hold after every event. */
  const check = (): void => {
    const snapshot = model.snapshot();
    const numbers = snapshot.versions.map((version) => version.number);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.length).toBeLessThanOrEqual(MAX_VERSIONS);
    for (let i = 1; i < numbers.length; i++) {
      expect(numbers[i]).toBeGreaterThan(numbers[i - 1]!);
      // Adjacent versions differ in content.
      expect(snapshot.versions[i]!.styles['']).not.toBe(snapshot.versions[i - 1]!.styles['']);
    }
    for (const version of snapshot.versions) {
      expect(folder.everUsable.has(version.styles[''] as string)).toBe(true);
      expect(snapshot.families[''] ?? []).toContain(version.styles['']);
    }
    expect(new Set(snapshot.families[''] ?? []).size).toBe((snapshot.families[''] ?? []).length);
    expect(numbers).toContain(snapshot.shown);
    // The newest version is shown unless the person looked at another since it came.
    if (model.latest.number !== previousLatest) picked = false;
    previousLatest = model.latest.number;
    if (!picked) expect(snapshot.shown).toBe(model.latest.number);
    // The page is told of every change, and only of changes.
    const shown = JSON.stringify({ ...snapshot, revision: 0 });
    if (shown === previous) expect(snapshot.revision).toBe(previousRevision);
    else expect(snapshot.revision).toBeGreaterThan(previousRevision);
    previous = shown;
    previousRevision = snapshot.revision;
    // What is kept is what the versions name.
    expect([...folder.retained].sort()).toEqual(model.versionIds().sort());
  };

  /** One step of the runner, with the events that happen while it is under way. */
  const step = async (events: () => void): Promise<void> => {
    folder.gate = deferred();
    const done = runner.step();
    // Lets the step reach the file system.
    for (let i = 0; i < 4; i++) await Promise.resolve();
    events();
    folder.gate.resolve();
    await done;
    check();
  };

  const mutate = (): void => {
    const n = pick(CONTENTS);
    switch (pick(12)) {
      case 0:
      case 1:
      case 2:
        folder.save(goodText(n));
        break;
      case 3:
        folder.save(`bad:${pick(9)}`);
        break;
      case 4:
        // Written in two halves: what the first half leaves is not usable.
        folder.save('half');
        pendingHalf = n;
        break;
      case 5:
        // A save that changes nothing but the time.
        folder.save(folder.text);
        break;
      case 6:
        folder.there = false;
        break;
      case 7:
        folder.there = true;
        break;
      case 8:
        folder.listFails = !folder.listFails;
        break;
      case 9:
        folder.readFails = !folder.readFails;
        break;
      case 10:
        folder.keepFails = !folder.keepFails;
        break;
      default:
        folder.writeFails = !folder.writeFails;
    }
  };
  let pendingHalf: number | null = null;
  const finishHalf = (): void => {
    if (pendingHalf === null) return;
    folder.save(goodText(pendingHalf));
    pendingHalf = null;
  };

  const command = (): void => {
    switch (pick(7)) {
      case 0: {
        const numbers = model.snapshot().versions.map((version) => version.number);
        const number = numbers[pick(numbers.length)]!;
        if (runner.show(number)) picked = number !== model.latest.number;
        break;
      }
      case 1: {
        const numbers = model.snapshot().versions.map((version) => version.number);
        const number = numbers[pick(numbers.length)]!;
        const target = model.idOf(number)!;
        const replace = pick(2) === 0;
        const writesBefore = folder.writes;
        const result = runner.useVersion(number, replace);
        const entry = { number, id: target, writesBefore, result };
        asked.push(entry);
        answers.push(
          result.then((answer) => {
            const outcome = answer as UseResult | { status: 'refused'; reason: string };
            if (outcome.status === 'done') {
              // The version is the newest and shown; the folder was written.
              expect(model.latest.id).toBe(target);
              expect(model.snapshot().shown).toBe(model.latest.number);
              expect(folder.writes).toBeGreaterThan(entry.writesBefore);
              picked = false;
            } else if (outcome.status === 'unsaved' || outcome.status === 'gone') {
              // Asked first, or the folder was saved to meanwhile, or it was paused: nothing written.
              expect(folder.writes).toBe(entry.writesBefore);
            }
            const at = asked.indexOf(entry);
            if (at >= 0) asked.splice(at, 1);
          }),
        );
        break;
      }
      case 2:
        if (!paused) {
          runner.pause();
          paused = true;
        }
        break;
      case 3:
        if (paused) {
          runner.resume();
          paused = false;
        }
        break;
      default:
    }
  };

  const advance = (): void => {
    time += pick(5) === 0 ? 3_500 : pick(900);
  };

  for (let event = 0; event < 80; event++) {
    const roll = pick(10);
    if (roll < 4) {
      await step(roll === 0 ? () => mutate() : () => {});
    } else if (roll < 6) {
      mutate();
    } else if (roll < 7) {
      finishHalf();
    } else if (roll < 9) {
      advance();
    } else {
      command();
    }
    // A step under way while a command arrives.
    if (pick(8) === 0) await step(() => command());
    check();
  }

  // The folder is left quiet: readable, with nothing going wrong, and whole or not.
  finishHalf();
  const whole = pick(2) === 0;
  if (whole) folder.save(goodText(pick(CONTENTS)));
  folder.there = true;
  folder.listFails = false;
  folder.readFails = false;
  folder.keepFails = false;
  folder.writeFails = false;
  if (paused) runner.resume();
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 200; i++) {
      time += 400 + pick(900);
      await step(() => {});
    }
  };
  // A version put back is answered along the way (a read it asks for may find the folder
  // holding something that is in no version, and the second ask is the one that replaces it).
  await settle();
  await Promise.all(answers);
  const before = model.snapshot().versions.map((version) => version.number);
  await settle();
  await Promise.all(answers);

  // After the quiet: what is shown is what the folder holds, or the folder says what is wrong.
  const usable = folder.usableId();
  if (usable !== null) {
    expect(model.latest.id).toBe(usable);
    expect(model.snapshot().problems).toEqual([]);
  } else {
    expect(model.snapshot().problems.length).toBeGreaterThan(0);
    // What cannot be used makes no version.
    expect(model.snapshot().versions.map((version) => version.number)).toEqual(before);
  }
  // Whenever the state changed at all, the page was told.
  if (model.snapshot().revision > 0) expect(announced).toBeGreaterThan(0);
  runner.stop();
}

describe('a watched folder, under any order of events', () => {
  for (let seed = 1; seed <= 150; seed++) {
    it(`keeps its rules (seed ${seed})`, async () => {
      await run(seed);
    });
  }
});
