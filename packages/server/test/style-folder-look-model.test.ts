/**
 * The model test of a watched look: the real state machine and runner against a made-up folder of
 * a look (a `layout.json` and a style in each of the places it names) and a clock the test turns.
 * Every seed is one long run of events in a random order: a `layout.json` that is good, broken or
 * written in two halves; a style of one place that is good or broken; a place added and taken
 * away; a save that changes nothing but a time; the folder going away; a version shown, put
 * back, applied, or made by saving only `layout.json`, while a step is under way. The rules of
 * `link-state.ts` that hold for a look are checked after every event, and once more after the
 * folder was left quiet:
 *
 * - a version exists only when everything in the folder could be used at once: the folder never
 *   gives a version for a good `layout.json` beside a broken style, or the other way round;
 * - a version holds the draft of each place and the text of its `layout.json`, as they were on
 *   the disk together; a place whose content did not change has the same draft in every version;
 * - what the page applied last stays what it was said to be (its text is kept when the version is
 *   not listed any more), and nothing but saying so changes it.
 */
import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { LinkModel, MAX_VERSIONS } from '../src/style-folders/link-state.ts';
import type {
  KeepResult,
  Listing,
  ReadOutcome,
  VersionContent,
} from '../src/style-folders/link-state.ts';
import { LinkRunner } from '../src/style-folders/link-watch.ts';
import type {
  FolderRead,
  LinkEnvironment,
  UseResult,
  WriteResult,
} from '../src/style-folders/link-watch.ts';

/** The places a look has a folder for (a few of them is enough). */
const PLACES = ['styles/combo', 'styles/pp', 'cards/results', 'thumbnail'] as const;
/** How many different contents a place or a `layout.json` can hold: few, so that the folder often goes back to one. */
const CONTENTS = 4;

/** What a place holds: a usable style (`good:<n>`) or not. */
type Place = string;

/** The draft id of the style `n` of `place`: a function of what it holds, as the real id is. */
const draftOf = (place: string, n: number): string =>
  `draft-${place.length.toString(16).padStart(4, '0')}${n.toString(16).padStart(12, '0')}:${place.replace('/', '.')}`;
/** The text of a good `layout.json` that names `named` and is the `n`-th. */
const layoutText = (n: number, named: readonly string[]): string =>
  `layout:${n.toString().padStart(2, '0')}:${[...named].sort().join(',')}`;
const LAYOUT = /^layout:(\d+):(.*)$/;
const hashOf = (text: string): string => `sha:${text}`;

interface Disk {
  layout: string | null;
  places: Map<string, Place>;
}

/** The usable version a disk holds: the draft of each place and the layout, or null when anything is wrong. */
function usable(disk: Disk): { id: string; content: VersionContent } | null {
  const layout = disk.layout === null ? null : LAYOUT.exec(disk.layout);
  if (layout === null) return null;
  const named = layout[2] === '' ? [] : layout[2]!.split(',');
  // Every place the layout names is there and good; every place there is named.
  if (named.length !== disk.places.size) return null;
  const styles: Record<string, string> = {};
  for (const place of named) {
    const content = disk.places.get(place);
    const match = content === undefined ? null : /^good:(\d+)$/.exec(content);
    if (match === null) return null;
    styles[place] = draftOf(place, Number(match[1]));
  }
  const text = disk.layout!;
  return {
    id: `look:${JSON.stringify(styles)}:${text}`,
    content: { styles, layout: { sha256: hashOf(text), text } },
  };
}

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

/** A made-up look folder, and what the real one does to the machine. */
class FakeLook implements LinkEnvironment<{ id: string }, string> {
  disk: Disk = {
    layout: layoutText(0, ['styles/combo']),
    places: new Map([['styles/combo', 'good:0']]),
  };
  there = true;
  /** When each file was last written, as the disk keeps it (by name). */
  written = new Map<string, number>();
  grain: number;
  listFails = false;
  readFails = false;
  keepFails = false;
  writeFails = false;
  gate: Deferred = deferred();
  /** Every usable version the disk ever held, by id. */
  everUsable = new Map<string, VersionContent>();
  /** The drafts kept, by id. */
  kept = new Set<string>();
  writes = 0;
  retained: readonly string[] = [];
  /** The versions made to be saved over `layout.json`: their id, and the layout they hold. */
  savable = new Map<string, string>();
  now: () => number;

