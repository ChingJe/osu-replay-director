/**
 * What the preview knows of the loudness of the mix, and what it does about it: the measure of the
 * mix as it is (or the project file's, until that is known), the guess made of the song, the gain
 * the sound is brought to the target with, and which measure is being got ready or made. It is
 * only state and the effects it asks for (`TrackerEffects`): the work of decoding, planning and
 * mixing is `PreviewMix`'s, and calls it step by step, so the order of the steps (and the
 * interleavings of the answers that come between them) is tested without any of that work.
 *
 * - A **claim** is a project (a time line, a layout and the files the library lacks) that is to be
 *   measured, unless it is the one measured already. The target is no part of it: a new target is
 *   `targetChanged`, which needs no measure.
 * - The **key** of the mix comes later (`keyed`): a measure kept for the key is used at once; one
 *   under way for it goes on; else the plan is got ready (`preparing`) and then given to the worker
 *   (`sent`), which is when the measure is under way and gets the id its answer carries.
 * - An **answer** is kept only under the key of the request it answers, and counts for the mix as
 *   it is now only when that is the key of the mix as it is now.
 */

import { normalizationGain } from '../../export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';
import { measuredReading } from './loudness-status.ts';
import type { LoudnessReading } from './loudness-status.ts';
import type { LoudnessMemory } from './loudness-memory.ts';

/**
 * How far below the gain a guess gives the sound plays while the whole mix is still being
 * measured, dB (the song's loudness; the project file's measure of the mix as it was). The guess
 * is of the song alone, at full volume: the mix it is for has the hit sounds and effects on top
 * of the song, and faders, stems and clip gains that the guess does not know, so it is wrong by
 * whatever they add, and a mix measured against it came out up to ten decibels louder than the
 * guess took it to be. Starting too quiet is a smaller fault than starting too loud (the sound
 * comes up to the measure within a ramp, and nothing clips), so the guess is not trusted further
 * than this.
 */
export const ESTIMATE_MARGIN_DB = 10;
/** `ESTIMATE_MARGIN_DB` as the gain the guess's own is multiplied by. */
const ESTIMATE_MARGIN_GAIN = 10 ** (-ESTIMATE_MARGIN_DB / 20);

/** What the tracker asks of the world. */
export interface TrackerEffects {
  /**
   * The sound of the project `mix` is multiplied by `gain` (null: all sound, now); `measured`:
   * whether the gain is of a measure of that project (else it is a guess, or the measure of an
   * earlier project, and the sound takes it only up to the gain it has); `normalizing`: whether
   * the mix is normalised at all.
   */
  setGain(gain: number, normalizing: boolean, mix: number | null, measured: boolean): void;
  /** The worker stops measuring. */
  cancelMeasure(): void;
  show(reading: LoudnessReading): void;
}

/** A project to measure: what makes it another one than the last that was measured. */
export interface Claim {
  /** The number the page names the project by (`FeedStart.mix`): its gain is for its sound. */
  readonly mix: number;
  readonly timeline: unknown;
  /** The hashes of the files the library lacks (as one text). */
  readonly offline: string;
}

/** The project as it is now, for `gainKnown`: a claim's fields, and whether the mix has sounds of media files. */
export interface ProjectNow extends Pick<Claim, 'timeline'> {
  readonly offline: ReadonlySet<string>;
  readonly media: boolean;
}

/** What to do for a mix whose key is known (`keyed`). */
export type Keyed = 'known' | 'going' | 'send';

/** Whether `claim` was made for `project`. */
function sameProject(
  claim: Claim,
  project: { timeline: unknown; offline: ReadonlySet<string> },
): boolean {
  return (
    claim.timeline === project.timeline && claim.offline === JSON.stringify([...project.offline])
  );
}

