/**
 * The list of text box problems the built-in styles are known to have and are let pass, in the
 * form both layers of the look checks use: the unit tests (fixed-width and pessimistic text
 * measuring) and the end-to-end checks (the renderer's real fonts). An entry is one pack and says
 * where it applies: with which measurer, in which tier of states and, for the real fonts, on
 * which platform. Every place an entry names must still find the problem, or the entry is
 * stale and the check fails: fixing a problem deletes its entry, and the lists only ever get
 * shorter.
 */
import type { TextRule, TextReport, Violation } from './frame-text-boxes.ts';

/**
 * What measured the texts: the two test measurers of the unit tests, the measurer that knows the
 * shipped fonts' widths, or the renderer's fonts.
 */
export type MeasurerName = 'fixed-width' | 'pessimistic' | 'font-widths' | 'real-font';
/** Whether a state is one of the extreme data set or an ordinary one. */
export type Tier = 'ordinary' | 'extreme';

export interface Allowed {
  /** A pack's id. */
  readonly pack: string;
  readonly rule: TextRule;
  /** The id of the text the rule is about, and of the other text for a pair (either order). */
  readonly a: string;
  readonly b?: string;
  readonly measurers: readonly MeasurerName[];
  readonly tiers: readonly Tier[];
  /**
   * The platforms the problem is found on, for a problem that depends on the fonts of the system
   * (the real-font entries; the others hold everywhere). Everywhere when left out.
   */
  readonly platforms?: readonly NodeJS.Platform[];
  /**
   * The cases (the state's name, or the category of a case made from real data) the problem is
   * found in; every case when left out. For a list of problems found in many cases, each of which
   * has its own.
   */
  readonly where?: readonly string[];
  readonly reason: string;
}

/** One frame checked: where it is from, and what the checker says. */
export interface Checked {
  readonly pack: string;
  readonly where: string;
  readonly measurer: MeasurerName;
  readonly tier: Tier;
  /** The platform the frame was drawn on, for the checks whose fonts are the system's. */
  readonly platform?: NodeJS.Platform;
  readonly report: TextReport;
}

/** The entries of one family of packs, one per look: `builtin:results` and `['arc', 'block']` are two packs. */
export function allow(
  family: string,
  looks: readonly string[],
  entry: Omit<Allowed, 'pack'>,
): Allowed[] {
  return looks.map((look) => ({ ...entry, pack: `${family}.${look}` }));
}

/** Whether `entry` lets `violation` pass, found in a frame of `pack` measured and tiered as given. */
function allows(entry: Allowed, found: Checked, violation: Violation): boolean {
  if (entry.pack !== found.pack || entry.rule !== violation.rule) return false;
  if (entry.where !== undefined && !entry.where.includes(found.where)) return false;
  if (!entry.measurers.includes(found.measurer) || !entry.tiers.includes(found.tier)) return false;
  if (
    entry.platforms !== undefined &&
    found.platform !== undefined &&
    !entry.platforms.includes(found.platform)
  )
    return false;
  if (entry.b === undefined) return violation.b === null && violation.a === entry.a;
  return (
    violation.b !== null &&
    ((violation.a === entry.a && violation.b === entry.b) ||
      (violation.a === entry.b && violation.b === entry.a))
  );
}

/**
 * The violations of `checked` that no entry of `allowed` lets pass, one line each. A line is an
 * entry that would let the violation pass, to be pasted into the list (its `reason` to be
 * written), and after it, as a comment, where the violation was found and the numbers. With
 * `byCase` the entry names the case it was found in (`where`).
 */
export function unlisted(
  checked: readonly Checked[],
  allowed: readonly Allowed[],
  byCase = false,
): string[] {
  return checked.flatMap((found) =>
    found.report.violations
      .filter((violation) => !allowed.some((entry) => allows(entry, found, violation)))
      .map((violation) => {
        const parts = [
          `pack: '${found.pack}'`,
          `rule: '${violation.rule}'`,
          `a: '${violation.a}'`,
          ...(violation.b === null ? [] : [`b: '${violation.b}'`]),
          `measurers: ['${found.measurer}']`,
          `tiers: ['${found.tier}']`,
          ...(found.platform === undefined ? [] : [`platforms: ['${found.platform}']`]),
        ];
        if (byCase) parts.splice(1, 0, `where: ['${found.where}']`);
        return `{ ${parts.join(', ')} }, // ${found.where}: ${violation.detail}`;
      }),
  );
}

/**
 * The places `allowed` names where the problem is not found any more, one line each: an entry
 * for a measurer and a tier that no frame has the violation in. An entry that is for other
 * platforms than `platform` is not looked at.
 */
export function staleEntries(
  checked: readonly Checked[],
  allowed: readonly Allowed[],
  platform: NodeJS.Platform,
): string[] {
  const stale: string[] = [];
  for (const entry of allowed) {
    if (entry.platforms !== undefined && !entry.platforms.includes(platform)) continue;
    // An entry for named cases must find its problem in each of them.
    for (const where of entry.where ?? [undefined]) {
      for (const measurer of entry.measurers) {
        for (const tier of entry.tiers) {
          const matches = checked.some(
            (found) =>
              found.measurer === measurer &&
              found.tier === tier &&
              (where === undefined || found.where === where) &&
              found.report.violations.some((violation) => allows(entry, found, violation)),
          );
          if (!matches) {
            stale.push(
              `${entry.pack} | ${measurer} ${tier} | ${entry.rule} | ${entry.a} | ${entry.b ?? ''}${where === undefined ? '' : ` | ${where}`}`,
            );
          }
        }
      }
    }
  }
  return stale;
}

const TIERS: readonly Tier[] = ['ordinary', 'extreme'];
/** The platforms the checks run on. */
const PLATFORMS: readonly NodeJS.Platform[] = ['linux', 'win32'];

/**
 * What is wrong with the shape of the entries of `allowed`, one line each: the reason is not
 * written out, the pack names a family, the measurers, tiers or platforms are none or are not
 * among those allowed (`measurers` are the ones the list's layer measures with).
 */
export function shapeProblems(
  allowed: readonly Allowed[],
  measurers: readonly MeasurerName[],
): string[] {
  const problems: string[] = [];
  for (const entry of allowed) {
    const name = `${entry.pack} | ${entry.rule} | ${entry.a} | ${entry.b ?? ''}`;
    if (entry.reason.length <= 20) problems.push(`${name}: the reason is too short`);
    if (entry.pack.includes('*')) problems.push(`${name}: the pack is a pattern`);
    if (entry.measurers.length === 0) problems.push(`${name}: no measurer`);
    if (entry.tiers.length === 0) problems.push(`${name}: no tier`);
    for (const measurer of entry.measurers) {
      if (!measurers.includes(measurer)) problems.push(`${name}: unknown measurer ${measurer}`);
    }
    for (const tier of entry.tiers) {
      if (!TIERS.includes(tier)) problems.push(`${name}: unknown tier ${tier}`);
    }
    if (entry.platforms?.length === 0) problems.push(`${name}: no platform`);
    for (const platform of entry.platforms ?? []) {
      if (!PLATFORMS.includes(platform)) problems.push(`${name}: unknown platform ${platform}`);
    }
  }
  return problems;
}

/** For the second ink's copy of a letter, which is drawn under the letter on purpose. */
export const OVERPRINT =
  'The grade is printed twice, the second ink under the accent, a few pixels right and below it, so that the two letters overlap by design: the overprint is the look.';
