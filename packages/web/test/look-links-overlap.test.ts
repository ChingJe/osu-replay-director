// Telling the main process what was applied while an earlier call is still on its way: calls of
// one link cannot overtake each other, and what a merge is made against while an answer is pending
// is what the page itself told last.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { IpcCallError } from '../src/ipc.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LOOK_LINK,
  LookFolder,
  comboOf,
  lookPort,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';

const SPEC: VersionSpec = {
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: {}, accents: {} },
};
const withSize = (size: number): VersionSpec => {
  const copy = structuredClone(SPEC);
  copy.layout.sizes = { 'styles/combo': size };
  return copy;
};

/** The calls of `applied` the main process was sent, each held until the test answers it. */
interface Call {
  number: number;
  given: string[];
  /** Answers like the main process: keeps the version, answers the state. */
  succeed(): void;
  fail(error?: Error): void;
}

/**
 * A folder of three versions with version `shown` shown and applied, a project drawn in it, and
 * a follower whose `applied` calls the test answers.
 */
async function open(shown = 3) {
  const folder = new LookFolder();
  for (const size of [10, 20, 30]) folder.save(withSize(size));
  folder.show(shown);
  folder.applied = folder.appliedAs(shown);
  const link = lookPort(folder);
  const calls: Call[] = [];
  link.port.applied = (_link, number, given) =>
    new Promise((resolve, reject) => {
      calls.push({
        number,
        given,
        succeed: () => {
          folder.applied = folder.appliedAs(number, given);
          folder.revision++;
          resolve(folder.state);
        },
        fail: (error = new Error('not told')) => reject(error),
      });
    });
  const state = studioState(studioProjectIn(folder.version(shown)));
  const links = new StyleLinks(() => 'p1', link.port);
  links.attach(state);
  links.sync(false);
  await until(() => links.states().length === 1, { what: 'the link known' });
  await settle();
  expect(calls).toEqual([]);
  /** The state comes again, as the main process sends it every few seconds. */
  const again = async (): Promise<void> => {
    folder.revision++;
    link.emit(folder.state);
    await settle();
  };
  return { folder, link, calls, state, links, again };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('calls that tell what was applied', () => {
  const outcomes = ['succeeds', 'fails'] as const;
  for (const older of outcomes) {
    for (const newer of outcomes) {
      for (const first of ['older', 'newer'] as const) {
        it(`never send the older version again: the older ${older}, the newer ${newer}, the ${first} answers first`, async () => {
          const { calls, links, again } = await open();
          const one = links.markApplied(LOOK_LINK, 2, []);
          const two = links.markApplied(LOOK_LINK, 3, []);
          expect(calls.map((call) => call.number)).toEqual([2, 3]);
          const answer = (call: Call, outcome: (typeof outcomes)[number]): void =>
            outcome === 'succeeds' ? call.succeed() : call.fail();
          if (first === 'older') {
            answer(calls[0]!, older);
            await one;
            answer(calls[1]!, newer);
            await two;
          } else {
            answer(calls[1]!, newer);
            await two;
            answer(calls[0]!, older);
            await one;
          }
          await again();
          await again();
          const sent = calls.slice(2);
          // Version 3 is the one in the project: told again when it could not be, never version 2.
          expect(sent.every((call) => call.number === 3)).toBe(true);
          if (newer === 'fails') expect(sent.length).toBeGreaterThan(0);
          links.dispose();
        });
      }
    }
  }

  it('are not sent again for a version the main process says is not listed', async () => {
    const { calls, links, again } = await open();
    const told = links.markApplied(LOOK_LINK, 2, []);
    calls[0]!.fail(new IpcCallError('BAD_REQUEST', 'That version is not listed.'));
    await told;
    await again();
    await again();
    expect(calls).toHaveLength(1);
    links.dispose();
  });

  it('are sent once more, and not after it is refused, for a version that left the list of the link', async () => {
    const { folder, link, calls, links, again } = await open();
    const told = links.markApplied(LOOK_LINK, 2, []);
    calls[0]!.fail();
    await told;
    // The folder shows only versions 1 and 3 now (2 left the list of twenty).
    const listed = folder.state;
    link.emit({
      ...listed,
      revision: listed.revision + 1,
      versions: listed.versions.filter((version) => version.number !== 2),
    });
    await settle();
    expect(calls).toHaveLength(2);
    calls[1]!.fail(new IpcCallError('BAD_REQUEST', 'That version is not listed.'));
    await settle();
    await again();
    expect(calls).toHaveLength(2);
    links.dispose();
  });
});

describe('a merge while the answer of the main process is pending', () => {
  it('is made against the version the page told last, not the one the main process still holds', async () => {
    const { folder, link, calls, state, links } = await open(1);
    // Version 2 is shown and merged; the main process is told, and has not answered yet.
    folder.show(2);
    link.emit(folder.state);
    await until(() => comboOf(state.committed).options.size === 20, { what: 'version 2 merged' });
    await settle();
    expect(calls.map((call) => call.number)).toEqual([2]);
    // Version 3 comes before the answer: the main process still names version 1 as applied.
    folder.show(3);
    link.emit(folder.state);
    await until(() => comboOf(state.committed).options.size === 30, { what: 'version 3 merged' });
    await settle();
    // The size version 2 gave is not taken for the person's: it follows the new version.
    expect(links.modified(LOOK_LINK).items).toEqual([]);
    links.dispose();
  });
});
