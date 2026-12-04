/**
 * What upgrading a project that an earlier version saved does to Auto's play: version 1 kept
 * nothing of it (the mods and the cursor came from the settings whenever the project was opened);
 * the upgrade writes what the settings say at that moment into the project of an Auto play, and
 * null into the project of a replay.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  DEFAULT_AUTO_PLAY,
  NATURAL_PRESETS,
  upgradeStoredProject,
} from '../src/index.ts';
import type { AutoPlay } from '../src/index.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample file.
type Json = Record<string, any>;

function sample(): Json {
  const project: Json = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./fixtures/v0.2.2/project-no-leaderboard.json', import.meta.url)),
      'utf-8',
    ),
  );
  for (const track of project.timeline.video as Json[]) {
    if (track.clips.length === 0) track.transitions = [];
  }
  return project;
}

const upgrade = (project: unknown, auto: AutoPlay | null): Json =>
  upgradeStoredProject(project, 1, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto,
  }) as Json;

/** What the settings said when a project is upgraded: not the defaults, so that a fallback shows. */
const SETTINGS: AutoPlay = {
  cursor: {
    style: 'natural',
    keys: 'alternate',
    seed: 4242,
    tuning: { ...DEFAULT_AUTO_PLAY.cursor.tuning, ...NATURAL_PRESETS.smooth },
  },
  naturalPreset: 'smooth',
  mods: [{ acronym: 'HR' }, { acronym: 'DT', settings: { speed_change: 1.35 } }],
};

describe('upgrading the project of an Auto play', () => {
  it('writes the mods and the cursor the settings have, the preset the cursor started from too', () => {
    const upgraded = upgrade(sample(), SETTINGS);
    expect(upgraded.auto).toEqual(JSON.parse(JSON.stringify(SETTINGS)));
    expect(upgraded.auto.cursor.seed).toBe(4242);
    expect(upgraded.auto.mods).toHaveLength(2);
  });

  it('writes a copy: the project and the settings share nothing', () => {
    const upgraded = upgrade(sample(), SETTINGS);
    expect(upgraded.auto).not.toBe(SETTINGS);
    expect(upgraded.auto.cursor).not.toBe(SETTINGS.cursor);
    expect(upgraded.auto.mods).not.toBe(SETTINGS.mods);
    expect(upgraded.auto.mods[1].settings).not.toBe(SETTINGS.mods[1]!.settings);
  });

  it('changes nothing else of the project', () => {
    const { auto: _auto, ...rest } = upgrade(sample(), SETTINGS);
    const { auto: _none, ...other } = upgrade(sample(), DEFAULT_AUTO_PLAY);
    expect(rest).toEqual(other);
  });

  it('takes the settings of the moment: the same project upgraded later gets the later ones', () => {
    const later: AutoPlay = { ...SETTINGS, mods: [] };
    expect(upgrade(sample(), later).auto.mods).toEqual([]);
    expect(upgrade(sample(), SETTINGS).auto.mods).toHaveLength(2);
  });
});

describe('upgrading the project of a replay', () => {
  it('gives it no Auto play', () => {
    const upgraded = upgrade(sample(), null);
    expect(upgraded.auto).toBeNull();
    expect(Object.hasOwn(upgraded, 'auto')).toBe(true);
  });
});

describe('a project that is of the current version already', () => {
  it('is left as it is: the settings are not read again', () => {
    const saved = { ...upgrade(sample(), SETTINGS) };
    const again = upgradeStoredProject(saved, 2, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: DEFAULT_AUTO_PLAY,
    }) as Json;
    expect(again).toBe(saved);
    expect(again.auto.cursor.seed).toBe(4242);
  });
});

describe('a project that is not shaped like one', () => {
  it('is left as the upgrade found it', () => {
    for (const value of [null, 7, 'text', [1, 2]]) {
      expect(upgrade(value, SETTINGS)).toBe(value);
    }
  });
});
