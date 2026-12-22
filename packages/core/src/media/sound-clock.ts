/**
 * Which of the times that a file gives the packets of a sound are followed. The packets' own
 * lengths say how much sound there is before each one; how late a packet is on that is its time
 * less that sound. In an ordinary file all packets are as late as the first. After a hole, or
 * where a clip that overlaps the one before begins, the packets are later or earlier from there
 * on, together. One that is late or early on its own has a wrong time, and so have those that a
 * muxer pushed on after it, each a little later than the one before, to make the times rise.
 *
 * So a time is followed when the packets after it bear it out. What is followed is always how
 * late the packets are, never the step from one to the next: errors do not add up.
 */

/**
 * How far the count of the samples may be from the times of the file before the times are
 * followed, ms: a recorder's times shake by a few milliseconds around the sound it saved without
 * a break, and following each would put a click there. A sound this much off its picture is not
 * noticed, and a single lost packet of AAC, MP3 or Opus (20 ms and more) is.
 */
const SLACK_MS = 10;

/** The packets that a time needs behind it, its own among them: two wrong times in a row are not followed. */
const LEAST_PACKETS = 3;

/** The packets on either side of one that tell how much the times shake there. */
const AROUND = 32;

/** The most the times are taken to shake, ms; beyond it they are wrong. */
const MOST_SHAKE_MS = 25;

/** Times that run back by more than this are those of a stream that began again, ms; by less, those of clips that overlap. */
const BEGAN_AGAIN_MS = 1000;

export interface PacketTimes {
  /** When each packet plays by the file, in samples, from any origin. */
  times: ArrayLike<number>;
  /** The samples given before each packet, and at the end those of all. */
  given: Float64Array;
  /** The first packet that gives samples. */
  first: number;
  sampleRate: number;
  /** The step of the file's clock, in samples. */
  tick: number;
}

export interface FollowedTimes {
  /** How many samples after the time of its packet the first sample plays: 0 when that time is right. */
  later: number;
  /** From which packets on the sound is how many samples later than its packets one after the other. */
  shifts: { packet: number; shift: number }[];
}

/** What the times of the packets `sound` say of where its samples are. */
export function followTimes(sound: PacketTimes): FollowedTimes {
  const { times, given, first, sampleRate, tick } = sound;
  const ms = sampleRate / 1000;
  const clock = new PacketClock(sound, SLACK_MS * ms + tick, MOST_SHAKE_MS * ms);
  if (clock.packets.length === 0) return { later: 0, shifts: [] };
  // How late the packets are, and how late those are that play one after the other from the start.
  const start = clock.firstLate();
  let now = { late: start, origin: start };
  let before = now;
  const shifts: FollowedTimes['shifts'] = [];
  for (const [k, packet] of clock.packets.entries()) {
    const late = clock.follow(k, now.late);
    if (late === null) continue;
    let { origin } = now;
    if (clock.agree(k, late, before.late)) {
      // Back on the clock left last: the times since were wrong.
      origin = before.origin;
    } else if (
      now.late - late > BEGAN_AGAIN_MS * ms &&
      clock.recent(k) - (given[packet]! + late) > BEGAN_AGAIN_MS * ms
    ) {
      // The times of a stream that began again say nothing of the sound before them. Both are
      // asked: two wrong times just before a hole or an overlap make the recent time wrong too.
      origin = late - (now.late - now.origin);
    }
    before = now;
    now = { late, origin };
    shifts.push({ packet, shift: Math.round(late - origin) });
  }
  return { later: start - times[first]!, shifts };
}

/** The packets with a time of their own, by how late each is. */
class PacketClock {
  readonly packets: number[] = [];
  private readonly late: number[] = [];
  private readonly sound: PacketTimes;
  private readonly slack: number;
  private readonly mostShake: number;

  constructor(sound: PacketTimes, slack: number, mostShake: number) {
    this.sound = sound;
    this.slack = slack;
    this.mostShake = mostShake;
    const { times, given, first } = sound;
    for (let i = first; i < times.length; i++) {
      // Packets of one time have no time of their own (frames in one Matroska block).
      if (i > first && times[i] === times[i - 1]) continue;
      this.packets.push(i);
      this.late.push(times[i]! - given[i]!);
    }
  }

  /** How late the first packets are: the first one, unless those after it say that its time is wrong. */
  firstLate(): number {
    const { late } = this;
    for (let k = 0; k < late.length; k++) {
      const allowed = this.allowed(k);
      if (k >= LEAST_PACKETS && !this.pushedOn(k, allowed)) break;
      const settled = this.settled(k, allowed);
      if (this.borneOut(k, settled, allowed, null)) return settled;
    }
    return late[0]!;
  }