  constructor(grain: number, now: () => number) {
    this.grain = grain;
    this.now = now;
    this.#note();
    this.retained = [...this.everUsable.keys()];
  }

  /** What each draft was made from: the content of its place. */
  contents = new Map<string, string>();

  /** Says that the disk's content is a usable version, when it is. */
  #note(): void {
    const found = usable(this.disk);
    if (found === null) return;
    this.everUsable.set(found.id, found.content);
    for (const [place, draft] of Object.entries(found.content.styles)) {
      this.contents.set(draft, this.disk.places.get(place)!);
    }
  }

  stamp(name: string): void {
    this.written.set(name, Math.floor(this.now() / this.grain) * this.grain);
  }

  saveLayout(text: string | null): void {
    this.disk.layout = text;
    this.stamp('layout.json');
    this.#note();
  }

  savePlace(place: string, content: Place | null): void {
    if (content === null) this.disk.places.delete(place);
    else this.disk.places.set(place, content);
    this.stamp(place);
    this.#note();
  }

  /** What listing the folder shows: each file's name, size and time. */
  print(): string {
    const files = [
      `layout.json:${this.disk.layout?.length ?? '-'}@${this.written.get('layout.json') ?? 0}`,
      ...[...this.disk.places]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([place, content]) => `${place}:${content.length}@${this.written.get(place) ?? 0}`),
    ];
    return files.join('|');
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
    const found = usable(this.disk);
    const there = this.there;
    const fails = this.readFails;
    await this.gate.promise;
    if (!there || fails) {
      return {
        outcome: { kind: 'unreadable', message: 'The folder could not be read.' },
        payload: null,
      };
    }
    if (found === null) {
      return {
        outcome: { kind: 'problems', lines: ['layout.json: something is wrong'], omitted: 0 },
        payload: null,
      };
    }
    return {
      outcome: {
        kind: 'good',
        id: found.id,
        type: null,
        styles: found.content.styles,
        layout: found.content.layout!,
      },
      payload: { id: found.id },
    };
  }

  async keep(payload: { id: string }): Promise<KeepResult> {
    const fails = this.keepFails;
    await this.gate.promise;
    if (fails)
      return { ok: false, message: 'The drive ran out of space; the version was not kept.' };
    this.kept.add(payload.id);
    return { ok: true };
  }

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
    if (proof !== this.print()) return { ok: false, reason: 'changed' };
    this.writes += 1;
    if (this.writeFails) {
      return { ok: false, reason: 'failed', message: 'layout.json: could not be written' };
    }
    const only = this.savable.get(id);
    if (only !== undefined) {
      // Only `layout.json` is written; nothing else is touched.
      this.saveLayout(only);
      return { ok: true };
    }
    const version = this.everUsable.get(id)!;
    this.disk.places = new Map(
      Object.entries(version.styles).map(([place, draft]) => [place, this.contents.get(draft)!]),
    );
    for (const place of Object.keys(version.styles)) this.stamp(place);
    this.saveLayout(version.layout!.text);
    return { ok: true };
  }

  retain(ids: readonly string[]): void {
    this.retained = ids;
  }
}

