/**
 * The signal path of a sound clip as the panel writes it: the dB each stage adds on the way to the
 * video, summed. Fades and the clip's volume line change with time, so the sum is "before fades and
 * volume points".
 */

import type { AudioClip, AudioGroup, AudioTrack, EditTimeline } from '@ord/core/edit';

/** One line of the path: what it is for (a stem, or the clip) and the text. */
export interface PathLine {
  readonly label: string;
  readonly text: string;
}

const STEMS = [
  ['musicDb', 'Music'],
  ['hitsoundsDb', 'Hitsounds'],
  ['effectsDb', 'Effects'],
] as const;

/** `+2.0`, `-1.5`, `0.0`. */
export function signed(db: number): string {
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

/** The sum as the path ends it: `-2.5 dB`, or `-inf dB` for a sum the mix treats as silence. */
function total(db: number): string {
  return db <= -60 ? '-inf dB' : `${signed(db)} dB`;
}

/**
 * The lines of the path of `clip` on `track`: one for each stem of a game sound, else one. A
 * master that normalises sets the level itself, so the master volume is left out of the sum.
 */
export function signalPath(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<AudioClip>,
  track: Readonly<AudioTrack>,
  trackName: string,
): PathLine[] {
  const group: AudioGroup | undefined = timeline.groups.find(
    (entry): entry is AudioGroup => entry.id === track.group && entry.kind === 'audio',
  );
  const animated = group !== undefined && group.adjust.volumeDb.keys.length > 0;
  const groupDb = group === undefined || animated ? 0 : group.adjust.volumeDb.value;
  const { master } = timeline;
  const masterDb = master.normalize ? 0 : master.volumeDb;
  const groupText =
    group === undefined ? 'group —' : animated ? 'group animated' : `group ${signed(groupDb)}`;
  const masterText = master.normalize
    ? 'Master — (normalization sets the level)'
    : `Master ${signed(master.volumeDb)}`;
  const line = (label: string, parts: string[], sum: number): PathLine => ({
    label,
    text: `${[...parts, `${trackName} ${signed(track.volumeDb)}`, groupText, masterText].join(' · ')} = ${total(sum)}`,
  });
  const base = clip.gainDb + track.volumeDb + groupDb + masterDb;
  if (clip.kind !== 'gameplayAudio') {
    return [line('Signal path', [`clip ${signed(clip.gainDb)}`], base)];
  }
  return STEMS.map(([key, name]) =>
    line(
      name,
      [`clip ${signed(clip.gainDb)}`, `stem ${name} ${signed(clip.stems[key])}`],
      base + clip.stems[key],
    ),
  );
}
