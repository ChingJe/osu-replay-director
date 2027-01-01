import { playIsDecided, playOf } from '@ord/core/edit';
import type { PerPlay, PlayFacts, PlayNumber, ReplayData, SideData } from '@ord/core/edit';
import type { HudSide, HudState } from '../../render/types.ts';
import type { CardSide } from '../../scenes/scene-view.ts';

/** A play where a clip shows it, and the beatmap time of its numbers. */
interface PlayShown {
  readonly state: Readonly<HudState>;
  readonly time: number;
  readonly glideTime: number | undefined;
}

/** What the clips read of the plays: a play as it stands where its playback is, or its result. */
export class PlaysShown {
  private readonly facts: PerPlay<PlayFacts>;
  private readonly results: PerPlay<Readonly<HudState>>;
  /** The state the playback `data` names drew at a video time; null for one that is not there. */
  private readonly drawn: (data: Readonly<ReplayData>, time: number) => Readonly<HudState> | null;

  constructor(
    { facts, results }: { facts: PerPlay<PlayFacts>; results: PerPlay<Readonly<HudState>> },
    drawn: (data: Readonly<ReplayData>, time: number) => Readonly<HudState> | null,
  ) {
    this.facts = facts;
    this.results = results;
    this.drawn = drawn;
  }

  /** What `data` shows of `play`. */
  of(
    data: Readonly<ReplayData | { kind: 'result' }>,
    play: PlayNumber,
    time: number,
  ): PlayShown | null {
    if (data.kind === 'result') {
      // A result has the last values: every glide is over.
      const state = this.results.of(play);
      return { state, time: this.facts.of(play).play.end, glideTime: Number.POSITIVE_INFINITY };
    }
    const state = this.drawn(data, time);
    return state && { state, time: data.time, glideTime: data.glideTime };
  }

  side(data: Readonly<SideData>, time: number): HudSide | null {
    const shown = this.of(data, playOf(data), time);
    return shown && { state: shown.state, glideTime: shown.glideTime ?? shown.time };
  }

  /**
   * What a card shows of `play` at `data`: null for the result itself, as the game recorded it,
   * which it is from the last judgement on; undefined where the playback is not there.
   */
  live(
    data: Readonly<ReplayData> | undefined,
    play: PlayNumber,
    time: number,
  ): Readonly<HudState> | null | undefined {
    if (data === undefined || playIsDecided(this.facts.of(play), data.time)) return null;
    return this.drawn(data, time) ?? undefined;
  }

  cardSide(data: Readonly<SideData>, time: number): CardSide | null {
    const play = playOf(data);
    const live = this.live(data.kind === 'replay' ? data : undefined, play, time);
    if (live === undefined) return null;
    const shown = this.side(live === null ? { ...data, kind: 'result' } : data, time);
    return shown && { play, live, shown };
  }
}
