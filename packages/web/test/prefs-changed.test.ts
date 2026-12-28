/** The settings files hold only what the user changed; reading gives the defaults for the rest. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs, splitPrefs } from '../src/prefs/prefs-split.ts';

/** What reading the files written for `prefs` gives. */
function readBack(prefs: Prefs): Prefs {
  const { portable, machine } = changedHalves(prefs);
  return parsePrefs(
    joinPrefs(JSON.parse(JSON.stringify(portable)), JSON.parse(JSON.stringify(machine))),
  );
}

function changed(change: (prefs: Prefs) => Partial<Prefs>): Prefs {
  return { ...DEFAULT_PREFS, ...change(DEFAULT_PREFS) };
}

describe('the settings written', () => {
  it('are empty while nothing differs from the defaults, as read from no file at all', () => {
    expect(changedHalves(DEFAULT_PREFS)).toEqual({ portable: {}, machine: {} });
    // Read from nothing, the prefs hold the defaults in the parsers' own key order.
    const read = parsePrefs({});
    expect(read).toEqual(DEFAULT_PREFS);
    expect(changedHalves(read)).toEqual({ portable: {}, machine: {} });
    expect(readBack(DEFAULT_PREFS)).toEqual(DEFAULT_PREFS);
  });

  it('hold only the value that was changed, on its own side', () => {
    const prefs = changed((p) => ({
      export: { ...p.export, video: { ...p.export.video, fps: 30 } },
      volume: { ...p.volume, master: 40 },
    }));
    const { portable, machine } = changedHalves(prefs);
    expect(portable).toEqual({ export: { video: { fps: 30 } } });
    expect(machine).toEqual({ volume: { master: 40 } });
    expect(readBack(prefs)).toEqual(prefs);
  });

  it('keep the update switch on this computer, written only when it is off', () => {
    const off = changed(() => ({ updateCheck: false }));
    expect(changedHalves(off)).toEqual({ portable: {}, machine: { updateCheck: false } });
    expect(readBack(off).updateCheck).toBe(false);
    // On is the default: nothing is written, and a file without it means on.
    expect(changedHalves(DEFAULT_PREFS).machine).not.toHaveProperty('updateCheck');
    expect(parsePrefs({}).updateCheck).toBe(true);
    expect(parsePrefs({ updateCheck: 'off' }).updateCheck).toBe(true);
  });

  it('keep the hidden mark on this computer, written only when it is hidden', () => {
    const hidden = changed(() => ({ hideWebsiteDataBadge: true }));
    expect(changedHalves(hidden)).toEqual({
      portable: {},
      machine: { hideWebsiteDataBadge: true },
    });
    expect(readBack(hidden).hideWebsiteDataBadge).toBe(true);
    expect(changedHalves(DEFAULT_PREFS).machine).not.toHaveProperty('hideWebsiteDataBadge');
    expect(parsePrefs({}).hideWebsiteDataBadge).toBe(false);
    expect(parsePrefs({ hideWebsiteDataBadge: 'yes' }).hideWebsiteDataBadge).toBe(false);
  });

  it('keep how long online data is kept on this computer, written only when it is not an hour', () => {
    const sixHours = changed(() => ({ apiRefreshMs: 6 * 3600_000 }));
    expect(changedHalves(sixHours)).toEqual({
      portable: {},
      machine: { apiRefreshMs: 21_600_000 },
    });
    expect(readBack(sixHours).apiRefreshMs).toBe(6 * 3600_000);
    expect(changedHalves(DEFAULT_PREFS).machine).not.toHaveProperty('apiRefreshMs');
    // Settings saved before the choice existed, and values that are not a choice, read as an hour.
    for (const stored of [undefined, 'x', 0, 60_000, 1e12]) {
      expect(parsePrefs({ apiRefreshMs: stored }).apiRefreshMs).toBe(3600_000);
    }
  });

  it('keep the notices of the export queue on this computer, written only when one is off', () => {
    const on = { taskbarProgress: true, flashWhenFinished: true, keepAwake: true };
    const off = changed(() => ({ exportNotices: { ...on, flashWhenFinished: false } }));
    expect(changedHalves(off)).toEqual({
      portable: {},
      machine: { exportNotices: { flashWhenFinished: false } },
    });
    expect(readBack(off).exportNotices).toEqual({ ...on, flashWhenFinished: false });
    expect(parsePrefs({}).exportNotices).toEqual(on);
  });

  it('are not changed back by a default that is different later', () => {
    // A value the user left alone is not stored, so a file written now says nothing about it: the
    // reading takes whatever the default is then.
    const prefs = changed((p) => ({ showHit300: !p.showHit300 }));
    const { portable } = changedHalves(prefs);
    expect(Object.keys(portable)).toEqual(['showHit300']);
    expect(JSON.stringify(portable)).not.toContain('failure');
  });

  it('give back the prefs they were made from, for choices among kinds, Auto and the rules', () => {
    const variants: Prefs[] = [
      changed((p) => ({
        export: {
          ...p.export,
          video: { ...p.export.video, encoder: { kind: 'webcodecs', codec: 'av1' } },
        },
      })),
      changed((p) => ({
        export: {
          ...p.export,
          video: {
            ...p.export.video,
            encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
          },
        },
      })),
      changed((p) => ({
        export: {
          ...p.export,
          timeline: {
            ...p.export.timeline,
            intro: { ...p.export.timeline.intro, music: 'none' },
          },
        },
      })),
      changed((p) => ({
        auto: { ...p.auto, cursor: { ...p.auto.cursor, style: 'lazer' } },
      })),
      changed((p) => ({
        auto: { ...p.auto, cursor: { ...p.auto.cursor, seed: 77 } },
      })),
      changed((p) => ({
        export: { ...p.export, output: { folder: '/somewhere', fileNameTemplate: '{title}' } },
        playback: { ...p.playback, audioOffsetMs: 20, backgroundDim: 10 },
        shortcuts: { 'player.toggleHud': { code: 'KeyH', shift: false } },
      })),
    ];
    for (const prefs of variants) expect(readBack(prefs)).toEqual(prefs);
  });
});

