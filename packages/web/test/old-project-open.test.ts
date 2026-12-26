/**
 * A project an earlier version saved is upgraded by the page the first time it opens it, by the
 * style packs installed, the accent and Auto's settings of that moment, and saved at once. An imported
 * file is kept as it came, so the main process hands it over like a project saved here; that it
 * is kept as it came is checked with the import (the server's project transfer tests).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, projectWithAddedOptions, validateStylePack } from '@ord/core';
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
      project: fixture('v1-hand-made', 'project-style-pack.json'),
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
});

describe('opening a project of the current format', () => {
  const clipsOf = (project: Json): Json[] =>
    (project.timeline.video as Json[]).flatMap((track) => track.clips as Json[]);
  const beatmapCards = (project: Json): Json[] =>
    clipsOf(project).filter((clip) => clip.kind === 'scene' && clip.scene === 'beatmapCard');

  it('reads a beatmap card stored without Show mods as it was drawn, and does not write the file', async () => {
    const stored = fixture('format-2', 'project.json').project as Json;
    expect(beatmapCards(stored)[0]!.options).not.toHaveProperty('showMods');
    files.set('bbbbbbbbbbbb', { project: stored, meta: META, version: 2 });
    const read = (await loadStoredProject('bbbbbbbbbbbb')) as { project: Json; version: number };
    expect(read.version).toBe(2);
    for (const clip of beatmapCards(read.project)) {
      expect(clip.options).toMatchObject({ showMods: false });
    }
    expect(read.project.scenes.beatmapCard[0].options).toMatchObject({ showMods: false });
    await flushProjects();
    expect(saves).toHaveLength(0);
    // The stored file is as it was.
    expect(beatmapCards(files.get('bbbbbbbbbbbb')!.project as Json)[0]!.options).not.toHaveProperty(
      'showMods',
    );
  });

  it('keeps a beatmap card that has Show mods on', async () => {
    // Completed first with the options newer than the sample, so that nothing else is added.
    const stored = projectWithAddedOptions(
      structuredClone(fixture('format-2', 'project.json').project),
      BUILTIN_STYLES,
    ) as Json;
    for (const clip of beatmapCards(stored)) clip.options.showMods = true;
    stored.scenes.beatmapCard[0].options.showMods = true;
    // The source 0.3.0 stored on every leaderboard is read as nobody's choice.
    for (const board of clipsOf(stored).filter((clip) => clip.type === 'leaderboard')) {
      board.options.scoresFrom = 'osuWebsite';
    }
    files.set('cccccccccccc', { project: stored, meta: META, version: 2 });
    const read = (await loadStoredProject('cccccccccccc')) as { project: Json };
    expect(read.project).toBe(stored);
  });
});