export class LoudnessTracker {
  private readonly effects: TrackerEffects;
  private readonly memory: LoudnessMemory;
  private readonly target: () => number | null;
  private readonly now: (() => ProjectNow) | undefined;
  /** The last claim, to tell when a project is the same as it. */
  private latest: Claim | null = null;
  /** The measure of the mix as it is (or the project file's, until that is known), and the guess from the song. */
  private known: LoudnessMeasurement | null;
  /**
   * Whether `known` is the project file's measure and no measure of the mix as it is has taken
   * its place: the file holds the measure of the mix as it was when it was last measured, which
   * is not this mix when it was edited since (or its measure never finished, as it may not in a
   * long project), and the key that would tell is worked out only after the song is read.
   */
  private unverified: boolean;
  private estimated: LoudnessMeasurement | null = null;
  /** The key of the mix as it is now (once worked out), and of the one whose plan is being got ready. */
  private current: string | null = null;
  private preparing: string | null = null;
  /** The claim that got each mix ready: if it fails, the one that waits for it is let go. */
  private readonly preparedBy = new WeakMap<Claim, string>();
  /** The measure the worker was given: its id, and the key of the mix it was made for. */
  private inFlight: { readonly id: number; readonly key: string } | null = null;
  private progressNow: number | null = null;
  /** Whether a measure is being prepared or made (from the claim of a project to its answer). */
  private busy = false;
  /** The next measure ignores the cache ("Analyze now"). */
  private fresh = false;
  /** The loudness of the project could not be found, and nothing better than not normalising is to be had. */
  private gaveUp = false;
  /** The mix worker failed: for good, unlike `gaveUp`, which the next project is tried again after. */
  private lost = false;
  /** The claim whose mix `keyed` last named, and the claim whose mix is measured (the cache's, or the worker's answer). */
  private currentClaim: Claim | null = null;
  private measuredFor: Claim | null = null;
  /** The gain the sound was last told. */
  private told = 1;
  private toldNormalizing = true;
  /** The project numbered last (`mixOf`), and how many were numbered. */
  private numbered: { timeline: unknown; offline: string; mix: number } | null = null;
  private mixes = 0;
  /** The project the gain was told for and whether it was measured for it. */
  private toldFor: { mix: number | null; measured: boolean } | null = null;
  private disposed = false;

  /**
   * `now` tells the project as it is, so that a mix with sounds of media files is waited for until
   * it is measured (see `gainKnown`); without it no mix has any.
   */
  constructor(
    effects: TrackerEffects,
    memory: LoudnessMemory,
    target: () => number | null,
    now?: () => ProjectNow,
  ) {
    this.effects = effects;
    this.memory = memory;
    this.target = target;
    this.now = now;
    // A measure of a mix of this session is the basis the sound was last at: it is not gone back
    // from to the file's, which is older. The file's is trusted less (`unverified`).
    this.known = memory.applied ?? memory.provisional;
    this.unverified = memory.applied === null && this.known !== null;
  }

  /** What the tracker asks for is no more wanted: the host that made it was replaced. */
  dispose(): void {
    this.disposed = true;
  }

  /** The loudness normalisation's gain the sound was last told (1: none). */
  get gain(): number {
    return this.told;
  }

  /**
   * Whether the gain the sound is played with is known: the mix is not normalised, or the loudness
   * could not be found at all, or there is a measure to take it from (the project file's, a
   * measure of the mix or the guess made of the song). Before that the sound would play as it is,
   * and be brought down when the guess arrives. The guess and the file's measure are of the song
   * and of the mix as it was: they stand for a mix whose sounds are the song and the play's, but
   * not for one with sounds of media files, which is waited for until it is measured as it is.
   */
  get gainKnown(): boolean {
    if (this.target() === null || this.gaveUp || this.lost) return true;
    const now = this.now?.();
    if (now?.media === true) {
      const last = this.latest;
      return last !== null && this.measuredFor === last && sameProject(last, now);
    }
    return this.known !== null || this.estimated !== null;
  }

  /** Whether a measure of the mix as it is now is being got ready or made. */
  private underWay(): boolean {
    return (
      this.preparing !== null || (this.inFlight !== null && this.inFlight.key === this.current)
    );
  }

