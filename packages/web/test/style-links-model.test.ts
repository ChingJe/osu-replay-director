/**
 * The follower of the style folders against a real studio state: the main process's states reach
 * the page lost, repeated, late and out of order, while the person edits (options, styles, drags,
 * undo, redo) and a layout preset puts an old version back. Whatever the order, once things are
 * quiet:
 * - every clip, new-card look and thumbnail of every project the state holds (the current one,
 *   those an undo or redo brings back, the one a drag shows) that is drawn in a version of a link
 *   is drawn in the version the link shows;
 * - what is not drawn in a link's styles is as the person left it;
 * - an option the person changed keeps its value (where the version accepts it), one they left
 *   alone has the default of the version shown;
 * - the history keeps its steps and labels: a change of version is not a step.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { isKeptKey, keptKeyOf } from '../../core/src/styles/kept-options.ts';
import { until } from '../../../test-support/timing.ts';
import { validateStylePack } from '@ord/core';
import { acceptsValue } from '../../core/src/styles/option-schema.ts';
import type { InstalledStylePack, OptionSpec, StyleFolderState } from '@ord/core';
import { elementClipsOf, styledClipsOf, onePlay } from '@ord/core/edit';
import { StudioState } from '../src/project/studio-state.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StyleLinksPort } from '../src/project/style-links.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { SKIN_LOOK, STYLE_CONTEXT, FACTS, newTimeline, withElement } from './project-fixtures.ts';
import { builtinSceneLooks } from '@ord/core';
import { settle } from './style-folder-fixtures.ts';

type Rng = () => number;
const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;

/** What a version of the folder declares: its options and the size of its box. */
interface VersionSpec {
  sizeDefault: number;
  sizeMax: number;
  glow: { default: boolean } | null;
  box: number;
}

const LINKS = ['a', 'b'] as const;
type Link = (typeof LINKS)[number];

/** The 64 hex digits of the pack of version `n` of `link` (the content hash, here made up). */
const shaOf = (link: Link, n: number): string =>
  `${link === 'a' ? 'a' : 'b'}${String(n).padStart(63, '0')}`;
const idOf = (link: Link, n: number): string =>
  `draft-${link === 'a' ? 'a' : 'b'}${String(n).padStart(15, '0')}:combo.${link}`;

function packOf(link: Link, n: number, spec: VersionSpec): InstalledStylePack {
  const params: Record<string, unknown>[] = [
    {
      key: 'size',
      kind: 'number',
      label: 'Size',
      default: spec.sizeDefault,
      min: 0,
      max: spec.sizeMax,
      step: 1,
    },
  ];
  if (spec.glow !== null) {
    params.push({ key: 'glow', kind: 'boolean', label: 'Glow', default: spec.glow.default });
  }
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id: idOf(link, n),
      type: 'combo',
      name: `Combo ${link}`,
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box: { width: spec.box, height: 100, resize: 'scale' },
      place: { x: 24, y: 960 },
      params,
      root: [{ type: 'rect', id: 'fill', width: spec.box, height: 100, fill: '#ffffff' }],
    },
    ['style.json'],
  );
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  return { sha256: shaOf(link, n), manifest: checked.pack.manifest, needs: checked.pack.needs };
}

/** The main process's side of one folder: its versions, what it shows, the revision of its state. */
class Folder {
  readonly specs = new Map<number, VersionSpec>();
  readonly packs = new Map<string, InstalledStylePack>();
  versions: number[] = [];
  shown = 0;
  revision = 0;
  last = 0;

  readonly link: Link;

  constructor(link: Link) {
    this.link = link;
  }

  /** Makes a new version from `spec` and shows it. */
  save(spec: VersionSpec): void {
    this.last++;
    this.specs.set(this.last, spec);
    this.packs.set(idOf(this.link, this.last), packOf(this.link, this.last, spec));
    this.versions = [...this.versions, this.last].slice(-20);
    this.shown = this.last;
    this.revision++;
  }

  show(number: number): void {
    this.shown = number;
    this.revision++;
  }

  get state(): StyleFolderState {
    return {
      link: `${this.link}`.repeat(32),
      name: `my-${this.link}`,
      kind: 'style',
      type: 'combo',
      revision: this.revision,
      versions: this.versions.map((number) => ({
        number,
        styles: { '': idOf(this.link, number) },
      })),
      shown: this.shown,
      families: { '': [...this.specs.keys()].map((number) => idOf(this.link, number)) },
      problems: [],
      omitted: 0,
      shownLayout: null,
      applied: null,
    };
  }

  get shownId(): string {
    return idOf(this.link, this.shown);
  }
}

