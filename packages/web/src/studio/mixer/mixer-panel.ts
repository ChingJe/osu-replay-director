/**
 * The studio's mixer (the Mixer tab of the timeline panel): a strip for each audio track, the
 * game sound's stem faders beside its track's, and the master strip with the loudness setting
 * fixed at the right. It shows the time line's own values (the track headers show the same ones)
 * and edits them through the studio state; the meters show the peaks of the sound being heard.
 */

import { masterGain } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { MeterReading } from '../preview/level-bank.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { groupHues, trackLabel } from '../timeline/model.ts';
import { MasterStrip } from './mixer-master.ts';
import type { LoudnessSource } from './mixer-master.ts';
import { TrackStrip, hasGameSound } from './mixer-strips.ts';

/** Below this height a fader is short: only 0 and "-inf" are marked, px. */
const SHORT_FADER_PX = 190;

export interface MixerConfig {
  readonly state: StudioState;
  /** The audio tracks soloed in the timeline, and a click on a strip's S. */
  solo(): ReadonlySet<string>;
  toggleSolo(track: string): void;
  /** The peaks of the sound being heard; null while nothing sounds. */
  levels(): MeterReading | null;
  /** The loudness the preview measured, and how to measure it again. */
  readonly loudness: LoudnessSource;
}

/** What the strips are made of: a change of it makes them again. */
function structureOf(timeline: Readonly<EditTimeline>): string {
  const hues = groupHues(timeline);
  return JSON.stringify(
    timeline.audio.map((track) => [
      track.id,
      track.group,
      track.group === null ? null : hues.get(track.group),
      hasGameSound(timeline, track.id),
    ]),
  );
}

export class Mixer {
  readonly element: HTMLElement;
  private readonly config: MixerConfig;
  private readonly strips = el('div', { class: 'mx-strips', attrs: { 'data-mixer': 'strips' } });
  private readonly master: MasterStrip;
  private tracks: TrackStrip[] = [];
  private drawn = '';
  private visible = false;
  private frame = 0;
  private readonly resize: ResizeObserver;

  constructor(config: MixerConfig) {
    this.config = config;
    this.master = new MasterStrip(config.state, config.loudness);
    this.element = el('div', { class: 'mx', attrs: { 'data-studio': 'mixer', hidden: '' } }, [
      this.strips,
      this.master.element,
    ]);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.element);
  }

  /** Whether the Mixer tab is on show: the strips are drawn and the meters run only then. */
  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.element.hidden = !visible;
    if (visible) {
      this.update();
      this.frame = requestAnimationFrame((now) => this.run(now));
    } else {
      cancelAnimationFrame(this.frame);
    }
  }

  /** The meters follow the sound once per animation frame while the tab is on show. */
  private run(now: number): void {
    if (!this.visible) return;
    this.tick(this.config.levels(), now);
    this.frame = requestAnimationFrame((next) => this.run(next));
  }

  /** Draws the strips for the project now (the faders keep their place under a pointer). */
  update(): void {
    if (!this.visible) return;
    const { timeline } = this.config.state;
    const key = structureOf(timeline);
    if (key !== this.drawn) {
      this.drawn = key;
      this.tracks = timeline.audio.map(
        (track) =>
          new TrackStrip(
            {
              state: this.config.state,
              solo: this.config.solo,
              toggleSolo: this.config.toggleSolo,
            },
            track,
            hasGameSound(timeline, track.id),
            track.group === null ? null : (groupHues(timeline).get(track.group) ?? null),
          ),
      );
      this.strips.replaceChildren(...this.tracks.map((strip) => strip.element));
    }
    timeline.audio.forEach((track, index) => {
      const group =
        track.group === null ? undefined : timeline.groups.find((g) => g.id === track.group);
      this.tracks[index]!.update(timeline, trackLabel('audio', index), group?.name ?? null);
    });
    this.master.update();
    this.fit();
  }

  /** Shortens the faders (fewer marks) when the panel is low. */
  private fit(): void {
    if (!this.visible) return;
    const faders = [this.master.fader, ...this.tracks.flatMap((strip) => strip.faders)];
    for (const fader of faders) {
      const height = fader.element.clientHeight;
      fader.setShort(height > 0 && height < SHORT_FADER_PX);
      fader.update();
    }
  }

  /**
   * Moves the meters on to `now` (ms): `reading` is the peaks of the sound being heard, null
   * while nothing sounds (they fall to zero).
   *
   * @internal Run by the mixer's own frame loop; exported for the tests.
   */
  tick(reading: MeterReading | null, now: number): void {
    if (!this.visible) return;
    // The tracks' sums include the master volume (it is part of each cue's gain); a track's meter
    // is before the master, so that is taken out again.
    const factor = masterGain(this.config.state.timeline.master);
    for (const strip of this.tracks) {
      const peak = reading?.tracks[strip.id];
      strip.meter.update(now, reading === null ? null : (peak ?? 0) / (factor > 0 ? factor : 1));
    }
    this.master.meter.update(now, reading === null ? null : reading.master);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.visible = false;
    this.resize.disconnect();
    this.master.dispose();
    this.element.remove();
  }
}
