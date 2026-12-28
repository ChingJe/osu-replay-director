// The own row of a leaderboard when the last miss of a failed play changes its rank: the place,
// the window and the pp all come to their last values, as a board drawn later has them.
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { following, START, TIME, windowRows } from './set-pack-draw.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { paramsOf } from './set-pack-states.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

/** Long after every glide of the last miss, which is at `TIME`. */
const LATER = TIME + 2000;

const followed = following(40, 30);
const rows = (followed.values!['leaderboard.rows'] as unknown as Record<string, unknown>[]).map(
  (row) => (row.live === true ? { ...row, pp: 612 } : row),
);
const state = { ...followed, params: { ...followed.params, rows: 7 } };

/** The rows of the window at `time`, the glides being at `glideTime`. */
function drawn(set: string, time: number, glideTime?: number): readonly FrameNode[] {
  const manifest = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === `builtin:leaderboard.${set}`,
  )!.manifest;
  // The miss takes the play from the 28th place to the 31st.
  const places = new PlaceTimeline([
    { time: START, place: 27, known: true },
    { time: TIME, place: 30, known: true },
  ]);
  const pp = { initial: 0, times: [0, TIME], values: [622, 612] };
  const nodes = frameOf(manifest, {
    values: {
      ...followed.values,
      'leaderboard.rows': rows as unknown as Value,
      pp: 612,
      time,
      beatmapTime: time,
    },
    params: paramsOf(manifest, CLASSIC_THEME, state),
    theme: themeValues(CLASSIC_THEME),
    time,
    ...(glideTime === undefined ? {} : { glideTime }),
    play: new PackPlayData(
      1,
      new Map(),
      new Map([['pp', pp]]),
      TIME,
      new Map(),
      new Map(),
      () => places,
    ),
  });
  return windowRows(nodes);
}

function texts(nodes: readonly FrameNode[]): string[] {
  return nodes.flatMap((node) => {
    if (node.type === 'group') return texts(node.children);
    return node.type === 'text' ? [(node as TextFrame).text] : [];
  });
}

describe.each(['classic', 'arc', 'block', 'hairline', 'arcade'])(
  'the %s leaderboard after a fail',
  (set) => {
    it('has the place, the window and the pp of the last miss once the glide is over', () => {
      const settled = drawn(set, TIME, LATER);
      expect(settled).toEqual(drawn(set, LATER));
      expect(settled).not.toEqual(drawn(set, TIME));
      const own = settled.map((row) => texts([row]).join(' ')).filter((row) => /\b612/u.test(row));
      expect(own).toHaveLength(1);
      expect(own[0]).toMatch(/^#?31\b/u);
    });
  },
);