function randomSpec(rng: Rng): VersionSpec {
  return {
    sizeDefault: pick(rng, [10, 20, 30]),
    // Always at least 44, so that the values the tests set (41 to 44) are accepted by every version.
    sizeMax: pick(rng, [45, 100]),
    // Its default never changes: a value the person set is then never the same as the default.
    glow: rng() < 0.6 ? { default: false } : null,
    box: pick(rng, [200, 300]),
  };
}

/** The port the follower talks to: the folders, and a channel that loses, repeats and reorders. */
function makePort(folders: Record<Link, Folder>) {
  let listener: ((state: StyleFolderState) => void) | null = null;
  const port: StyleLinksPort = {
    follow: async () => LINKS.map((link) => folders[link].state),
    drafts: async (except) =>
      LINKS.flatMap((link) => [...folders[link].packs.values()]).filter(
        (pack) => !except.includes(pack.manifest.id),
      ),
    show: async (link, number) => {
      const folder = folders[link.startsWith('a') ? 'a' : 'b'];
      folder.show(number);
      return folder.state;
    },
    useVersion: async () => ({ status: 'unsaved' }),
    stop: async () => {},
    onChanged: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
  };
  return { port, emit: (state: StyleFolderState) => listener?.(state) };
}

/** A project of three combo clips (two for the folders, one drawn in a built-in style) and a thumbnail. */
function project(): { project: StudioProject; clips: string[] } {
  let timeline = newTimeline();
  const clips: string[] = [];
  for (const at of [0, 1000, 2000]) {
    const made = withElement(timeline, 'combo', null, at);
    timeline = made.timeline;
    clips.push(made.id);
  }
  return {
    clips,
    project: {
      scenes: builtinSceneLooks(),
      timeline,
      inOut: { in: null, out: null },
      loudness: null,
      ...SKIN_LOOK,
      layoutPresetId: null,
      thumbnail: {
        styleId: 'builtin:thumbnail.arc',
        options: {},
      } as StudioProject['thumbnail'],
      media: [],
      youtube: {} as StudioProject['youtube'],
    },
  };
}

const optionsOf = (styleId: string): readonly OptionSpec[] =>
  currentStyles().get(styleId)?.options ?? [];

const USER_NUMBERS = [41, 42, 43, 44];

/** Whether `value` is one the person set in these tests (the defaults are 10, 20, 30 and false). */
const isMine = (value: unknown): boolean =>
  value === true || USER_NUMBERS.includes(value as number);

