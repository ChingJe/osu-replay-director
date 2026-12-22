/**
 * A strain graph keeps the points of its curves between frames: whatever changes on the way (the
 * size, an option, the theme, the play, the position), each frame of one that is drawn again and
 * again is the frame of one drawn for the first time.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { middle } from '../src/style-folders/hud-states.ts';
import type { StyleParam } from '../src/style-packs/types.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import type { OptionValues } from '../src/styles/option-schema.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { MEASURER, playData } from './style-pack-run-fixtures.ts';

const GRAPHS = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
  (manifest) => manifest.type === 'strainGraph',
);

interface Moment {
  readonly scale: number;
  readonly options: OptionValues;
  readonly theme: typeof CLASSIC_THEME;
  readonly strains: readonly Item[];
  readonly position: number;
}

const FIRST_PLAY = middle().strains as readonly Item[];
const OTHER_PLAY = FIRST_PLAY.map((item) => ({
  ...item,
  aim: item.speed!,
  speed: item.aim!,
  total: 1 - (item.total as number),
}));
const USUAL: Moment = {
  scale: 1,
  options: {},
  theme: CLASSIC_THEME,
  strains: FIRST_PLAY,
  position: 0.46,
};

function anotherValue(param: StyleParam): OptionValues[string] {
  switch (param.kind) {
    case 'boolean':
      return !param.default;
    case 'colour':
      return '#123456';
    case 'number':
      return param.default === param.max ? param.min : param.max;
    default:
      throw new Error(`Say what another value of a ${param.kind} parameter is.`);
  }
}

/** The usual moment, then one thing changed at a time, each followed by the usual moment again. */
function momentsFor(params: readonly StyleParam[]): (readonly [string, Moment])[] {
  const changes: (readonly [string, Partial<Moment>])[] = [
    ['larger', { scale: 1.37 }],
    ['smaller', { scale: 0.8 }],
    ['another theme', { theme: DIRECTOR_THEME }],
    ['another play', { strains: OTHER_PLAY }],
    ['the start', { position: 0 }],
    ['a little later', { position: 0.462 }],
    ['the end', { position: 1 }],
    ...params.map(
      (param) =>
        [`another ${param.key}`, { options: { [param.key]: anotherValue(param) } }] as const,
    ),
  ];
  return changes.flatMap(([name, change]) => [
    [`before: ${name}`, USUAL] as const,
    [name, { ...USUAL, ...change }] as const,
  ]);
}

describe('a built-in strain graph drawn again and again', () => {
  it.each(GRAPHS.map((manifest) => [manifest.id, manifest] as const))(
    '%s gives the frames of one drawn for the first time',
    (_id, manifest) => {
      const program = compilePack(manifest);
      const draw = (scope: FrameScope, moment: Moment): string => {
        scope.params = paramValues(manifest, moment.options, moment.theme);
        scope.theme = themeValues(moment.theme);
        scope.box = {
          width: manifest.box.width * moment.scale,
          height: manifest.box.height * moment.scale,
        };
        scope.play = playData();
        scope.values = new Map(
          Object.entries({
            ...middle(),
            strains: moment.strains,
            'strains.position': moment.position,
          }),
        );
        scope.beginFrame();
        return JSON.stringify(
          evaluateFrame(program, scope, MEASURER, {
            colour: colourOfHex('#ffffff')!,
            font: 'body',
            size: 16,
            weight: 400,
          }),
        );
      };
      const kept = new FrameScope(program.vars);
      const usual = draw(kept, USUAL);
      for (const [name, moment] of momentsFor(manifest.params ?? [])) {
        const frame = draw(kept, moment);
        expect(frame === draw(new FrameScope(program.vars), moment), name).toBe(true);
        if (moment === USUAL) expect(frame === usual, name).toBe(true);
        else if (moment.scale !== 1 || moment.strains !== FIRST_PLAY)
          expect(frame === usual, name).toBe(false);
      }
    },
  );

  it('covers a style of every look and the older ones', () => {
    expect(GRAPHS.length).toBeGreaterThanOrEqual(9);
  });
});
