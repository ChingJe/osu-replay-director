import { sameData } from '../same-data.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { AudioClip, AudioTrack, EditTimeline } from './edit-timeline.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { trackOf } from './two-plays-names.ts';
import type { PlayNames } from './two-plays-names.ts';

const isSound = (part: 'play' | 'fail', play: PlayNumber) => (clip: Readonly<AudioClip>) =>
  clip.kind === 'gameplayAudio' && clip.part === part && playOf(clip) === play;

const settingsOf = ({ id: _id, name: _name, clips: _clips, ...settings }: Readonly<AudioTrack>) =>
  settings;

/** Puts failure sounds that share a track with the sound of their play on tracks of their own, for {@link joinFailSounds}. */
export function partFailSounds(timeline: EditTimeline, players: PlayNames): void {
  for (const [index, player] of players.entries()) {
    const play = (index + 1) as PlayNumber;
    const { id, name } = trackOf('failSound', play, player);
    const at = timeline.audio.findIndex(
      ({ clips }) => clips.some(isSound('play', play)) && clips.some(isSound('fail', play)),
    );
    const own = timeline.audio[at];
    if (own === undefined || timeline.audio.some((track) => track.id === id)) continue;
    const isFail = isSound('fail', play);
    timeline.audio.splice(at + 1, 0, { ...own, id, name, clips: own.clips.filter(isFail) });
    own.clips = own.clips.filter((clip) => !isFail(clip));
  }
}

/**
 * Puts each failure sound after the sound of its play, on the same track, where there is room. The
 * song goes on under the failure of the first play when the other lasts longer: there the failure
 * keeps the track {@link partFailSounds} made.
 */
export function joinFailSounds(timeline: EditTimeline, players: PlayNames): void {
  const rate = timeline.clockRate;
  for (const [index, player] of players.entries()) {
    const play = (index + 1) as PlayNumber;
    const made = trackOf('failSound', play, player);
    const track = timeline.audio.find(({ id, name }) => id === made.id && name === made.name);
    const own = timeline.audio.find(({ clips }) => clips.some(isSound('play', play)));
    if (track === undefined || own === undefined || own === track) continue;
    if (!track.clips.every(isSound('fail', play))) continue;
    if (!sameData(settingsOf(track), settingsOf(own))) continue;
    const clips = [...own.clips, ...track.clips].sort((a, b) => a.start - b.start);
    const overlap = clips.some(
      (clip, n) => n > 0 && clip.start < clipEnd(clips[n - 1]!, rate) - TIME_EPSILON,
    );
    if (overlap) continue;
    own.clips = clips;
    timeline.audio = timeline.audio.filter((one) => one !== track);
  }
}
