// The follower of a look against a real studio state, whatever the order of what comes: the main
// process's states reach the page lost, repeated and late while the person edits, undoes and
// redoes and applies the folder's changes. Once things are quiet, at the step of the history the
// project is at, every clip of the link holds for each unit the version shown where the person
// changed nothing and the person's value where they did; the history keeps its steps; and what is
// not of the link is as it was.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import type { Rng } from '../../../test-support/random.ts';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { Place, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { applyFolderChanges } from '../src/layout-presets/look-steps.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StudioProject } from '../src/project/project.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { until } from '../../../test-support/timing.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LookFolder,
  comboOf,
  editClip,
  lookPort,
  ppOf,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';
import type { StyleFolderState } from '@ord/core';

const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;

function randomSpec(rng: Rng): VersionSpec {
  const places = Object.fromEntries(
    PLACES.map((place) => [
      place,
      {
        sizeDefault: pick(rng, [10, 20, 30]),
        sizeMax: pick(rng, [45, 100]),
        hasGlow: rng() < 0.7,
        box: 200,
      },
    ]),
  ) as VersionSpec['places'];
  const sizes: VersionSpec['layout']['sizes'] = {};
  for (const place of PLACES) if (rng() < 0.5) sizes[place] = pick(rng, [5, 15, 25, 35, 40]);
  const boxes: VersionSpec['layout']['boxes'] = {};
  for (const type of ['combo', 'pp'] as const) {
    if (rng() < 0.5)
      boxes[type] = {
        x: pick(rng, [10, 50, 90]),
        y: pick(rng, [100, 200]),
        width: 200,
        height: 100,
      };
  }
  return {
    places,
    layout: { accent: pick(rng, ['#111111', '#222222', '#333333']), sizes, boxes, accents: {} },
  };
}

type Unit = 'size' | 'accent' | 'box';
interface Target {
  name: string;
  place: Place;
  clip: (project: StudioProject) => {
    options: Record<string, unknown>;
    theme: { accent: string };
    transform: { rect: unknown };
  };
  id: (project: StudioProject) => string;
}
const TARGETS: Target[] = [
  { name: 'combo', place: 'styles/combo', clip: comboOf as never, id: (p) => comboOf(p).id },
  { name: 'pp', place: 'styles/pp', clip: ppOf as never, id: (p) => ppOf(p).id },
];

const given = (folder: LookFolder, place: Place, unit: Unit): unknown => {
  const { layout, places } = folder.version(folder.shown).spec;
  if (unit === 'size') return layout.sizes[place] ?? places[place].sizeDefault;
  if (unit === 'accent') return layout.accent;
  return layout.boxes[place === 'styles/combo' ? 'combo' : 'pp'] ?? null;
};