/** Every leaf of `value` as a path of keys. */
function leaves(value: unknown, path: string[] = []): string[][] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [path];
  const entries = Object.entries(value);
  return entries.length === 0 ? [path] : entries.flatMap(([k, v]) => leaves(v, [...path, k]));
}

/** `value` with the leaf at `path` replaced. */
function withLeaf(value: unknown, path: string[], leaf: unknown): unknown {
  if (path.length === 0) return leaf;
  const [key, ...rest] = path;
  const copy = { ...(value as Record<string, unknown>) };
  copy[key!] = withLeaf(copy[key!], rest, leaf);
  return copy;
}

/** Values a leaf may be changed to: the parsers take the ones that are valid for it. */
function candidates(old: unknown): unknown[] {
  const words = [
    'asc',
    'desc',
    'title',
    'artist',
    'date',
    'name',
    'stable',
    'lazer',
    'today',
    'week',
  ];
  if (typeof old === 'boolean') return [!old];
  if (typeof old === 'number') return [old + 1, old - 1, old * 2, old / 2, 0, 1, 2, 5, 50];
  return [...words, 'DT', true, 7];
}

describe('every setting changed on its own', () => {
  const { portable, machine } = splitPrefs(DEFAULT_PREFS);
  const changeable = new Set<string>();
  for (const [side, half] of [
    ['portable', portable],
    ['machine', machine],
  ] as const) {
    for (const path of leaves(half)) {
      const name = `${side}.${path.join('.')}`;
      it(`comes back as it was written: ${name}`, () => {
        const old = path.reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], half);
        const other = side === 'portable' ? machine : portable;
        for (const candidate of candidates(old)) {
          const stored = withLeaf(half, path, candidate);
          const prefs =
            side === 'portable'
              ? parsePrefs(joinPrefs(stored, other))
              : parsePrefs(joinPrefs(other, stored));
          // A value the parser does not take is the default: nothing to keep.
          if (JSON.stringify(prefs) === JSON.stringify(DEFAULT_PREFS)) continue;
          changeable.add(name);
          expect(readBack(prefs), `${name} = ${JSON.stringify(candidate)}`).toEqual(prefs);
        }
      });
    }
  }

  it('changes a good share of the settings (the candidates reach them)', () => {
    expect(changeable.size).toBeGreaterThan(40);
  });
});
