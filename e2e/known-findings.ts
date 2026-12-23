// What `--style-preview` lists of the texts in the built-in styles and looks, and how a list is compared.

/**
 * A finding without its numbers: the style, the state, the rule and the names of the nodes. The
 * measures differ by tenths of a pixel from one system's fonts to the next, so they are not
 * compared.
 */
export const withoutNumbers = (findings: readonly string[]): string[] =>
  findings.map((finding) => finding.replace(/-?\d+\.\d+/g, '#'));

/** The grade of the play each state draws. */
const grade = (state: string): string =>
  state === 'failed' ? 'F' : state === 'long-caption' ? 'A' : 'S';

/** The states of the results card that draw the grade, and those of the thumbnail. */
const RESULTS_GRADED = [
  'ordinary',
  'no-data',
  'long-names',
  'big-numbers',
  'cjk-names',
  'heavy-mods',
  'failed',
];
const THUMBNAIL_GRADED = [
  'ordinary',
  'long-names',
  'big-numbers',
  'cjk-names',
  'heavy-mods',
  'long-caption',
  'failed',
];

/**
 * What the rule finds in the built-in styles as they are today, kept here as data so that a new
 * one shows and a fixed one is taken off the list. The command lists them all. These stay: a name
 * is made smaller to fit and never cut, however small that is; the full-combo line of the classic
 * pp is under its box, as a higher box would move the styles in saved layouts; and the widest
 * possible name beside a score of ten digits touches it by a pixel or two.
 */
export const KNOWN_STYLE_FINDINGS: string[] = [
  'builtin:pp.classic, ordinary: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, combo-break: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, low-health: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, long-names: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, big-numbers: outside-pack: fc: "FC 1,300" [122.4, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:pp.classic, cjk-names: outside-pack: fc: "FC 1,477" [123.9, 40.0] to [188.0, 58.0] sticks out of 190x40 by 16.2',
  'builtin:leaderboard.avatar, long-names: same-row: grade and value: "S" and "9,996,999" overlap by 1.7 across',
  'builtin:playerInfo.arc-vertical, long-names: squashed: name: "WWWWWWWWWWWWWWW" [144.0, 32.5] to [535.0, 60.4] is shrunk to 0.53',
  'builtin:playerInfo.hairline-vertical, long-names: squashed: name: "WWWWWWWWWWWWWWW" [92.0, 33.0] to [426.0, 60.4] is shrunk to 0.48',
  'builtin:playerInfo.arcade-vertical, long-names: squashed: name: "WWWWWWWWWWWWWWW" [#, #] to [#, #] is shrunk to #',
  'builtin:playerInfo.riso-vertical, long-names: squashed: name: "WWWWWWWWWWWWWWW" [160.0, 41.0] to [408.0, 58.9] is shrunk to 0.37',
  'builtin:playerCard.arc, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1129.3, 304.2] is shrunk to 0.47',
  'builtin:playerCard.hairline, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 269.0] to [1052.5, 311.8] is shrunk to 0.43',
  'builtin:playerCard.arcade, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
  'builtin:playerCard.riso, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
  'builtin:playerCard.facet, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1075.3, 306.4] is shrunk to 0.52',
  'builtin:results.arcade, long-names: squashed: creator: "WWWWWWWWWWWWWWW" [689.2, 158.2] to [929.2, 175.7] is shrunk to 0.55',
  ...RESULTS_GRADED.map(
    (state) =>
      `builtin:results.riso, ${state}: same-row: grade-letter-ink and grade-letter: "${grade(state)}" and "${grade(state)}" overlap by 168.2 across`,
  ),
  'builtin:beatmapCard.arc-vertical, long-names: squashed: mapper: "WWWWWWWWWWWWWWW" [634.8, 1453.8] to [904.8, 1472.8] is shrunk to 0.48',
  'builtin:results.arc-vertical, long-names: squashed: player-name: "WWWWWWWWWWWWWWW" [260.0, 1428.4] to [650.0, 1456.3] is shrunk to 0.48',
  'builtin:results.block-vertical, long-names: squashed: player-name: "WWWWWWWWWWWWWWW" [#, #] to [#, #] is shrunk to #',
  'builtin:results.hairline-vertical, long-names: squashed: player-name: "WWWWWWWWWWWWWWW" [#, #] to [#, #] is shrunk to #',
  'builtin:beatmapCard.arcade-vertical, long-names: squashed: mapper: "WWWWWWWWWWWWWWW" [#, #] to [#, #] is shrunk to #',
  'builtin:results.arcade-vertical, long-names: squashed: player-name: "WWWWWWWWWWWWWWW" [#, #] to [#, #] is shrunk to #',
  'builtin:beatmapCard.riso-vertical, long-names: squashed: mapper: "WWWWWWWWWWWWWWW" [631.1, 1444.7] to [891.1, 1466.2] is shrunk to 0.52',
  ...RESULTS_GRADED.flatMap((state) => [
    ...(state === 'long-names'
      ? [
          'builtin:results.riso-vertical, long-names: squashed: player-name: "WWWWWWWWWWWWWWW" [288.0, 1408.4] to [636.0, 1434.0] is shrunk to 0.44',
        ]
      : []),
    `builtin:results.riso-vertical, ${state}: same-row: grade-letter-ink and grade-letter: "${grade(state)}" and "${grade(state)}" overlap by 242.0 across`,
  ]),
  'builtin:beatmapCard.facet-vertical, long-names: squashed: mapper: "WWWWWWWWWWWWWWW" [625.1, 1440.3] to [895.1, 1462.6] is shrunk to 0.54',
  'builtin:results.facet-vertical, long-names: squashed: player-name: "WWWWWWWWWWWWWWW" [274.0, 1408.3] to [640.0, 1438.2] is shrunk to 0.52',
  ...THUMBNAIL_GRADED.map(
    (state) =>
      `builtin:thumbnail.riso, ${state}: same-row: grade-ink and grade: "${grade(state)}" and "${grade(state)}" overlap by 203.0 across`,
  ),
];

/** The same for the built-in looks that are drawn from a folder, by name. */
export const KNOWN_LOOK_FINDINGS: Record<string, string[]> = {
  riso: [
    'cards/playerCard, long-names: squashed: name: "WWWWWWWWWWWWWWW" [526.0, 262.0] to [1133.1, 304.3] is shrunk to 0.47',
    ...RESULTS_GRADED.map(
      (state) =>
        `cards/results, ${state}: same-row: grade-letter-ink and grade-letter: "${grade(state)}" and "${grade(state)}" overlap by 168.2 across`,
    ),
    ...THUMBNAIL_GRADED.map(
      (state) =>
        `thumbnail, ${state}: same-row: grade-ink and grade: "${grade(state)}" and "${grade(state)}" overlap by 203.0 across`,
    ),
  ],
  showcase: [],
};

/** The findings in the output of `--style-preview --json`, a line each, as the lists above write them. */
export function printedFindings(output: string): string[] {
  const report = JSON.parse(output.trim().split('\n').pop()!) as {
    findings: { style: string; state: string; rule: string; text: string }[];
  };
  return report.findings.map(
    (finding) => `${finding.style}, ${finding.state}: ${finding.rule}: ${finding.text}`,
  );
}