function personsValue(unit: Unit, count: number, max: number): unknown {
  if (unit === 'size') return Math.min(max, 41 + (count % 9));
  if (unit === 'accent') return `#ee00${String(10 + (count % 80))}`;
  return { x: 300 + count, y: 300, width: 200, height: 100 };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('following a look against a model', () => {
  for (const seed of Array.from({ length: 16 }, (_, index) => index + 1)) {
    it(`holds the version shown or the person’s value, whatever the order of what comes (seed ${seed})`, async () => {
      const rng = random(31_000 + seed);
      const folder = new LookFolder();
      const first = folder.save(randomSpec(rng));
      const text = folder.state;
      folder.applied = { number: 1, sha256: text.versions[0]!.layout!, layout: text.shownLayout! };
      const { port, emit } = lookPort(folder);
      const state = studioState(studioProjectIn(first));
      const links = new StyleLinks(() => 'p1', port);
      links.attach(state);
      links.sync(false);
      await until(() => links.states().length === 1, { what: 'the link known' });
      await settle();

      /** What the person set, by step of the history: the map of the step the project is at is the one in force. */
      const snaps: Map<string, unknown>[] = [new Map()];
      let at = 0;
      let count = 0;
      const late: StyleFolderState[] = [];
      const send = (): void => {
        const snapshot = folder.state;
        const fate = rng();
        if (fate < 0.15) return;
        if (fate < 0.4) late.push(snapshot);
        else emit(snapshot);
        if (fate > 0.85) emit(snapshot);
      };
      /** Everything that was held back arrives, and the folder says its state again: quiet. */
      const quiet = async (): Promise<void> => {
        for (const held of late.splice(0)) emit(held);
        emit(folder.state);
        await settle();
        emit(folder.state);
        await settle();
        const shown = folder.shown;
        await until(
          () => comboOf(state.committed).styleId === folder.draft('styles/combo', shown),
          { what: 'the version shown drawn' },
        );
        await settle();
      };
      const check = (where: string): void => {
        const persons = snaps[at]!;
        const project = state.committed;
        for (const target of TARGETS) {
          const clip = target.clip(project);
          const spec = folder.version(folder.shown).spec.places[target.place];
          for (const unit of ['size', 'accent', 'box'] as const) {
            const key = `${target.name}:${unit}`;
            const read =
              unit === 'size'
                ? clip.options.size
                : unit === 'accent'
                  ? clip.theme.accent
                  : clip.transform.rect;
            let wanted = persons.has(key) ? persons.get(key) : given(folder, target.place, unit);
            if (unit === 'size' && persons.has(key) && (wanted as number) > spec.sizeMax)
              wanted = spec.sizeDefault;
            expect(read, `${where}: ${target.name} ${unit}`).toEqual(wanted);
          }
        }
      };
      /** The person sets one unit of one clip, as a step of the history. */
      const person = (): void => {
        const target = pick(rng, TARGETS);
        const unit = pick(rng, ['size', 'accent', 'box'] as const);
        count++;
        const max = folder.version(folder.shown).spec.places[target.place].sizeMax;
        const value = personsValue(unit, count, max);
        editClip(state, target.id(state.committed), (clip) =>
          unit === 'size'
            ? { ...clip, options: { ...clip.options, size: value as number } }
            : unit === 'accent'
              ? { ...clip, theme: { ...clip.theme, accent: value as string } }
              : { ...clip, transform: { ...clip.transform, rect: value as never } },
        );
        const next = new Map(snaps[at]!);
        next.set(`${target.name}:${unit}`, value);
        snaps.length = at + 1;
        snaps.push(next);
        at++;
      };
      const history = () => [state.undoLabel, state.redoLabel, state.undoStep];

      const log: string[] = [];
      for (let step = 0; step < 40; step++) {
        const roll = rng();
        if (roll < 0.25) {
          folder.save(randomSpec(rng));
          send();
          log.push('save');
        } else if (roll < 0.4) {
          folder.show(pick(rng, folder.versions).n);
          send();
          log.push('show');
        } else if (roll < 0.7) {
          await quiet();
          person();
          log.push('person');
        } else if (roll < 0.8) {
          await quiet();
          if (state.undo() !== null) at--;
          log.push('undo');
        } else if (roll < 0.88) {
          await quiet();
          if (state.redo() !== null) at++;
          log.push('redo');
        } else if (roll < 0.94) {
          await quiet();
          const was = history();
          const refused = applyFolderChanges(links, state, links.states()[0]!);
          expect(refused).toBeNull();
          if (history()[2] !== was[2]) {
            snaps.length = at + 1;
            snaps.push(new Map());
            at++;
          }
          log.push('apply');
        } else if (roll < 0.98 && folder.versions.length > 1) {
          // Look at an old version, change a value there, and come back.
          await quiet();
          const home = folder.shown;
          const old = pick(
            rng,
            folder.versions.filter((version) => version.n !== home),
          ).n;
          folder.show(old);
          await quiet();
          person();
          folder.show(home);
          await quiet();
          check(`seed ${seed} trip to ${old} and back to ${home}`);
          log.push(`trip ${old}`);
        } else {
          log.push('wait');
        }
        if (step % 6 === 5) {
          await quiet();
          check(`seed ${seed} after ${log.join(', ')}`);
        }
      }
      await quiet();
      check(`seed ${seed} at the end after ${log.join(', ')}`);
      // The version shown is in every step of the history: undoing all the way draws it too.
      const labels = [];
      while (state.undo() !== null) labels.push(state.undoLabel);
      expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', folder.shown));
      links.dispose();
    });
  }
});
