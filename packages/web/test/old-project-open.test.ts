/**
 * A project an earlier version saved is upgraded by the page the first time it opens it, by the
 * style packs installed, the accent and Auto's settings of that moment, and saved at once: the
 * same whether the file was saved here or came in an imported `.ordproject` file (the main
 * process keeps both as they were written).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateStylePack } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { loadPrefs, savePrefs } from '../src/prefs/prefs-store.ts';
import { flushProjects, loadStoredProject } from '../src/project/project-files.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

// The files are read from outside the types: a clip's fields are what the test looks at by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const fixture = (folder: string, name: string): Json =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../core/test/fixtures/${folder}/${name}`, import.meta.url)),
      'utf-8',
    ),
  ) as Json;

const META: ProjectMeta = {
  name: 'Song',
  plays: [{ kind: 'replay', hash: 'c'.repeat(32) }],
  title: 'Song',
  subtitle: 'Replay',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 5,
};

/** The sample pack of a leaderboard that ranks by its own order and size, installed. */
function installPack(): void {
  const manifest = fixture('style-packs', 'follow-board.json');
  manifest.params.push(
    {
      key: 'order',
      kind: 'enum',
      label: 'Sort by',
      default: 'score',
      choices: [
        { value: 'pp', label: 'pp' },
        { value: 'score', label: 'Score' },
      ],
    },
    {
      key: 'boardSize',
      kind: 'enum',
      label: 'Leaderboard size',
      default: '100',
      choices: [
        { value: '50', label: '50' },
        { value: '100', label: '100' },
      ],
    },
  );
  const checked = validateStylePack(manifest, ['style.json']);
  if (!checked.ok) throw new Error('the sample pack is not sound');
  setInstalledPacks([
    { sha256: 'a'.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs },
  ]);
}

let files: Map<string, { project: unknown; meta: ProjectMeta; version: 1 | 2 }>;
let saves: { id: string; project: Json; keepTime: boolean | undefined }[];
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string, request: Record<string, unknown>) => {
    if (channel === 'projects.get') {
      const file = files.get(request.id as string);
      return Promise.resolve(
        file === undefined ? { status: 'missing' } : { status: 'ok', modifiedAt: 1, ...file },
      );
    }
    if (channel === 'projects.save') {
      saves.push({
        id: request.id as string,
        project: request.project as Json,
        keepTime: request.keepTime as boolean | undefined,
      });
      files.set(request.id as string, {
        project: request.project,
        meta: request.meta as ProjectMeta,
        version: 2,
      });
      return Promise.resolve(null);
    }
    return Promise.reject(new Error(`unexpected call: ${channel}`));
  },
  onEvent: () => () => {},
}));

beforeEach(() => {
  vi.useFakeTimers();
  files = new Map();
  saves = [];
  (globalThis as unknown as { window: unknown }).window = { ord: {}, addEventListener: () => {} };
  savePrefs({ ...DEFAULT_PREFS, export: { ...DEFAULT_PREFS.export, accent: '#ff5fa2' } });
  installPack();
});

afterEach(async () => {
  await flushProjects();
  vi.useRealTimers();
  setInstalledPacks([]);
  savePrefs(DEFAULT_PREFS);
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('opening a project of format 1 that uses a style pack', () => {
  const orders = (project: Json): unknown[] =>
    (project.timeline.video as Json[])
      .flatMap((track) => track.clips as Json[])
      .filter((clip) => clip.type === 'leaderboard')
      .map((clip) => clip.options.order);

  it('upgrades it by the installed pack and the accent of the user, and saves it at once', async () => {
    files.set('aaaaaaaaaaaa', {
      project: fixture('v0.2.2', 'project-style-pack.json'),
      meta: META,
      version: 1,
    });
    expect(loadPrefs().export.accent).toBe('#ff5fa2');
    const read = (await loadStoredProject('aaaaaaaaaaaa')) as { project: Json; version: number };
    expect(read.version).toBe(2);
    // Every leaderboard ranks as the first one, the pack's, asked; the cards are in the user's accent.
    expect(orders(read.project)).toEqual(['pp', 'pp']);
    expect(read.project.scenes.playerCard[0].theme.accent).toBe('#ff5fa2');
    await flushProjects();
    expect(saves).toHaveLength(1);
    expect(saves[0]!.keepTime).toBe(true);
    expect(saves[0]!.project).toEqual(read.project);
  });

  it('gives a project that came in an imported file what the same file saved here gets', async () => {
    const stored = fixture('v0.2.2', 'project-style-pack.json');
    files.set('aaaaaaaaaaaa', { project: stored, meta: META, version: 1 });
    files.set('bbbbbbbbbbbb', { project: structuredClone(stored), meta: META, version: 1 });
    const here = (await loadStoredProject('aaaaaaaaaaaa')) as { project: unknown };
    const imported = (await loadStoredProject('bbbbbbbbbbbb')) as { project: unknown };
    expect(imported.project).toEqual(here.project);
  });
});
