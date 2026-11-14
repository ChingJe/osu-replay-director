import { describe, expect, it } from 'vitest';
import type { AudioClip, AudioTrack, EditTimeline } from '@ord/core/edit';
import { signalPath, signed } from '../src/studio/panel/signal-path.ts';

const track = (volumeDb: number): AudioTrack =>
  ({ id: 'a1', volumeDb, group: null, muted: false, clips: [] }) as unknown as AudioTrack;

function timeline(master: Partial<EditTimeline['master']>): EditTimeline {
  return {
    master: { volumeDb: 0, normalize: false, targetLufs: -14, ...master },
    groups: [],
  } as unknown as EditTimeline;
}

const game = (gainDb: number): AudioClip =>
  ({
    kind: 'gameplayAudio',
    gainDb,
    stems: { musicDb: 0, hitsoundsDb: -3, effectsDb: 2 },
  }) as unknown as AudioClip;

describe('the signal path', () => {
  it('writes a line for each stem with the stages and their sum', () => {
    const lines = signalPath(timeline({ volumeDb: -1 }), game(2), track(-1.5), 'A1');
    expect(lines.map((line) => line.label)).toEqual(['Music', 'Hitsounds', 'Effects']);
    expect(lines[1]!.text).toBe(
      'clip +2.0 · stem Hitsounds -3.0 · A1 -1.5 · Master -1.0 = -3.5 dB',
    );
    expect(lines[0]!.text.endsWith('= -0.5 dB')).toBe(true);
    expect(lines[2]!.text.endsWith('= +1.5 dB')).toBe(true);
  });

  it('leaves the master volume out while the master normalises', () => {
    const line = signalPath(
      timeline({ volumeDb: -8, normalize: true }),
      game(0),
      track(0),
      'A1',
    )[0]!;
    expect(line.text).toContain('Master — (normalization sets the level)');
    expect(line.text.endsWith('= 0.0 dB')).toBe(true);
  });

  it('is one line for a sound that is not game sound, and -inf for silence', () => {
    const media = { kind: 'media', gainDb: -3 } as unknown as AudioClip;
    const lines = signalPath(timeline({}), media, track(-60), 'A2');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.label).toBe('Signal path');
    expect(lines[0]!.text).toBe('clip -3.0 · A2 -60.0 · Master 0.0 = -inf dB');
  });

  it('writes numbers with a sign above 0', () => {
    expect([signed(2), signed(-1.25), signed(0)]).toEqual(['+2.0', '-1.3', '0.0']);
  });

  it('shows -inf where a stage is at its floor, whatever the others add', () => {
    // +24 dB of clip gain does not lift a track at -60 out of silence.
    const gain = { kind: 'media', gainDb: 24 } as unknown as AudioClip;
    const line = signalPath(timeline({}), gain, track(-60), 'A2')[0]!;
    expect(line.text.endsWith('= -inf dB')).toBe(true);
    // A silent stem silences that stem's line only.
    const stems = {
      ...game(24),
      stems: { musicDb: -60, hitsoundsDb: 6, effectsDb: 0 },
    } as AudioClip;
    const lines = signalPath(timeline({}), stems, track(0), 'A1');
    expect(lines[0]!.text.endsWith('= -inf dB')).toBe(true);
    expect(lines[1]!.text.endsWith('= +30.0 dB')).toBe(true);
    // The master at its floor silences the mix even while it normalises.
    const muted = signalPath(timeline({ volumeDb: -60, normalize: true }), game(0), track(0), 'A1');
    expect(muted.every((entry) => entry.text.endsWith('= -inf dB'))).toBe(true);
  });
});
