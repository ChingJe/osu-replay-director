/** The settings files hold only what the user changed; reading gives the defaults for the rest. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs } from '../src/prefs/prefs-split.ts';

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
  it('are empty while nothing differs from the defaults', () => {
    expect(changedHalves(DEFAULT_PREFS)).toEqual({ portable: {}, machine: {} });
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
            failure: { ...p.export.timeline.failure, style: 'freeze' },
            cardTransition: {
              kind: 'crossfade',
              durationMs: 400,
              align: 'card',
              fadeGameplaySound: true,
            },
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