  /**
   * Takes the loudness target up now: the sound is brought to it from the measure of the mix (or,
   * until there is one, from the guess made of the song), and the mixer shows the gain.
   */
  targetChanged(): void {
    if (this.disposed) return;
    const target = this.target();
    if (target === null) {
      this.tell(1, false, null, true);
      this.effects.show({ state: 'none' });
      return;
    }
    const gain = this.basisGain(target);
    // The gain is for the sound of the project numbered last (a claim that was dropped, by
    // `analyze`, `stop` or a failure, leaves it so), as measured for it only when the measure is
    // of that project: the measure of an earlier one is a guess for this one. For all sound
    // (null) only before any project is known, when no sound can be heard yet.
    if (gain !== null) {
      this.tell(
        gain,
        true,
        this.numbered?.mix ?? null,
        this.measuredFor?.mix === this.numbered?.mix && this.measuredFor !== null,
      );
    }
    // A measure of a mix that is the same as one known is no news: the line says Measuring… for
    // a project that has nothing better to say, and for a measure that is under way.
    if (this.underWay() || (this.busy && this.known === null)) {
      this.effects.show({ state: 'measuring', progress: this.progressNow });
    } else if (this.known !== null) this.effects.show(measuredReading(this.known, target));
  }

  /**
   * The gain to play at while no measure of the mix as it is has come: the measure the sound was
   * last brought to the target with (this session's, or the file's), or else the song's guess
   * below its margin. The file's measure is of the mix as it was and may be of another, so with a
   * guess at hand the lower of the two gains is used; a measure made in this session is kept to
   * until the re-measure of an edit answers.
   */
  private basisGain(target: number): number | null {
    const guessed =
      this.estimated === null
        ? null
        : normalizationGain(this.estimated, target) * ESTIMATE_MARGIN_GAIN;
    if (this.known === null) return guessed;
    const known = normalizationGain(this.known, target);
    return this.unverified && guessed !== null ? Math.min(known, guessed) : known;
  }

  private tell(gain: number, normalizing: boolean, mix: number | null, measured: boolean): void {
    const same = this.toldFor;
    if (
      gain === this.told &&
      normalizing === this.toldNormalizing &&
      same?.mix === mix &&
      same.measured === measured
    ) {
      return;
    }
    this.told = gain;
    this.toldNormalizing = normalizing;
    this.toldFor = { mix, measured };
    this.effects.setGain(gain, normalizing, mix, measured);
  }

  /** The guess made of the song came. */
  estimate(measure: LoudnessMeasurement): void {
    this.estimated = measure;
    if (this.known === null || this.unverified) this.targetChanged();
  }

  /** The mix worker failed: nothing will say the loudness, so the sound is not waited for. */
  workerLost(): void {
    if (this.disposed) return;
    this.lost = true;
    this.busy = false;
    this.preparing = null;
    this.progressNow = null;
    this.effects.show({ state: 'failed' });
  }

  /** How far the measure under way is. */
  progress(fraction: number): void {
    if (this.disposed || !this.underWay()) return;
    // Told to the percent: the worker reports every second of sound.
    if (
      this.progressNow !== null &&
      Math.floor(fraction * 100) === Math.floor(this.progressNow * 100)
    ) {
      return;
    }
    this.progressNow = fraction;
    this.effects.show({ state: 'measuring', progress: fraction });
  }

  // ---- A project to measure ---------------------------------------------------------------

  /** "Analyze now": the next claim is a new one, and its measure ignores the cache. */
  analyze(): void {
    this.latest = null;
    this.fresh = true;
  }

  /**
   * The number the project is named by: the same while its time line and the files the library
   * lacks are the same, another when either changes. The sound mixed for a project carries it
   * (`FeedStart.mix`), and so does a gain told for it, so that a gain meets the sound it is for.
   * It does not change with `analyze`, `stop` or a failure: the project is the same.
   */
  mixOf(project: { timeline: unknown; offline: ReadonlySet<string> }): number {
    return this.numberOf(project.timeline, JSON.stringify([...project.offline]));
  }

  private numberOf(timeline: unknown, offline: string): number {
    const last = this.numbered;
    if (last !== null && last.timeline === timeline && last.offline === offline) return last.mix;
    this.numbered = { timeline, offline, mix: ++this.mixes };
    return this.mixes;
  }

  /**
   * Takes the project on, unless the loudness was measured for it already (null then). The claim
   * that is returned is the latest, until another is taken.
   */
  claim(project: { timeline: unknown; offline: ReadonlySet<string> }): Claim | null {
    const offline = JSON.stringify([...project.offline]);
    const mix = this.numberOf(project.timeline, offline);
    const last = this.latest;
    if (last !== null && sameProject(last, project)) {
      this.targetChanged();
      return null;
    }
    const mine = { mix, timeline: project.timeline, offline };
    this.latest = mine;
    this.busy = true;
    this.gaveUp = false;
    this.targetChanged();
    return mine;
  }

