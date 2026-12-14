/**
 * What event a trigger group of a storyboard waits for, by its name, and which hit sounds a
 * `HitSound…` group matches. The rules are those of osu!lazer's `StoryboardTriggerController`
 * (MIT license; see THIRD_PARTY_NOTICES.md), which `Passing` and `Failing` and `HitObjectHit`
 * follow by exact name and the hit sound triggers by a case-insensitive pattern.
 */

/** One sample of the sound a hit object plays, as osu!lazer names it. */
export interface PlayedSample {
  /** `hitnormal`, `hitwhistle`, `hitfinish`, `hitclap`, `slidertick` or `spinnerbonus`. */
  readonly name: string;
  /** `normal`, `soft` or `drum`. */
  readonly bank: string;
  /** The custom sample number when it is 2 or more, as written; null otherwise. */
  readonly suffix: string | null;
}

/** A hit sound trigger: what its name asks of the samples of a sound (null: no filter). */
export interface HitSoundTrigger {
  readonly normalBank: string | null;
  readonly additionBank: string | null;
  readonly additionName: string | null;
  readonly suffix: string | null;
}

export type TriggerEvent =
  | { readonly kind: 'passing' }
  | { readonly kind: 'failing' }
  | { readonly kind: 'hit' }
  | { readonly kind: 'sound'; readonly sound: HitSoundTrigger };

const PREFIX = 'HitSound';

const PATTERN = new RegExp(
  `^${PREFIX}(?<bank1>All|Normal|Soft|Drum)?(?<bank2>All|Normal|Soft|Drum)?(?<name>Whistle|Clap|Finish)?(?<suffix>[0-9]+)?$`,
  'i',
);

const BANKS: Readonly<Record<string, string>> = { normal: 'normal', soft: 'soft', drum: 'drum' };
const ADDITIONS: Readonly<Record<string, string>> = {
  whistle: 'hitwhistle',
  clap: 'hitclap',
  finish: 'hitfinish',
};

/** `All` and a missing bank mean no filter. */
function bankOf(name: string | undefined): string | null {
  return name === undefined ? null : (BANKS[name.toLowerCase()] ?? null);
}

/**
 * The event the trigger named `name` waits for; null for a name that is none (the group never
 * fires). `Passing`, `Failing` and `HitObjectHit` are matched exactly, the hit sounds by
 * `HitSound` (any case) with up to two banks, one addition and a number after it.
 */
export function triggerEventOf(name: string): TriggerEvent | null {
  if (name === 'Passing') return { kind: 'passing' };
  if (name === 'Failing') return { kind: 'failing' };
  if (name === 'HitObjectHit') return { kind: 'hit' };
  const match = PATTERN.exec(name);
  if (match === null) return null;
  const { bank1, bank2, name: addition, suffix } = match.groups!;
  // A single bank in front of an addition is the addition's bank, as in osu!stable.
  const bank1IsAddition = bank1 !== undefined && bank2 === undefined && addition !== undefined;
  const first = bankOf(bank1);
  const second = bankOf(bank2);
  return {
    kind: 'sound',
    sound: {
      normalBank: bank1IsAddition ? second : first,
      additionBank: bank1IsAddition ? first : second,
      additionName: addition === undefined ? null : ADDITIONS[addition.toLowerCase()]!,
      suffix: suffix ?? null,
    },
  };
}

/**
 * Whether a sound made of `samples` is the one `trigger` waits for: every normal sample is in the
 * normal bank asked for, the addition asked for is among the others, at least one of them is in
 * the addition bank asked for, and with a number asked for every sample has it.
 */
export function soundMatches(trigger: HitSoundTrigger, samples: readonly PlayedSample[]): boolean {
  let foundAddition = trigger.additionName === null;
  let additionBankCorrect = trigger.additionBank === null;
  const suffix = trigger.suffix?.toLowerCase() ?? null;
  for (const sample of samples) {
    if (sample.name === 'hitnormal') {
      if (trigger.normalBank !== null && sample.bank !== trigger.normalBank) return false;
    } else {
      if (trigger.additionName !== null && sample.name === trigger.additionName) {
        foundAddition = true;
      }
      if (trigger.additionBank !== null && sample.bank === trigger.additionBank) {
        additionBankCorrect = true;
      }
    }
    if (suffix !== null && sample.suffix?.toLowerCase() !== suffix) return false;
  }
  return foundAddition && additionBankCorrect;
}
