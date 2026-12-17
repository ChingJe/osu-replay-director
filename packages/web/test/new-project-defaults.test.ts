/**
 * What a new project's clips start with when nothing is stored: the beatmap's skin, colours and hit
 * sounds are ignored. A stored choice (even off), a stored project and the clips of the project each keep
 * their own values.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, builtinSceneLooks, upgradeStoredProject } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_SEED,
  DEFAULT_TIMELINE_RULES,
  applyEdit,
  playfieldClipsOf,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { gameSoundClips } from '../../../test-support/game-sound-clips.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { parsePrefs } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { projectOf } from '../src/project/project.ts';
import { FACTS, editContext, openProject, projectMemory, PLAYER_DIM } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();

/** The timeline of a new project started from the settings `prefs`. */
async function newTimeline(prefs: Prefs): Promise<EditTimeline> {
  const started = await startNewProject(
    openProject('replay:1', SCENES, projectMemory()),
    { scenes: SCENES, autoPlay: false, prefs },
    { source: async () => null },
  );
  return projectOf(started, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project.timeline;
}

describe('a new project with no stored settings', () => {
  it('ignores the beatmap’s skin and colours in every gameplay clip and its hit sounds in every game sound clip', async () => {
    const timeline = await newTimeline(parsePrefs({}));
    const looks = playfieldClipsOf(timeline).map((clip) => clip.look);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) {
      expect(look.ignoreBeatmapSkin).toBe(true);
      expect(look.ignoreBeatmapColours).toBe(true);
    }
    const sounds = gameSoundClips(timeline);
    expect(sounds.length).toBeGreaterThan(0);
    for (const clip of sounds) expect(clip.ignoreBeatmapHitsounds).toBe(true);
  });

  it('uses the beatmap’s video', () => {
    expect(parsePrefs({}).playback.beatmapVideo).toBe(true);
  });
});

describe('a new project with stored settings', () => {
  it('keeps a stored off: it may be the player’s own choice', async () => {
    const off = {
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: false,
      ignoreBeatmapHitsounds: false,
      beatmapVideo: false,
    };
    const prefs = parsePrefs({ playback: off });
    expect(prefs.playback).toMatchObject(off);
    const timeline = await newTimeline(prefs);
    for (const { look } of playfieldClipsOf(timeline)) {
      expect(look.ignoreBeatmapSkin).toBe(false);
      expect(look.ignoreBeatmapColours).toBe(false);
    }
    for (const clip of gameSoundClips(timeline)) expect(clip.ignoreBeatmapHitsounds).toBe(false);
  });

  it('takes a stored on as it is', async () => {
    const prefs = parsePrefs({
      playback: { ignoreBeatmapSkin: false, ignoreBeatmapColours: true },
    });
    const look = playfieldClipsOf(await newTimeline(prefs))[0]!.look;
    expect(look).toMatchObject({ ignoreBeatmapSkin: false, ignoreBeatmapColours: true });
  });
});

describe('a project stored by an earlier version', () => {
  it('reads with the choices it stored, whatever the settings say now', async () => {
    const file = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL('../../core/test/fixtures/v0.2.2/project-stored-by-0-1-0.json', import.meta.url),
        ),
        'utf-8',
      ),
    ) as Record<string, unknown>;
    const stored = JSON.parse(JSON.stringify(file)) as { gameplay: Record<string, boolean> };
    // The file keeps the switches off: the version that wrote it showed the beatmap's own.
    expect(stored.gameplay).toMatchObject({
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: false,
      ignoreBeatmapHitsounds: false,
    });
    const upgraded = upgradeStoredProject(stored, 1, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: null,
    });
    const opened = openProject('replay:1', SCENES, new Map([['replay:1', upgraded]]));
    expect(opened.kept).not.toBeNull();
    const started = await startNewProject(
      opened,
      { scenes: SCENES, autoPlay: false, prefs: parsePrefs({}) },
      { source: async () => null },
    );
    const timeline = started.kept!.timeline as EditTimeline;
    const looks = playfieldClipsOf(timeline).map((clip) => clip.look);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) {
      expect(look.ignoreBeatmapSkin).toBe(false);
      expect(look.ignoreBeatmapColours).toBe(false);
    }
    for (const clip of gameSoundClips(timeline)) expect(clip.ignoreBeatmapHitsounds).toBe(false);
  });
});

describe('the clips of a new project', () => {
  it('each keep their own Ignore beatmap skin: changing it on one leaves the other', async () => {
    const base = await newTimeline(parsePrefs({}));
    const play = playfieldClipsOf(base)[0]!;
    const cut = applyEdit(
      base,
      { op: 'split', clips: [play.id], at: play.start + 3000, alone: true },
      editContext(),
    );
    if (!cut.ok) throw new Error(cut.reason);
    const [first, second] = playfieldClipsOf(cut.timeline);
    expect(first!.id).not.toBe(second!.id);
    const set = applyEdit(
      cut.timeline,
      { op: 'setClipSkin', clips: [first!.id], ignoreBeatmapSkin: false },
      editContext(),
    );
    if (!set.ok) throw new Error(set.reason);
    const [after, other] = playfieldClipsOf(set.timeline);
    expect(after!.look.ignoreBeatmapSkin).toBe(false);
    expect(other!.look.ignoreBeatmapSkin).toBe(true);
    expect(other!.look.ignoreBeatmapColours).toBe(true);
  });
});

describe('a project that cannot be used as stored', () => {
  const seedOf = (stored: unknown) =>
    openProject('replay:1', SCENES, new Map([['replay:1', stored]])).seed;

  it('reads its time line as old data does when the time line fails its check', () => {
    const file = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL('../../core/test/fixtures/v0.2.2/project-stored-by-0-1-0.json', import.meta.url),
        ),
        'utf-8',
      ),
    ) as Record<string, unknown>;
    const upgraded = upgradeStoredProject(file, 1, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: null,
    }) as Record<string, unknown>;
    const opened = openProject(
      'replay:1',
      SCENES,
      new Map([['replay:1', { ...upgraded, timeline: { video: 'x' } }]]),
    );
    expect(opened.kept).not.toBeNull();
    expect(opened.seed).toEqual(DEFAULT_PLAYFIELD_SEED);
    expect(opened.seed.look.ignoreBeatmapSkin).toBe(false);
  });

  it('starts afresh with the old reading when the file cannot be read, and with the settings when there is none', () => {
    expect(seedOf({ nonsense: true })).toEqual(DEFAULT_PLAYFIELD_SEED);
    const fresh = openProject('replay:1', SCENES, projectMemory());
    expect(fresh.seed.look.ignoreBeatmapSkin).toBe(true);
    expect(fresh.seed.ignoreBeatmapHitsounds).toBe(true);
  });
});
