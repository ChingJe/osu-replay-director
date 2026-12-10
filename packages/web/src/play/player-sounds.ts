/**
 * The hit sounds the playback screen plays. The screen plays the project, so each moment of the
 * replay is heard as the export hears it: the game sound the project's audio schedule has there
 * (`audioSchedule`, the export's), with that clip's skin's samples and, as the clip says, with or
 * without the beatmap folder's. Where the schedule has no game sound (the clip cut out, disabled,
 * or on a muted track) nothing is heard. The playback was loaded with its first playfield clip's
 * skin and the beatmap's samples (its own player); a clip that chose another skin, or to ignore
 * the beatmap's samples, has a player of its own, made from the skin's manifest alone (no image
 * of that skin is loaded for a sound) with its samples loaded into the same bank. Until a clip's
 * player is loaded its moments are heard with the playback's own; before there is a project, all
 * of them are.
 */

import { audioSchedule, gameSoundIndex } from '@ord/core/edit';
import type { EditTimeline, GameSoundIndex, PlayFacts } from '@ord/core/edit';
import { HitSoundPlayer } from '../audio/hitsound-player.ts';
import { createSampleSources } from '../audio/hitsounds.ts';
import type { SampleBank } from '../audio/sample-bank.ts';
import { loadSoundSkin } from '../playback/load.ts';
import type { PlayData } from '../playback/load.ts';
import { playedSampleFolder } from '../playback/beatmap-overrides.ts';
import { NO_HIT_SOUNDS } from '../playback/session.ts';
import type { ChosenHitSounds } from '../playback/session.ts';
import type { SkinResolver } from '../skin/types.ts';

export interface PlayerSoundsInput {
  readonly bank: SampleBank;
  readonly data: Pick<PlayData, 'manifest' | 'skin' | 'beatmap'>;
  /** The skin the playback was loaded with: a clip that has no skin of its own, or this one, plays with `data.skin`. */
  readonly skinId: string;
  /** The playback's own player: `data.skin` with the beatmap folder's samples. */
  readonly own: HitSoundPlayer;
  /** The facts of the play the project's time line is cut from (what its audio schedule is made with). */
  readonly facts: Readonly<PlayFacts>;
  /** The project's frame length now, ms (what its audio schedule is made with). */
  frameMs(): number;
  /** The project's time line now; null before there is one. */
  timeline(): Readonly<EditTimeline> | null;
  /**
   * The ids of the skins the library has; null when it cannot be read (then every skin is tried).
   * A skin it lacks is not loaded and not warned of, as for the skins that are drawn: the studio's
   * opening says so and repairs it, and its clips are heard with the playback's own meanwhile.
   */
  skins(): Promise<ReadonlySet<string> | null>;
  /** Told once for each skin that could not be loaded (its clips are heard with the playback's own). */
  onProblem(message: string): void;
}

/** The export's schedule has no solo; which media files are missing does not touch the game sound. */
const NO_SOLO: ReadonlySet<string> = new Set();
const NOTHING_OFFLINE: ReadonlySet<string> = new Set();

/** A player of one skin and one choice of the beatmap's samples. */
interface Made {
  readonly player: HitSoundPlayer;
  /** What the video's mix makes of the sounds at the moment last asked for (`at` sets it). */
  readonly level: { hit: number; effect: number };
  readonly spinnerFrequencyModulate: boolean;
}

export class PlayerSounds {
  private readonly input: PlayerSoundsInput;
  /** The players made, by skin and whether the beatmap's samples are left out. */
  private readonly made = new Map<string, Made>();
  private readonly making = new Map<string, Promise<void>>();
  private readonly skins = new Map<string, Promise<SkinResolver>>();
  /** The sets that could not be made: not tried again. */
  private readonly failed = new Set<string>();
  /** The skins that were told of, once each whatever the switch of the clips. */
  private readonly told = new Set<string>();
  private library: Promise<ReadonlySet<string> | null> | null = null;
  /** The keys of the players of each skin (`keyFor`), made once. */
  private readonly keys = new Map<string, { readonly kept: string; readonly ignored: string }>();
  private heardOf: {
    timeline: Readonly<EditTimeline>;
    index: GameSoundIndex;
  } | null = null;
  private disposed = false;

  constructor(input: PlayerSoundsInput) {
    this.input = input;
    // The playback's own player is the loaded skin with the beatmap folder's samples.
    this.made.set(this.keyFor(input.skinId, false), {
      player: input.own,
      level: { hit: 1, effect: 1 },
      spinnerFrequencyModulate: input.data.skin.ini.general.spinnerFrequencyModulate,
    });
  }

  /**
   * The hit sounds of beatmap time `time` (`part` `fail`: the failsound): those of the game sound
   * the project's schedule has there. `NO_HIT_SOUNDS` where it has none. Null where the clip's
   * player is not made yet, and where there is no project: the playback's own is heard.
   */
  at(time: number, part: 'play' | 'fail'): ChosenHitSounds | typeof NO_HIT_SOUNDS | null {
    const timeline = this.input.timeline();
    if (timeline === null) return null;
    // Asked for every frame (the loops follow what is tracked), so nothing is made while the time line is the same.
    const sound = this.heard(timeline).at(time, part);
    if (sound === null) return NO_HIT_SOUNDS;
    const made =
      this.made.get(this.keyFor(sound.skinId ?? this.input.skinId, sound.ignoreBeatmapHitsounds)) ??
      null;
    // The video's level at that moment, as the export mixes it (the session reads it at once).
    if (made !== null) this.heard(timeline).levelAt(time, part, made.level);
    return made;
  }