describe('following style folders', () => {
  beforeEach(() => setInstalledPacks([]));

  for (const seed of Array.from({ length: 24 }, (_, index) => index + 1)) {
    it(`keeps the project in the versions the folders show, whatever the order of what comes (seed ${seed})`, async () => {
      const rng = random(seed);
      const folders = { a: new Folder('a'), b: new Folder('b') };
      for (const link of LINKS) folders[link].save(randomSpec(rng));
      const { port, emit } = makePort(folders);
      const made = project();
      const state = new StudioState(made.project, () => ({
        ...STYLE_CONTEXT,
        styles: currentStyles(),
        facts: onePlay(FACTS),
        frameMs: 1000 / 60,
        mediaLengths: new Map(),
        resolvedRects: new Map(),
      }));
      const links = new StyleLinks(() => 'project-1', port);
      links.attach(state);
      links.sync(false);
      await until(() => links.states().length === 2, { what: 'the links known' });
      const [first, second, plain] = made.clips as [string, string, string];
      /** States held back, to arrive after newer ones. */
      const late: StyleFolderState[] = [];
      const send = (folder: Folder): void => {
        const snapshot = folder.state;
        const fate = rng();
        if (fate < 0.15) return;
        if (fate < 0.4) late.push(snapshot);
        else emit(snapshot);
        if (fate > 0.85) emit(snapshot);
      };
      const clip = (id: string) =>
        elementClipsOf(state.committed.timeline).find((c) => c.id === id)!;
      const history = () => [state.undoLabel, state.redoLabel, state.undoStep];
      const family = (link: Link): Set<string> => new Set(folders[link].packs.keys());
      const drawnIn = (styleId: string): Link | null =>
        LINKS.find((link) => family(link).has(styleId)) ?? null;
      /** Everything about the clips no folder draws, in every project the state holds. */
      const untouched = (): string =>
        JSON.stringify(
          state.projects.map((project) =>
            styledClipsOf(project.timeline).filter((item) => drawnIn(item.styleId) === null),
          ),
        );

      // Clips 1 and 2 are drawn in link a's first version, put in as an edit of the person.
      state.edit({ op: 'setLook', clips: [first, second], styleId: folders.a.shownId });
      await settle();

      for (let step = 0; step < 45; step++) {
        const action = rng();
        if (action < 0.3) {
          const folder = folders[pick(rng, LINKS)];
          folder.save(randomSpec(rng));
          send(folder);
        } else if (action < 0.4) {
          const folder = folders[pick(rng, LINKS)];
          folder.show(pick(rng, folder.versions));
          send(folder);
        } else if (action < 0.55) {
          const id = pick(rng, [first, second, plain]);
          const specs = optionsOf(clip(id).styleId);
          const spec = specs.length === 0 ? null : pick(rng, specs);
          if (spec !== null && (spec.kind === 'number' || spec.kind === 'boolean')) {
            const value = spec.kind === 'number' ? pick(rng, USER_NUMBERS) : true;
            if (acceptsValue(spec, value)) {
              state.edit({ op: 'setLook', clips: [id], option: { key: spec.key, value } });
            }
          }
        } else if (action < 0.62) {
          // The person picks another style for a clip: a built-in one, or a folder's shown one.
          const id = pick(rng, [first, second, plain]);
          const target = pick(rng, [null, 'a', 'b'] as const);
          state.edit({
            op: 'setLook',
            clips: [id],
            styleId: target === null ? 'builtin:combo.arc' : folders[target].shownId,
          });
        } else if (action < 0.7) {
          // A drag in progress, ended or taken back.
          state.previewEdit({
            op: 'setLook',
            clips: [plain],
            option: { key: 'size', value: 45 },
          });
          if (rng() < 0.5) state.cancel();
        } else if (action < 0.78) {
          state.undo();
        } else if (action < 0.84) {
          state.redo();
        } else if (action < 0.92) {
          // A layout preset made earlier puts an old version of a folder back.
          const old = idOf('a', pick(rng, folders.a.versions));
          const timeline = structuredClone(state.committed.timeline);
          const target = styledClipsOf(timeline).find((c) => c.id === first);
          if (target !== undefined && target.styleId !== old) {
            target.styleId = old;
            state.commit({ timeline }, 'Apply layout preset');
          }
        } else if (late.length > 0) {
          // A state that was held back arrives after newer ones: it changes nothing of the history.
          const before = [history(), untouched()];
          emit(late.splice(Math.floor(rng() * late.length), 1)[0]!);
          await settle();
          expect([history(), untouched()]).toEqual(before);
        }
        await settle();
      }

      // Quiet: what was held back arrives, and every folder says its state again (as it does every few seconds).
      state.cancel();
      const before = [history(), untouched()];
      for (const held of late.splice(0)) emit(held);
      for (const link of LINKS) emit(folders[link].state);
      await settle();
      for (const link of LINKS) emit(folders[link].state);
      await settle();
      // A change of version is no step: the history is where it was, and what no folder draws is as it was.
      expect([history(), untouched()]).toEqual(before);

      const everyProject = (): StudioProject[] => state.projects;
      for (const project of everyProject()) {
        const styles = [
          ...styledClipsOf(project.timeline).map((item) => item.styleId),
          ...Object.values(project.scenes).flatMap((choices) =>
            choices.map((choice) => choice.styleId),
          ),
        ];
        for (const styleId of styles) {
          const link = drawnIn(styleId);
          if (link !== null) expect(styleId).toBe(folders[link].shownId);
        }
      }

      // A run of versions that keep every value the person set acceptable: the values they set stay,
      // the ones they left alone follow the defaults of the version shown.
      const options = (): Record<string, Record<string, unknown>> =>
        Object.fromEntries([first, second, plain].map((id) => [id, { ...clip(id).options }]));
      const was = options();
      for (let round = 0; round < 3; round++) {
        for (const link of LINKS) {
          folders[link].save({ ...randomSpec(rng), sizeMax: 100 });
          emit(folders[link].state);
        }
        await settle();
      }
      const now = options();
      for (const id of [first, second, plain]) {
        const link = drawnIn(clip(id).styleId);
        if (link === null) {
          expect(now[id]).toEqual(was[id]);
          continue;
        }
        // A value the person set is still the clip's: as the option's value, or kept under the
        // reserved key while the version shown cannot hold it.
        for (const [key, value] of Object.entries(was[id]!)) {
          if (!isMine(value)) continue;
          const base = isKeptKey(key) ? key.charAt(5).toLowerCase() + key.slice(6) : key;
          expect(
            now[id]![base] === value || now[id]![keptKeyOf(base) ?? ''] === value,
            `${id} ${key}`,
          ).toBe(true);
        }
        for (const spec of optionsOf(clip(id).styleId)) {
          // Whatever was kept for the option (a value that was the person's when it was kept) comes back.
          const kept = was[id]![keptKeyOf(spec.key) ?? ''];
          if (!isMine(was[id]![spec.key]) && kept === undefined) {
            expect(now[id]![spec.key]).toBe(spec.default);
          }
        }
      }
      links.dispose();
    });
  }
});
