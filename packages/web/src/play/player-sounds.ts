/**
 * The hit sounds the playback screen plays. The screen plays the project, so each moment of the
 * replay is heard as the game sound clip that plays it chose: with that clip's skin's samples and,
 * as the clip says, with or without the beatmap folder's. The playback was loaded with its first
 * playfield clip's skin and the beatmap's samples (its own player); a clip that chose another skin,
 * or to ignore the beatmap's samples, has a player of its own, made from the skin's manifest alone
 * (no image of that skin is loaded for a sound) with its samples loaded into the same bank.
 * Until a clip's player is loaded its moments are heard with the playback's own.
 */

import { gameSoundClipAt, skinEnvironmentsOf } from '@ord/core/edit';
import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';
import { HitSoundPlayer } from '../audio/hitsound-player.ts';
import { createSampleSources } from '../audio/hitsounds.ts';
import type { SampleBank } from '../audio/sample-bank.ts';
import { loadSoundSkin } from '../playback/load.ts';
import type { PlayData } from '../playback/load.ts';
import { playedSampleFolder } from '../playback/beatmap-overrides.ts';
import type { ChosenHitSounds } from '../playback/session.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { SkinResolver } from '../skin/types.ts';

export interface PlayerSoundsInput {
  readonly bank: SampleBank;
  readonly data: Pick<PlayData, 'manifest' | 'skin' | 'beatmap'>;
  /** The skin the playback was loaded with: a clip that has no skin of its own, or this one, plays with `data.skin`. */
  readonly skinId: string;
  /** The playback's own player: `data.skin` with the beatmap folder's samples. */
  readonly own: HitSoundPlayer;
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

/** A player of one skin and one choice of the beatmap's samples. */
interface Made {
  readonly player: HitSoundPlayer;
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
  private mixedOf: {
    timeline: Readonly<EditTimeline>;
    clips: readonly GameplayAudioClip[];
  } | null = null;
  private disposed = false;

  constructor(input: PlayerSoundsInput) {
    this.input = input;
    // The playback's own player is the loaded skin with the beatmap folder's samples.
    this.made.set(this.keyFor(input.skinId, false), {
      player: input.own,
      spinnerFrequencyModulate: input.data.skin.ini.general.spinnerFrequencyModulate,
    });
  }

  /**
   * The hit sounds of beatmap time `time` (`part` `fail`: the failsound): those of the game sound
   * clip that plays it. Null where the clip's player is not made yet, and where there is no
   * project: the playback's own is heard.
   */
  at(time: number, part: 'play' | 'fail'): ChosenHitSounds | null {
    const timeline = this.input.timeline();
    if (timeline === null) return null;
    // Asked for every frame (the loops follow what is tracked), so nothing is made while the clip is the same.
    const clip = gameSoundClipAt(this.mixed(timeline), time, part);
    const key =
      clip === null
        ? this.keyFor(this.input.skinId, false)
        : this.keyFor(clip.skinId ?? this.input.skinId, clip.ignoreBeatmapHitsounds);
    return this.made.get(key) ?? null;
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

  /** The game sound clips of `timeline` that are mixed, worked out once for each version of it. */
  private mixed(timeline: Readonly<EditTimeline>): readonly GameplayAudioClip[] {
    if (this.mixedOf?.timeline !== timeline) {
      this.mixedOf = {
        timeline,
        clips: skinEnvironmentsOf(timeline, currentStyles()).soundClips,
      };
    }
    return this.mixedOf.clips;
  }

  /**
   * Makes the players of the game sound clips of the project that are not made yet; resolves when
   * they are made (or could not be). Called when the playback loads and whenever the project
   * changes.
   */
  async follow(): Promise<void> {
    const timeline = this.input.timeline();
    if (timeline === null || this.disposed) return;
    // The clips are the ones the count has (`soundClips`: a muted track's are not mixed, so they
    // are not loaded), and the skin each plays is the one `skinEnvironmentsOf` gives it.
    const { of: environmentOf, soundClips } = skinEnvironmentsOf(timeline, currentStyles());
    const wanted = new Map<string, { skinId: string; ignore: boolean }>();
    for (const clip of soundClips) {
      const skinId = environmentOf(clip)?.skinId ?? this.input.skinId;
      wanted.set(this.keyFor(skinId, clip.ignoreBeatmapHitsounds), {
        skinId,
        ignore: clip.ignoreBeatmapHitsounds,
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
