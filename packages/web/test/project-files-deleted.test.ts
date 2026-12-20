/** A project host whose version's file is deleted while only a measure of its sound waits to be written. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { flushProjects } from '../src/project/project-files.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';
import { ID_A, ID_B, META, PLAY, page } from './project-files-fake.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await flushProjects();
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('a project host', () => {
  const hosts: ProjectHost[] = [];
  afterEach(() => {
    for (const made of hosts.splice(0)) made.dispose();
  });
  const host = (id?: string) => {
    const made = new ProjectHost(
      { play: PLAY, id },
      builtinSceneLooks(),
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      (opened) => Promise.resolve(opened),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
    hosts.push(made);
    return made;
  };
  const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
  /** The page with two versions of the play, as files of the library. */
  const twoVersions = () => {
    const fake = page();
    const probe = host();
    probe.attach(FACTS, context, LOAD_LOOK);
    const base = JSON.parse(JSON.stringify(probe.state!.committed)) as {
      layoutPresetId: string | null;
    };
    for (const [id, name, marker, at] of [
      [ID_A, 'Mine', 'mine', 200],
      [ID_B, 'Other', 'other', 100],
    ] as const) {
      fake.files.set(id, { ...base, layoutPresetId: marker });
      fake.metas.set(id, { ...META, name });
      fake.saved.set(id, at);
    }
    return fake;
  };

  describe('a version deleted while only a measure of its sound waits to be written', () => {
    const MEASURE = { key: 'e'.repeat(64), lufs: -16, peak: 0.5 };

    it('stays deleted: the measure is no change of the user’s, so nothing is brought back', async () => {
      const { files } = twoVersions();
      toasts.length = 0;
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      // The measure comes after the file was deleted, and is written a moment after it.
      files.delete(ID_A);
      projects.state!.setLoudness(MEASURE);
      await vi.advanceTimersByTimeAsync(1100);
      expect(projects.id).toBeNull();
      expect(toasts).toEqual([
        'This version was deleted. Your next edit saves it as a new version.',
      ]);
      // Leaving the player, closing the window and hiding the page all end in a flush.
      await flushProjects();
      projects.dispose();
      await flushProjects();
      expect([...files.keys()]).toEqual([ID_B]);
    });

    it('stays deleted when the measure was queued while an edit was written, and keeps the edit time', async () => {
      const { files, calls, state } = twoVersions();
      toasts.length = 0;
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      let open!: () => void;
      state.saveGate = new Promise<void>((resolve) => (open = resolve));
      projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
      const flushing = flushProjects();
      const saves = () => calls.filter((call) => call.channel === 'projects.save');
      await vi.waitFor(() => expect(saves()).toHaveLength(1));
      projects.state!.setLoudness(MEASURE);
      state.saveGate = null;
      open();
      await flushing;
      files.delete(ID_A);
      await vi.advanceTimersByTimeAsync(1100);
      expect(projects.id).toBeNull();
      expect(toasts).toEqual([
        'This version was deleted. Your next edit saves it as a new version.',
      ]);
      // The measure was asked to keep the time of the file, not to make it the last edited.
      expect(saves().at(-1)!.request).toMatchObject({ keepTime: true });
      await flushProjects();
      projects.dispose();
      await flushProjects();
      expect([...files.keys()]).toEqual([ID_B]);
    });

    it('stays deleted when the deletion is found by a rename', async () => {
      const { files } = twoVersions();
      toasts.length = 0;
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      files.delete(ID_A);
      projects.state!.setLoudness(MEASURE);
      await projects.file.rename('Late');
      expect(projects.id).toBeNull();
      await flushProjects();
      projects.dispose();
      await flushProjects();
      expect([...files.keys()]).toEqual([ID_B]);
    });

    it('keeps what the user changed with it, and writes that as a new version', async () => {
      const { files } = twoVersions();
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      files.delete(ID_A);
      projects.state!.setLoudness(MEASURE);
      projects.state!.commit({ layoutPresetId: 'edited after the measure' }, 'Edit');
      await vi.advanceTimersByTimeAsync(1100);
      expect(projects.id).toBeNull();
      await flushProjects();
      const made = [...files.keys()].filter((id) => id !== ID_B);
      expect(made).toHaveLength(1);
      expect(files.get(made[0]!)).toMatchObject({
        layoutPresetId: 'edited after the measure',
        loudness: MEASURE,
      });
    });
  });
});
