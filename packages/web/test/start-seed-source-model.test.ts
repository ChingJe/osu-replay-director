/**
 * Seeded random interleavings of the reads of the layout preset chosen for new projects
 * (`StartSeedSource`): the list of layout presets changes, the start look is asked for, the
 * project's start takes the read, and reads settle in any order with a layout preset, nothing, or
 * an error. After every step the source is checked against a model: which reads it has made (one
 * for a list, again after one failed), what it gives (what the read to settle that was made last
 * said, else the list's entry), and whom it told (only when what it gives changed by a read).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayoutPreset, StoredLayoutPreset } from '@ord/core';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { random } from '../../../test-support/random.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { StartSeedSource } from '../src/layout-presets/start-seed-source.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';

const SEEDS = 300;
const STEPS = 80;
const ID = '1';

/** A layout preset of the library whose name says which one it is. */
function stored(name: string): StoredLayoutPreset {
  return {
    id: ID,
    modifiedAt: 0,
    layoutPreset: newLayoutPreset(name, { tracks: DEFAULT_PRESET_TRACKS }, '1.0.0', null),
  };
}

interface Read {
  /** The order the source made it in. */
  order: number;
  resolve(layoutPreset: LayoutPreset | null): void;
  reject(error: unknown): void;
  settled: boolean;
  /** Whether it ended with an error: the source makes the next ask a new read. */
  failed: boolean;
}

/** What the source gives of the chosen layout preset: its name, null when it has none. */
type Given = string | null;

/** The source's own view of what it gives (not an ask: it makes no read). */
interface Peek {
  presetsOf(id: string): readonly StoredLayoutPreset[] | null;
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 6; tick++) await Promise.resolve();
}

async function run(seed: number) {
  const next = random(seed);
  const reads: Read[] = [];
  let version = 0;
  const library = { loaded: true, layoutPresets: [stored(`listed ${version}`)] };
  const source = new StartSeedSource(
    library,
    () => DEFAULT_PREFS,
    () =>
      new Promise<LayoutPreset | null>((resolve, reject) => {
        reads.push({ order: reads.length, resolve, reject, settled: false, failed: false });
      }),
  );
  const told = vi.fn();
  source.subscribe(told);

  // The model.
  /** The read the source is to hand out for the list as it is now, if it has one. */
  let current: { read: Read; version: number } | null = null;
  let madeReads = 0;
  /** What the newest read that settled said: its name, or null for a layout preset not there. */
  let newest: { order: number; name: Given } | null = null;
  const given = (): Given => (newest === null ? `listed ${version}` : newest.name);
  let expectedTold = 0;
  let changesByRead = 0;

  /** What asking for the start look or the project's start does to the reads. */
  const ask = (viaStart: boolean): void => {
    if (viaStart) void source.read(ID).catch(() => null);
    else source.look();
    // A failed read is made again by the start, not by an ask for the start look.
    if (current === null || current.version !== version || (viaStart && current.read.failed)) {
      madeReads += 1;
      current = { read: reads[reads.length - 1]!, version };
    }
  };

  for (let step = 0; step < STEPS; step++) {
    const pick = next();
    if (pick < 0.2) {
      version += 1;
      library.layoutPresets = [stored(`listed ${version}`)];
    } else if (pick < 0.5) {
      ask(next() < 0.3);
    } else {
      const open = reads.filter((read) => !read.settled);
      if (open.length > 0) {
        const read = open[Math.floor(next() * open.length)]!;
        const how = next();
        const before = given();
        read.settled = true;
        let name: Given;
        if (how < 0.35) {
          name = `read ${read.order}`;
          read.resolve(stored(name).layoutPreset);
        } else if (how < 0.55) {
          // What the list says now, again.
          name = `listed ${version}`;
          read.resolve(structuredClone(library.layoutPresets[0]!.layoutPreset));
        } else if (how < 0.75) {
          name = null;
          read.resolve(null);
        } else {
          name = null;
          read.failed = true;
          read.reject(new Error('cannot be read'));
        }
        if (newest === null || newest.order < read.order) {
          newest = { order: read.order, name };
          if (before !== given()) {
            expectedTold += 1;
            changesByRead += 1;
          }
        }
      }
    }
    await flush();
    const label = `seed ${seed} step ${step}`;
    expect(reads.length, `${label}: the reads made`).toBe(madeReads);
    const now = (source as unknown as Peek).presetsOf(ID);
    const seen = now?.find((preset) => preset.id === ID)?.layoutPreset.manifest.name ?? null;
    expect(seen, `${label}: what is given`).toBe(given());
    expect(told, `${label}: how often it told`).toHaveBeenCalledTimes(expectedTold);
  }
  return { reads: reads.length, changesByRead };
}

describe('the reads of the layout preset chosen for new projects, in random order', () => {
  beforeEach(() => {
    rememberLayoutPreset({ id: `layoutPreset:${ID}`, name: 'chosen' });
  });
  afterEach(() => {
    forgetLayoutPreset();
  });

  it('make a read for each list and again after a failure at the start, and give the newest that settled', async () => {
    const total = { reads: 0, changesByRead: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const ran = await run(seed);
      total.reads += ran.reads;
      total.changesByRead += ran.changesByRead;
    }
    // The sequences reach the cases the rules are about: several reads, and reads that changed
    // what is given.
    expect(total.reads).toBeGreaterThan(SEEDS * 3);
    expect(total.changesByRead).toBeGreaterThan(SEEDS);
  });
});