async function run(seed: number): Promise<void> {
  const rng = random(seed);
  const pick = (count: number): number => Math.floor(rng() * count);
  let time = 1_000;
  const now = (): number => time;
  const folder = new FakeLook(pick(2) === 0 ? 1 : 2000, now);
  const first = usable(folder.disk)!;
  const model = new LinkModel(null, first.id, first.content);
  let announced = 0;
  const runner = new LinkRunner(model, folder, now, () => {
    announced += 1;
  });
  let picked = false;
  let paused = false;
  let previous = JSON.stringify({ ...model.snapshot(), revision: 0 });
  let previousRevision = model.snapshot().revision;
  let previousLatest = model.latest.number;
  /** What the page said it applied last: the number, and the text of that version's layout. */
  let appliedText: string | null = null;
  const answers: Promise<void>[] = [];

  const check = (): void => {
    const snapshot = model.snapshot();
    expect(snapshot.kind).toBe('look');
    expect(snapshot.type).toBeNull();
    const numbers = snapshot.versions.map((version) => version.number);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.length).toBeLessThanOrEqual(MAX_VERSIONS);
    for (let i = 1; i < numbers.length; i++) expect(numbers[i]).toBeGreaterThan(numbers[i - 1]!);
    const ids = model.versionIds();
    for (let i = 1; i < ids.length; i++) expect(ids[i]).not.toBe(ids[i - 1]);
    for (const [index, version] of snapshot.versions.entries()) {
      // A version is one the folder (or a save of `layout.json`) made whole: its places and layout were on the disk together.
      const known = folder.everUsable.get(ids[index]!);
      expect(known, 'a version the folder never held').toBeDefined();
      expect(version.styles).toEqual(known!.styles);
      expect(version.layout).toBe(known!.layout!.sha256);
      for (const [place, draft] of Object.entries(version.styles)) {
        expect(snapshot.families[place] ?? []).toContain(draft);
      }
    }
    for (const family of Object.values(snapshot.families)) {
      expect(new Set(family).size).toBe(family.length);
    }
    expect(numbers).toContain(snapshot.shown);
    // The text of the layout of the shown version is what is told.
    const shownVersion = model.shownContent;
    expect(snapshot.shownLayout).toBe(shownVersion.layout!.text);
    if (model.latest.number !== previousLatest) picked = false;
    previousLatest = model.latest.number;
    if (!picked) expect(snapshot.shown).toBe(model.latest.number);
    // What was applied is what it was said to be, and it holds the text whether or not the version is listed.
    if (appliedText === null) expect(snapshot.applied).toBeNull();
    else expect(snapshot.applied?.layout).toBe(appliedText);
    // The page is told of every change, and only of changes.
    const told = JSON.stringify({ ...snapshot, revision: 0 });
    if (told === previous) expect(snapshot.revision).toBe(previousRevision);
    else expect(snapshot.revision).toBeGreaterThan(previousRevision);
    previous = told;
    previousRevision = snapshot.revision;
    expect([...folder.retained].sort()).toEqual(model.versionIds().sort());
  };

  const step = async (events: () => void): Promise<void> => {
    folder.gate = deferred();
    const done = runner.step();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    events();
    folder.gate.resolve();
    await done;
    check();
  };

  const n = (): number => pick(CONTENTS);
  const names = (): string[] => [...folder.disk.places.keys()];
  let half: { layout: string } | null = null;

  const mutate = (): void => {
    switch (pick(16)) {
      case 0:
      case 1:
        // A good layout that names the places the folder has now.
        folder.saveLayout(layoutText(n(), names()));
        break;
      case 2:
        // A good style in a place (a new place when it was not there).
        folder.savePlace(PLACES[pick(PLACES.length)]!, `good:${n()}`);
        break;
      case 3:
        folder.savePlace(PLACES[pick(PLACES.length)]!, `bad:${pick(9)}`);
        break;
      case 4:
        folder.saveLayout(`bad:${pick(9)}`);
        break;
      case 5: {
        // A layout written in two halves: what the first half leaves is not usable.
        const wanted = layoutText(n(), names());
        folder.saveLayout(wanted.slice(0, 8));
        half = { layout: wanted };
        break;
      }
      case 6: {
        // Takes a place away, and says so in the layout (one pass); the layout and the place are two saves.
        const place = names()[pick(Math.max(1, names().length))];
        if (place !== undefined && names().length > 1) {
          folder.savePlace(place, null);
          folder.saveLayout(layoutText(n(), names()));
        }
        break;
      }
      case 7: {
        // Adds a place, and says so in the layout.
        const place = PLACES[pick(PLACES.length)]!;
        folder.savePlace(place, `good:${n()}`);
        folder.saveLayout(layoutText(n(), names()));
        break;
      }
      case 8:
        // A save that changes nothing but the time.
        folder.saveLayout(folder.disk.layout);
        break;
      case 9:
        folder.there = !folder.there;
        break;
      case 10:
        folder.listFails = !folder.listFails;
        break;
      case 11:
        folder.readFails = !folder.readFails;
        break;
      case 12:
        folder.keepFails = !folder.keepFails;
        break;
      case 13:
        folder.writeFails = !folder.writeFails;
        break;
      default: {
        // Only the content of one place changes; the layout stays.
        const place = names()[pick(Math.max(1, names().length))];
        if (place !== undefined) folder.savePlace(place, `good:${n()}`);
      }
    }
  };
  const finishHalf = (): void => {
    if (half === null) return;
    folder.saveLayout(half.layout);
    half = null;
  };

  const command = (): void => {
    const numbers = (): number[] => model.snapshot().versions.map((version) => version.number);
    switch (pick(8)) {
      case 0: {
        const list = numbers();
        const number = list[pick(list.length)]!;
        if (runner.show(number)) picked = number !== model.latest.number;
        break;
      }
      case 1: {
        const list = numbers();
        const number = list[pick(list.length)]!;
        const target = model.idOf(number)!;
        const writesBefore = folder.writes;
        const result = runner.useVersion(number, pick(2) === 0);
        answers.push(
          result.then((answer) => {
            const outcome = answer as UseResult | { status: 'refused'; reason: string };
            if (outcome.status === 'done') {
              expect(model.latest.id).toBe(target);
              expect(folder.writes).toBeGreaterThan(writesBefore);
              picked = false;
            } else if (outcome.status === 'unsaved' || outcome.status === 'gone') {
              expect(folder.writes).toBe(writesBefore);
            }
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
      case 4: {
        // The page says it applied a version.
        const list = numbers();
        const number = list[pick(list.length)]!;
        const text = model.snapshot().versions.find((version) => version.number === number)!;
        const applied = runner.markApplied(number, []);
        expect(applied?.sha256).toBe(text.layout);
        appliedText = applied!.layout;
        break;
      }
      case 5: {
        // The studio's changes are saved into `layout.json` only: a version that has the newest version's places.
        const content = model.latestContent;
        const text = layoutText(n(), Object.keys(content.styles));
        const id = `look:${JSON.stringify(content.styles)}:${text}`;
        folder.savable.set(id, text);
        const next: VersionContent = {
          styles: content.styles,
          layout: { sha256: hashOf(text), text },
        };
        folder.everUsable.set(id, next);
        const writesBefore = folder.writes;
        answers.push(
          runner.saveVersion(id, next, pick(2) === 0).then((answer) => {
            const outcome = answer as UseResult | { status: 'refused'; reason: string };
            if (outcome.status === 'unsaved' || outcome.status === 'gone') {
              expect(folder.writes).toBe(writesBefore);
            }
          }),
        );
        break;
      }
      default:
    }
  };

  const advance = (): void => {
    time += pick(5) === 0 ? 3_500 : pick(900);
  };

  for (let event = 0; event < 90; event++) {
    const roll = pick(10);
    if (roll < 4) await step(roll === 0 ? () => mutate() : () => {});
    else if (roll < 6) mutate();
    else if (roll < 7) finishHalf();
    else if (roll < 9) advance();
    else command();
    if (pick(8) === 0) await step(() => command());
    check();
  }

  // The folder is left quiet: readable, with nothing going wrong, and whole or not.
  finishHalf();
  if (pick(2) === 0) {
    folder.saveLayout(layoutText(n(), names()));
  }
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
  await settle();
  await Promise.all(answers);
  const before = model.snapshot().versions.map((version) => version.number);
  await settle();
  await Promise.all(answers);

  // After the quiet: what the newest version holds is what the folder holds, or the folder says what is wrong.
  const found = usable(folder.disk);
  if (found !== null) {
    expect(model.latest.id).toBe(found.id);
    expect(model.snapshot().problems).toEqual([]);
  } else {
    expect(model.snapshot().problems.length).toBeGreaterThan(0);
    expect(model.snapshot().versions.map((version) => version.number)).toEqual(before);
  }
  if (model.snapshot().revision > 0) expect(announced).toBeGreaterThan(0);
  runner.stop();
}

describe('a watched look, under any order of events', () => {
  for (let seed = 1; seed <= 150; seed++) {
    it(`keeps its rules (seed ${seed})`, async () => {
      await run(seed);
    });
  }
});