  /**
   * The gain the video's mix gives the song at beatmap time `time`: the play part of it, as the
   * export mixes it. Null where there is no project (the song is heard as it is).
   */
  musicAt(time: number): number | null {
    const timeline = this.input.timeline();
    return timeline === null ? null : this.heard(timeline).musicAt(time);
  }

  /** How fast the song runs at beatmap time `time` relative to its own speed (see `GameSoundIndex.songSpeedAt`); null without a project. */
  songSpeedAt(time: number): number | null {
    const timeline = this.input.timeline();
    return timeline === null ? null : this.heard(timeline).songSpeedAt(time);
  }

  /** The key of the player of `skinId` that leaves out the beatmap's samples (`ignore`) or keeps them. */
  private keyFor(skinId: string, ignore: boolean): string {
    let keys = this.keys.get(skinId);
    if (keys === undefined) {
      keys = { kept: keyOf(skinId, false), ignored: keyOf(skinId, true) };
      this.keys.set(skinId, keys);
    }
    return ignore ? keys.ignored : keys.kept;
  }

  /**
   * The game sound the export hears in `timeline` (its schedule, with no solo: the export has
   * none), worked out once for each version of the time line.
   */
  private heard(timeline: Readonly<EditTimeline>): GameSoundIndex {
    if (this.heardOf?.timeline !== timeline) {
      const schedule = audioSchedule(timeline, this.input.facts, {
        preview: false,
        solo: NO_SOLO,
        range: null,
        offline: NOTHING_OFFLINE,
        frameMs: this.input.frameMs(),
      });
      this.heardOf = { timeline, index: gameSoundIndex(schedule, timeline) };
    }
    return this.heardOf.index;
  }

  /**
   * Makes the players of the game sound clips of the project that are not made yet; resolves when
   * they are made (or could not be). Called when the playback loads and whenever the project
   * changes.
   */
  async follow(): Promise<void> {
    const timeline = this.input.timeline();
    if (timeline === null || this.disposed) return;
    // The game sounds the schedule has: a clip that is muted, disabled or cut out is not heard, so
    // its skin is not loaded.
    const wanted = new Map<string, { skinId: string; ignore: boolean }>();
    for (const sound of this.heard(timeline).all) {
      const skinId = sound.skinId ?? this.input.skinId;
      wanted.set(this.keyFor(skinId, sound.ignoreBeatmapHitsounds), {
        skinId,
        ignore: sound.ignoreBeatmapHitsounds,
      });
    }
    this.library ??= this.input.skins();
    const known = await this.library;
    if (this.disposed) return;
    const waiting: Promise<void>[] = [];
    for (const [key, { skinId, ignore }] of wanted) {
      if (this.made.has(key) || this.failed.has(key)) continue;
      if (known !== null && skinId !== this.input.skinId && !known.has(skinId)) continue;
      let load = this.making.get(key);
      if (load === undefined) {
        load = this.make(key, skinId, ignore).finally(() => this.making.delete(key));
        this.making.set(key, load);
      }
      waiting.push(load);
    }
    await Promise.all(waiting);
  }

  private skin(skinId: string): Promise<SkinResolver> {
    if (skinId === this.input.skinId) return Promise.resolve(this.input.data.skin);
    let loading = this.skins.get(skinId);
    if (loading === undefined) {
      loading = loadSoundSkin(skinId);
      this.skins.set(skinId, loading);
    }
    return loading;
  }

  private async make(key: string, skinId: string, ignore: boolean): Promise<void> {
    const { bank, data } = this.input;
    try {
      const skin = await this.skin(skinId);
      const player = new HitSoundPlayer(
        bank,
        createSampleSources(
          playedSampleFolder(data.manifest, { ignoreBeatmapHitsounds: ignore }),
          skin,
        ),
      );
      const missing = await player.preload(data.beatmap);
      if (missing.length > 0) console.warn('Samples that could not be loaded:', missing);
      if (this.disposed) return;
      this.made.set(key, {
        player,
        level: { hit: 1, effect: 1 },
        spinnerFrequencyModulate: skin.ini.general.spinnerFrequencyModulate,
      });
    } catch (error) {
      console.warn('A skin of the game sound could not be loaded:', error);
      this.failed.add(key);
      if (!this.told.has(skinId)) {
        this.told.add(skinId);
        this.input.onProblem(
          `The skin “${skinId}” could not be loaded; its game sound plays in another skin.`,
        );
      }
    }
  }

  /** Stops using the players; the bank is the playback's, and goes with it. */
  dispose(): void {
    this.disposed = true;
    this.made.clear();
  }
}

/** The key of the player of `skinId` that leaves out the beatmap's samples or keeps them. */
function keyOf(skinId: string, ignore: boolean): string {
  return JSON.stringify([skinId, ignore]);
}