  /** How late the sound is from the packet `k` on when that is something else than `now`, else null. */
  follow(k: number, now: number): number | null {
    const own = this.late[k]!;
    if (Math.abs(own - now) <= this.slack) return null;
    const allowed = this.allowed(k);
    if (Math.abs(own - now) <= allowed) return null;
    const late = this.settled(k, allowed);
    if (Math.abs(late - now) <= allowed || nearer(own, now, late)) return null;
    return this.borneOut(k, late, allowed, now) ? late : null;
  }

  /** Whether `a` and `b` are as late as each other, as far as the times around the packet `k` tell. */
  agree(k: number, a: number, b: number): boolean {
    return Math.abs(a - b) <= this.allowed(k);
  }

  /** The time just before the packet `k`: the middle one of the last three, as one of them may be wrong. */
  recent(k: number): number {
    const last = this.packets.slice(Math.max(0, k - 3), k).map((i) => this.sound.times[i]!);
    return last.length === 0 ? -Infinity : median(last);
  }

  /**
   * Whether most packets from `k` on are `late`, and few still as late as those before it (`now`;
   * null for the first). A hole puts all sound after it later, more holes among it or not, so for
   * one those that are later still count as well. They have to hold more sound than the wrong
   * times that a muxer made rise can, which are soon out of what is `allowed`.
   */
  private borneOut(k: number, late: number, allowed: number, now: number | null): boolean {
    const { given } = this.sound;
    const { packets } = this;
    const hole = now === null || late > now;
    let looked = 0;
    let agreed = 0;
    let against = 0;
    let sound = 0;
    for (let j = k; j < packets.length; j++) {
      const from = given[packets[j]!]!;
      if (looked >= 2 * LEAST_PACKETS - 1 && from - given[packets[k]!]! >= 8 * allowed) break;
      looked++;
      const other = this.late[j]!;
      if (now !== null && nearer(other, now, late)) {
        against++;
        continue;
      }
      if (j > k && this.pushedOn(j, allowed)) continue;
      if (other < late - allowed || (other > late + allowed && !hole)) continue;
      agreed++;
      sound += given[packets[j + 1] ?? given.length - 1]! - from;
    }
    if (against * 4 > looked) return false;
    return agreed >= LEAST_PACKETS && agreed * 2 > looked && sound >= 4 * allowed;
  }

  /** Whether the packet `j` is earlier than the one before by much of that one's length, as those are that a muxer made rise. */
  private pushedOn(j: number, allowed: number): boolean {
    const { given, tick } = this.sound;
    const length = given[this.packets[j]!]! - given[this.packets[j - 1]!]!;
    const drift = Math.max(tick, length / 4) + allowed - this.slack;
    return this.late[j - 1]! - this.late[j]! > drift;
  }

  /** How far apart times around the packet `k` may be that say the same. */
  private allowed(k: number): number {
    return this.slack + 2 * this.shake(k);
  }

  /** How late the packets from `k` on are: as late as it is, or in the middle of those that shake around it. */
  private settled(k: number, allowed: number): number {
    let late = this.late[k]!;
    if (allowed === this.slack) return late;
    const next = this.late.slice(k, k + 2 * AROUND);
    // Twice, as it may itself be at the edge of what they shake.
    for (let i = 0; i < 2; i++) {
      late = median(next.filter((other) => Math.abs(other - late) <= allowed));
    }
    return late;
  }

  /** How much the times shake before or after the packet `k`, whichever is more: 0 when they do not go both ways. */
  private shake(k: number): number {
    const { tick } = this.sound;
    let most = 0;
    for (const from of [k - AROUND + 1, k + 1]) {
      const steps: number[] = [];
      let up = 0;
      let down = 0;
      for (let j = Math.max(1, from); j < Math.min(this.late.length, from + AROUND); j++) {
        const step = this.late[j]! - this.late[j - 1]!;
        if (step > tick) up++;
        else if (step < -tick) down++;
        steps.push(Math.abs(step));
      }
      if (Math.min(up, down) >= LEAST_PACKETS) most = Math.max(most, median(steps) - tick);
    }
    return Math.min(most, this.mostShake);
  }
}

/** Whether `value` is at least as near to `a` as to `b`. */
function nearer(value: number, a: number, b: number): boolean {
  return Math.abs(value - a) <= Math.abs(value - b);
}

function median(values: number[]): number {
  const sorted = values.sort((a, b) => a - b);
  return sorted[(sorted.length - 1) >> 1]!;
}