  /** Whether `claim` is the latest one, and the work for it goes on. */
  isLatest(claim: Claim): boolean {
    return this.latest === claim && !this.disposed;
  }

  /**
   * The key of the mix of `claim` is known. `known`: it was measured for this very sound before,
   * and the gain is that of its measure now. `going`: the measure of this key is on its way
   * already (got ready or made), whichever claim sends it. `send`: the plan is to be got ready.
   */
  keyed(claim: Claim, key: string): Keyed | null {
    if (!this.isLatest(claim)) return null;
    this.current = key;
    this.currentClaim = claim;
    const fresh = this.fresh;
    this.fresh = false;
    const cached = fresh ? undefined : this.memory.cache.get(key);
    if (cached !== undefined) {
      this.preparing = null;
      this.progressNow = null;
      this.giveUp();
      this.busy = false;
      this.known = cached;
      this.unverified = false;
      this.measuredFor = claim;
      this.memory.keep(key, cached);
      this.targetChanged();
      return 'known';
    }
    if (this.preparing === key || this.inFlight?.key === key) {
      // The mix wanted is on its way: another that was being got ready (an edit that was undone
      // before its plan was sent) is no longer wanted, and must not replace it in the worker.
      if (this.inFlight?.key === key) this.preparing = null;
      this.targetChanged();
      return 'going';
    }
    // The measure of another mix that is under way goes on until this one's plan is given to the
    // worker (which takes its place): it may still finish, and what it finds is kept for its mix.
    this.preparing = key;
    this.preparedBy.set(claim, key);
    this.progressNow = null;
    this.targetChanged();
    return 'send';
  }

  /** Whether the plan of the mix `key` is still to be given to the worker (nothing took its place). */
  wanted(key: string): boolean {
    return this.preparing === key && !this.disposed;
  }

  /** The plan of the mix `key` was given to the worker, as the measure `id`. */
  sent(key: string, id: number): void {
    this.preparing = null;
    this.inFlight = { id, key };
  }

  /** The work for `claim` failed: the same project is measured again by the next claim. */
  failed(claim: Claim): void {
    // A claim that was taken over still prepared its mix, and nothing else will now send it.
    if (this.latest !== claim) {
      if (this.preparing !== null && this.preparing === this.preparedBy.get(claim)) {
        this.preparing = null;
        this.busy = false;
        this.gaveUp = true;
        this.effects.show({ state: 'failed' });
        this.latest = null;
      }
      return;
    }
    this.latest = null;
    this.preparing = null;
    this.busy = false;
    this.gaveUp = true;
    this.effects.show({ state: 'failed' });
  }

  /** The worker's answer to the measure `id` (null: it could not be made). */
  answer(result: LoudnessMeasurement | null, id: number): void {
    const asked = this.inFlight;
    if (this.disposed || asked === null || asked.id !== id) return;
    this.inFlight = null;
    const now = asked.key === this.current;
    if (result !== null) {
      this.memory.cache.set(asked.key, result);
      if (now) this.memory.keep(asked.key, result);
    }
    // The answer is of a mix that is not the one now: it is kept for the day it is, and no more.
    if (!now) return;
    this.progressNow = null;
    this.busy = false;
    if (result === null) {
      this.gaveUp = true;
      this.effects.show({ state: 'failed' });
      return;
    }
    this.known = result;
    this.unverified = false;
    this.measuredFor = this.currentClaim;
    this.targetChanged();
  }

  /** The mix is not normalised: nothing is measured, and a measure being prepared or made is given up. */
  stop(): void {
    const wasBusy = this.busy;
    this.busy = false;
    this.targetChanged();
    if (!wasBusy) return;
    // Turned on again, the project is measured again: it is not the one measured.
    this.latest = null;
    this.preparing = null;
    this.progressNow = null;
    this.giveUp();
  }

  /** Tells the worker to stop measuring, if it is. */
  private giveUp(): void {
    if (this.inFlight === null) return;
    this.inFlight = null;
    if (!this.disposed) this.effects.cancelMeasure();
  }
}
