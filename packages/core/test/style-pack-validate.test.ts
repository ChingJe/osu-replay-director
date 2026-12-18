import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { ValidateOptions } from '../src/style-packs/validate.ts';
import { EXAMPLE_PACKS, examplePack, minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** The errors of `pack` as `path: message` lines. */
function problems(
  pack: unknown,
  files: readonly string[] = ['style.json'],
  options?: ValidateOptions,
): string[] {
  const result = validateStylePack(pack, files, options);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

/** The minimal pack changed by `change`. */
function packWith(change: (pack: Json) => void): Json {
  const pack = minimalPack();
  change(pack);
  return pack;
}

function expectProblem(pack: unknown, path: string, message: RegExp | string): void {
  const found = problems(pack);
  const hit = found.some((line) => line.startsWith(`${path}: `) && line.match(message));
  expect(hit, `${path} ${String(message)} in\n${found.join('\n')}`).toBe(true);
}

describe('the example packs', () => {
  it.each(EXAMPLE_PACKS)('%s is sound', (name) => {
    expect(problems(examplePack(name), ['style.json'], { allowBuiltin: true })).toEqual([]);
  });

  it('the applications namespace is refused for an installed pack', () => {
    expect(problems(examplePack('health-avatar'))).toEqual([
      'id: the namespace "builtin" belongs to the application',
    ]);
  });

  it('derives needs from what the pack reads, never from the author', () => {
    const result = validateStylePack(examplePack('health-avatar'), ['style.json'], {
      allowBuiltin: true,
    });
    expect(result.ok && result.pack.needs).toEqual(['online', 'hits']);
    const combo = validateStylePack(examplePack('combo-pop'), ['style.json'], {
      allowBuiltin: true,
    });
    expect(combo.ok && combo.pack.needs).toEqual(['hits']);
    expect(combo.ok && combo.pack.events).toEqual(['combo.break', 'combo.increase']);
    expect(validateStylePack(minimalPack(), ['style.json'])).toMatchObject({
      ok: true,
      pack: { needs: [], values: ['score'], events: [] },
    });
  });
});

describe('the shape', () => {
  it('refuses what is not an object, unknown keys and a wrong format', () => {
    expect(problems([])).toEqual(['(root): must be a JSON object']);
    expectProblem(
      packWith((p) => (p.extra = 1)),
      'extra',
      'not a property',
    );
    expectProblem(
      packWith((p) => (p.format = 'other')),
      'format',
      'must be',
    );
    expectProblem(
      packWith((p) => delete p.root),
      'root',
      'at least one node',
    );
    expectProblem(
      packWith((p) => (p.root = [])),
      'root',
      'at least one node',
    );
  });

  it('refuses a newer format version with the message to update', () => {
    expectProblem(
      packWith((p) => (p.formatVersion = STYLE_PACK_FORMAT_VERSION + 1)),
      'formatVersion',
      'needs a newer version',
    );
    expectProblem(
      packWith((p) => (p.formatVersion = 0)),
      'formatVersion',
      'whole number',
    );
  });

  it('checks the id, the type and their agreement', () => {
    expectProblem(
      packWith((p) => (p.id = 'bad id')),
      'id',
      'namespace:type.name',
    );
    expectProblem(
      packWith((p) => (p.type = 'combo')),
      'type',
      'but the id says "score"',
    );
    expectProblem(
      packWith((p) => {
        p.type = 'video';
        p.id = 'test:video.x';
      }),
      'type',
      'cannot be styled',
    );
    expectProblem(
      packWith((p) => (p.type = 'nonsense')),
      'type',
      'must be one of',
    );
  });

  it('checks the texts and their lengths', () => {
    expectProblem(
      packWith((p) => (p.name = 'x'.repeat(41))),
      'name',
      '1 to 40',
    );
    expectProblem(
      packWith((p) => (p.version = '1.0')),
      'version',
      'such as 1.0.0',
    );
    expectProblem(
      packWith((p) => delete p.license),
      'license',
      '1 to 80',
    );
    expectProblem(
      packWith((p) => (p.author = '')),
      'author',
      '1 to 80',
    );
    expectProblem(
      packWith((p) => (p.description = 'x'.repeat(301))),
      'description',
      '1 to 300',
    );
    expectProblem(
      packWith((p) => (p.notice = 'x'.repeat(501))),
      'notice',
      '1 to 500',
    );
  });

  it('checks the box and the place', () => {
    expectProblem(
      packWith((p) => (p.box = { width: 0, height: 10 })),
      'box.width',
      'above 0',
    );
    expectProblem(
      packWith((p) => (p.box = { width: 4000, height: 10 })),
      'box.width',
      'at most 3840',
    );
    expectProblem(
      packWith((p) => (p.box = { width: 10, height: 10, resize: 'zoom' })),
      'box.resize',
      'scale or fill',
    );
    expectProblem(
      packWith((p) => (p.box = { width: 10, height: 10, minWidth: 5 })),
      'box.minWidth',
      'only for',
    );
    expect(
      problems(packWith((p) => (p.box = { width: 10, height: 10, resize: 'fill', minWidth: 5 }))),
    ).toEqual([]);
    expectProblem(
      packWith((p) => (p.place = { x: 1 })),
      'place.y',
      'must be a number',
    );
    expectProblem(
      packWith((p) => (p.place = { x: 1, y: 1, z: 1 })),
      'place',
      '{ x, y }',
    );
  });
});

describe('parameters', () => {
  const number = {
    key: 'size',
    kind: 'number',
    label: 'Size',
    default: 140,
    min: 0,
    max: 100,
    step: 1,
  };

  it('reports a default outside the range with its path', () => {
    expect(problems(packWith((p) => (p.params = [number])))).toEqual([
      'params[0].default: 140 is outside 0–100',
    ]);
  });

  it('checks every kind', () => {
    const bad = (param: Json, path: string, message: string) =>
      expectProblem(
        packWith((p) => (p.params = [param])),
        path,
        message,
      );
    bad({ ...number, default: 5, step: 0 }, 'params[0].step', 'larger than 0');
    bad({ ...number, default: 5, min: 9, max: 9 }, 'params[0].max', 'larger than min');
    bad({ ...number, default: 5.5 }, 'params[0].default', 'steps of');
    bad({ key: 'c', kind: 'colour', label: 'C', default: 'blue' }, 'params[0].default', 'accent');
    bad(
      { key: 'c', kind: 'colour', label: 'C', default: '#12ab34cc' },
      'params[0].default',
      'accent',
    );
    bad(
      { key: 'e', kind: 'enum', label: 'E', default: 'a', choices: [{ value: 'a', label: 'A' }] },
      'params[0].choices',
      'two or more',
    );
    bad(
      {
        key: 'e',
        kind: 'enum',
        label: 'E',
        default: 'c',
        choices: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
      },
      'params[0].default',
      'choices',
    );
    bad(
      { key: 'b', kind: 'boolean', label: 'B', default: 1 },
      'params[0].default',
      'true or false',
    );
    bad(
      { key: 't', kind: 'text', label: 'T', default: 'abc', maxLength: 2 },
      'params[0].default',
      'at most 2',
    );
    bad(
      { key: 't', kind: 'text', label: 'T', default: 'a', maxLength: 201 },
      'params[0].maxLength',
      'from 1 to 200',
    );
    bad(
      { key: 'p', kind: 'template', label: 'P', default: 'a', maxLength: 5, purpose: 'x' },
      'params[0].purpose',
      'one of',
    );
    bad({ key: 'f', kind: 'font', label: 'F', default: 'nope' }, 'params[0].default', 'theme role');
    bad(
      { key: 'i', kind: 'image', label: 'I', default: 'a', choices: ['a'] },
      'params[0].choices[0]',
      'not an image of the pack',
    );
    bad(
      { key: 'i', kind: 'image', label: 'I', default: '', choices: [] },
      'params[0].choices',
      'non-empty',
    );
    bad(
      { key: 'i', kind: 'image', label: 'I', default: '', choices: [], library: true },
      'params[0].library',
      'not a property',
    );
    bad({ key: 'Bad', kind: 'boolean', label: 'B', default: true }, 'params[0].key', 'lower-case');
    bad(
      { key: 'x', kind: 'boolean', label: 'B', default: true, min: 1 },
      'params[0].min',
      'not a property',
    );
    bad({ key: 'x', kind: 'odd', label: 'B', default: true }, 'params[0].kind', 'must be one of');
    bad({ key: 'x', kind: 'boolean', label: 'B' }, 'params[0].default', 'required');
    bad(
      { key: 'x', kind: 'boolean', label: 'B', default: true, help: 'x'.repeat(161) },
      'params[0].help',
      '1 to 160',
    );
  });

  it('refuses a key used twice, a key that is also a variable, and more than 32', () => {
    const flag = (key: string) => ({ key, kind: 'boolean', label: key, default: true });
    expectProblem(
      packWith((p) => (p.params = [flag('a'), flag('a')])),
      'params[1].key',
      'another parameter',
    );
    expectProblem(
      packWith((p) => {
        p.params = [flag('a')];
        p.vars = { a: '1' };
      }),
      'params[0].key',
      'name of a variable',
    );
    const many = Array.from({ length: 33 }, (_, index) => flag(`k${index}`));
    expectProblem(
      packWith((p) => (p.params = many)),
      'params',
      'at most 32',
    );
  });

  it('reads a parameter by var(--key) with its type, and enabledIf from parameters only', () => {
    const flag = { key: 'show', kind: 'boolean', label: 'Show', default: true };
    const size = {
      key: 'size',
      kind: 'number',
      label: 'Size',
      default: 40,
      min: 10,
      max: 90,
      step: 1,
      enabledIf: 'var(--show)',
    };
    expect(
      problems(
        packWith((p) => {
          p.params = [flag, size];
          p.root = [{ type: 'text', text: 'x', size: 'var(--size)', visible: 'var(--show)' }];
        }),
      ),
    ).toEqual([]);
    expectProblem(
      packWith((p) => {
        p.params = [flag, size];
        p.root = [{ type: 'text', text: 'x', size: 'var(--show)' }];
      }),
      'root[0].size',
      'boolean, where number',
    );
    expectProblem(
      packWith((p) => (p.params = [{ ...flag, enabledIf: 'hp > 0.5' }])),
      'params[0].enabledIf',
      'only parameters',
    );
    expectProblem(
      packWith((p) => (p.params = [{ ...flag, enabledIf: 'var(--missing)' }])),
      'params[0].enabledIf',
      'only parameters',
    );
  });
});

describe('expressions in a pack', () => {
  // The latest version: a share read as pixels is refused from version 3 on.
  const rootWith = (props: Json) =>
    packWith((p) => {
      p.formatVersion = STYLE_PACK_FORMAT_VERSION;
      p.root = [{ type: 'rect', width: 10, height: 10, ...props }];
    });

  it('refuses names the pack cannot read, with the element rule', () => {
    expectProblem(rootWith({ x: 'nonsense' }), 'root[0].x', 'not a value a style pack can read');
    expectProblem(
      rootWith({ x: 'hitError.marks' }),
      'root[0].x',
      'belongs to the hitError element',
    );
    expect(problems(rootWith({ x: 'hp * 100', opacity: 'combo / 10' }))).toEqual([]);
    expectProblem(rootWith({ x: 'item.offset' }), 'root[0].x', 'outside a repeat');
    expectProblem(rootWith({ x: 'event.lost' }), 'root[0].x', 'outside keyframes');
    expectProblem(rootWith({ x: 'strains.position' }), 'root[0].x', 'strainGraph');
  });

  it('takes a colour in luma() and refuses another type, or a wrong count of arguments', () => {
    expect(problems(rootWith({ opacity: 'luma(theme.text)' }))).toEqual([]);
    expectProblem(rootWith({ opacity: 'luma(hp)' }), 'root[0].opacity', 'number where colour');
    expectProblem(rootWith({ opacity: 'luma()' }), 'root[0].opacity', /luma/);
    expectProblem(rootWith({ opacity: 'luma(#fff, #000)' }), 'root[0].opacity', /luma/);
  });

  it('takes a colour as the tint of a text, and refuses another type', () => {
    expect(problems(rootWith({ type: 'text', text: 'a', tint: 'theme.accent' }))).toEqual([]);
    expectProblem(
      rootWith({ type: 'text', text: 'a', tint: 'hp' }),
      'root[0].tint',
      'number, where colour',
    );
  });

  it('refuses type errors', () => {
    expectProblem(rootWith({ x: 'hp + theme.accent' }), 'root[0].x', 'not numbers');
    expectProblem(rootWith({ fill: 'hp' }), 'root[0].fill', 'number, where a colour or gradient');
    expectProblem(rootWith({ visible: 'score' }), 'root[0].visible', 'number, where boolean');
    expectProblem(rootWith({ x: 'hp ? 1 : 2' }), 'root[0].x', 'condition that is number');
    expectProblem(rootWith({ x: 'client == 1' }), 'root[0].x', 'compares text with number');
    expectProblem(rootWith({ x: 'hp ? 1 : 2' }), 'root[0].x', 'condition');
    expectProblem(rootWith({ x: 'not 3' }), 'root[0].x', 'not boolean');
    expect(
      problems(
        rootWith({
          x: "client == 'stable' ? 1 : 2",
          y: 'pp ?? 0',
          width: 'player.avatar == null ? 1 : 2',
        }),
      ),
    ).toEqual([]);
  });

  it('refuses syntax errors, a bare minus, unknown functions and wrong calls', () => {
    expectProblem(rootWith({ x: '1 +' }), 'root[0].x', 'ends too early');
    expectProblem(rootWith({ x: 'hp -1' }), 'root[0].x', 'space on each side');
    expectProblem(rootWith({ x: 'eval(1)' }), 'root[0].x', 'not a function');
    expectProblem(rootWith({ x: 'clamp(1, 2)' }), 'root[0].x', '2 arguments');
    expectProblem(rootWith({ x: 'round(theme.accent)' }), 'root[0].x', 'colour where number');
    expectProblem(rootWith({ x: 'since(hp)' }), 'root[0].x', 'name of an event');
    expectProblem(
      rootWith({ x: 'transition(combo.max + 1, 100ms, linear)' }),
      'root[0].x',
      'not a number value',
    );
    expectProblem(rootWith({ x: 'var(--nothing)' }), 'root[0].x', 'not a parameter or a variable');
    expectProblem(rootWith({ x: 'a = 1' }), 'root[0].x', '"=", which is not an operator');
  });

  it('says a share works only as the whole value of a geometry property, and what to write', () => {
    const inside = (share: string, number: number, of: string) =>
      `uses "${share}" inside an expression, where it is the number ${number} and not a share of ${of}: a share only works as the whole value.`;
    expect(
      problems(rootWith({ x: '100% - 8', height: '100% - 8', origin: ['50% - 4', 0] })),
    ).toEqual([
      `root[0].height: ${inside('100%', 1, "the parent's box")} Write the size in pixels (at the root, box.width and box.height are the parent's: "box.width - 16"), or size a group in pixels and give its child "100%"`,
      `root[0].x: ${inside('100%', 1, "the parent's box")} Put the share on a group and the pixels on a child (the group's x "100%", the child's x -8)`,
      `root[0].origin[0]: ${inside('50%', 0.5, "the node's own box")} Write the origin in pixels`,
    ]);
    expectProblem(
      rootWith({ y: '100% - 8' }),
      'root[0].y',
      '(the group\'s y "100%", the child\'s y -8)',
    );
    expectProblem(rootWith({ x: "client == 'stable' ? 50% : 0" }), 'root[0].x', '"50%" inside');
    expectProblem(rootWith({ width: 'max(100% + 8, 0)' }), 'root[0].width', '"100%" inside');
    expect(
      problems(
        rootWith({ x: '50%', y: '-25%', width: 'box.width * 50%', height: 'lerp(0, 8, 50%)' }),
      ),
    ).toEqual([]);
  });

  it('finds a share read as pixels through a variable, a match or pick and a product', () => {
    const withVars = (props: Json, vars: Record<string, string>) =>
      packWith((p) => {
        p.formatVersion = STYLE_PACK_FORMAT_VERSION;
        p.vars = vars;
        p.root = [{ type: 'rect', width: 10, height: 10, ...props }];
      });
    expectProblem(
      withVars({ width: 'var(--inner)' }, { inner: 'var(--full) - 16', full: '100%' }),
      'root[0].width',
      /uses "100%" \(in var\(--full\)\) inside an expression/,
    );
    expectProblem(
      withVars({ width: 'var(--w)' }, { w: '100%' }),
      'root[0].width',
      /uses "100%" \(in var\(--w\)\) inside an expression/,
    );
    expectProblem(
      rootWith({ y: "match(client, 'stable', 25%, 'lazer', 0, 8)" }),
      'root[0].y',
      '"25%" inside',
    );
    expectProblem(
      rootWith({ y: "match(client, 'stable', 0, 'lazer', 8, 75% - 4)" }),
      'root[0].y',
      '"75%" inside',
    );
    expectProblem(rootWith({ x: 'pick(combo, 0, 50% - 4)' }), 'root[0].x', '"50%" inside');
    expectProblem(rootWith({ width: '100% * 2 - 8' }), 'root[0].width', '"100%" inside');
    expectProblem(rootWith({ width: '8 + 2 * 50%' }), 'root[0].width', '"50%" inside');
    expectProblem(rootWith({ x: '100% / 2 - 8' }), 'root[0].x', '"100%" inside');
    // A share that scales pixels, alone or in a sum, and a match that picks by a share, are sound.
    expect(
      problems(
        withVars(
          { width: 'var(--half) - 8', x: 'match(50%, 0.5, 8, 0)' },
          { half: 'box.width * 50%' },
        ),
      ),
    ).toEqual([]);
    expect(
      problems(rootWith({ width: '300 * 50%', height: '50% * 300', x: '-(50% * 300)' })),
    ).toEqual([]);
    expect(problems(withVars({ width: 'var(--t) * 300' }, { t: '50%' }))).toEqual([]);
    expect(problems(rootWith({ width: 'clamp(beat.phase ?? 0, 0%, 100%) * 300' }))).toEqual([]);
  });

  it('accepts the functions of the language', () => {
    expect(
      problems(
        rootWith({
          x: 'min(1, 2, 3) + max(1, 2) + floor(hp) + ceil(hp) + round(hp) + abs(-1) + mod(5, 2) + lerp(0, 10, hp)',
          y: 'transition(hp, 200ms, out-quint) + since(miss) ?? 0',
          fill: 'alpha(mix(#fff, theme.accent, 0.5), 0.5)',
          stroke: { width: 2, colour: 'theme.judgement.great' },
        }),
      ),
    ).toEqual([]);
    expect(problems(rootWith({ fill: 'linear-gradient(90deg, #ffffff, #ffffff00 80%)' }))).toEqual(
      [],
    );
    expectProblem(
      rootWith({ fill: 'linear-gradient(90deg, #fff)' }),
      'root[0].fill',
      'fewer than two',
    );
  });

  it('refuses a variable loop and reports a variable error once', () => {
    expectProblem(
      packWith((p) => {
        p.vars = { a: 'var(--b) + 1', b: 'var(--a) + 1' };
        p.root = [{ type: 'rect', x: 'var(--a)', width: 1, height: 1 }];
      }),
      'vars.b',
      'loop',
    );
    const found = problems(
      packWith((p) => {
        p.vars = { bad: 'nonsense + 1' };
        p.root = [{ type: 'rect', x: 'var(--bad)', y: 'var(--bad)', width: 1, height: 1 }];
      }),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('vars.bad');
  });

  it('refuses the same name as parameter and variable and unnamed variables', () => {
    expectProblem(
      packWith((p) => (p.vars = { Bad: '1' })),
      'vars.Bad',
      'not a name',
    );
    expectProblem(
      packWith((p) => (p.vars = { a: 5 })),
      'vars.a',
      'written as a text',
    );
  });
});

describe('asset parameters', () => {
  const asset = { key: 'file', kind: 'asset', label: 'File', default: '', types: ['png', 'gif'] };
  const withParams = (...params: Json[]) => packWith((p) => (p.params = params));

  it('accepts a picture file parameter read as an image', () => {
    const pack = packWith((p) => {
      p.params = [asset];
      p.root = [{ type: 'image', src: 'var(--file)', width: 10, height: 10 }];
    });
    expect(problems(pack)).toEqual([]);
  });

  it('needs types: a non-empty list of picture kinds, each once', () => {
    expectProblem(withParams({ ...asset, types: undefined }), 'params[0].types', 'one or more of');
    expectProblem(withParams({ ...asset, types: [] }), 'params[0].types', 'one or more of');
    expectProblem(withParams({ ...asset, types: ['mp4'] }), 'params[0].types', 'one or more of');
    expectProblem(
      withParams({ ...asset, types: ['png', 'png'] }),
      'params[0].types',
      'one or more',
    );
    expectProblem(withParams({ ...asset, types: 'png' }), 'params[0].types', 'one or more of');
  });

  it("must default to '' and takes no other fields", () => {
    expectProblem(
      withParams({ ...asset, default: 'a'.repeat(64) }),
      'params[0].default',
      "must be ''",
    );
    expectProblem(withParams({ ...asset, choices: [] }), 'params[0].choices', 'not a property');
    expectProblem(
      withParams({ key: 'file', kind: 'asset', label: 'File', types: ['png'] }),
      'params[0].default',
      'required',
    );
  });
});

describe('keyword properties that read an enum parameter', () => {
  const choice = (values: string[]) => ({
    key: 'mode',
    kind: 'enum',
    label: 'Mode',
    default: values[0],
    choices: values.map((value) => ({ value, label: value })),
  });
  const node = (property: string, value: string, type = 'text'): Json =>
    type === 'text'
      ? { type: 'text', text: 'a', [property]: value }
      : { type: 'image', src: 'beatmap.background', [property]: value };
  const using = (param: Json, root: Json) =>
    packWith((p) => {
      p.params = [param];
      p.root = [root];
    });

  it('accepts fit, align, valign and blend', () => {
    const cases: [string, string[], string][] = [
      ['fit', ['fill', 'contain', 'cover'], 'image'],
      ['align', ['left', 'right'], 'text'],
      ['valign', ['top', 'baseline'], 'text'],
      ['blend', ['normal', 'add'], 'text'],
    ];
    for (const [property, values, type] of cases) {
      expect(problems(using(choice(values), node(property, 'var(--mode)', type)))).toEqual([]);
    }
  });

  it('refuses a choice that is not a keyword of the property', () => {
    expectProblem(
      using(choice(['contain', 'stretch']), node('fit', 'var(--mode)', 'image')),
      'root[0].fit',
      'stretch',
    );
  });

  it('refuses a parameter that is not an enum, a variable and an expression', () => {
    const number = { key: 'mode', kind: 'number', label: 'N', default: 1, min: 0, max: 2, step: 1 };
    expectProblem(using(number, node('align', 'var(--mode)')), 'root[0].align', 'not an enum');
    expectProblem(
      using(choice(['left', 'right']), node('align', 'var(--nope)')),
      'root[0].align',
      'not an enum',
    );
    const variable = packWith((p) => {
      p.vars = { side: "'left'" };
      p.root = [node('align', 'var(--side)')];
    });
    expectProblem(variable, 'root[0].align', 'not an enum');
    expectProblem(
      using(choice(['left', 'right']), node('align', "var(--mode) == 'left' ? 'left' : 'right'")),
      'root[0].align',
      'must be one of',
    );
  });

  it('does not extend to close', () => {
    expectProblem(
      using(choice(['none', 'path']), { type: 'polygon', points: [[0, 0]], close: 'var(--mode)' }),
      'root[0].close',
      'must be one of',
    );
  });
});

describe('nodes', () => {
  const only = (node: Json) =>
    packWith((p) => {
      p.formatVersion = STYLE_PACK_FORMAT_VERSION;
      p.root = [node];
    });

  it('refuses unknown properties and types and checks keyword values', () => {
    expectProblem(only({ type: 'blob' }), 'root[0].type', 'must be one of');
    expectProblem(only({ type: 'rect', src: 'x' }), 'root[0].src', 'not a property of a rect');
    expectProblem(only({ type: 'rect', blend: 'burn' }), 'root[0].blend', 'must be one of');
    expectProblem(
      only({ type: 'text', text: 'a', align: 'middle' }),
      'root[0].align',
      'must be one of',
    );
    expectProblem(only({ type: 'text', text: 'a', weight: 950 }), 'root[0].weight', '100–900');
    expectProblem(only({ type: 'rect', id: 'Bad Id' }), 'root[0].id', 'lower-case');
  });

  it('says every rule of a node id, the length of 32 characters among them', () => {
    const rule =
      'an id is 1 to 32 characters: lower-case letters (a to z), digits and dashes, starting with a letter, and no two nodes of a style have the same one';
    expect(problems(only({ type: 'rect', id: 'a'.repeat(32) }))).toEqual([]);
    expect(problems(only({ type: 'rect', id: 'a'.repeat(33) }))).toEqual([
      `root[0].id: is not a node id (this one is 33): ${rule}`,
    ]);
    expect(problems(only({ type: 'rect', id: 'Bad Id' }))).toEqual([
      `root[0].id: is not a node id: ${rule}`,
    ]);
    expectProblem(
      packWith(
        (p) =>
          (p.root = [
            { type: 'rect', id: 'a' },
            { type: 'rect', id: 'a' },
          ]),
      ),
      'root[1].id',
      'used by another node: an id is',
    );
  });

  it('checks geometry: numbers, percentages of the parent, expressions', () => {
    expect(
      problems(only({ type: 'rect', x: '50%', y: 3, width: 'box.width / 2', height: '100%' })),
    ).toEqual([]);
    expectProblem(only({ type: 'rect', x: true }), 'root[0].x', 'number');
    expectProblem(only({ type: 'rect', x: '50% of it' }), 'root[0].x', '');
  });

  it('checks radius, scale, origin, shadow, stroke and the blur limit', () => {
    expect(
      problems(
        only({
          type: 'rect',
          radius: [1, 2, 3, 4],
          scale: [1, 2],
          origin: [0, '50%'],
          rotate: '-8deg',
          shadow: { y: 2, blur: 32, colour: '#000000b3' },
          stroke: { width: 2, colour: '#fff' },
        }),
      ),
    ).toEqual([]);
    expectProblem(only({ type: 'rect', radius: [1, 2] }), 'root[0].radius', 'four corners');
    expectProblem(only({ type: 'rect', origin: [1] }), 'root[0].origin', '[x, y]');
    expectProblem(
      only({ type: 'rect', shadow: { blur: 33, colour: '#000' } }),
      'root[0].shadow.blur',
      'outside 0–32',
    );
    expectProblem(only({ type: 'rect', shadow: { blur: 1 } }), 'root[0].shadow.colour', 'required');
    expectProblem(
      only({ type: 'rect', stroke: { colour: '#fff' } }),
      'root[0].stroke.width',
      'required',
    );
  });

  it('checks groups: children, layout', () => {
    expectProblem(only({ type: 'group' }), 'root[0].children', 'list of nodes');
    expectProblem(
      only({ type: 'group', children: [], layout: { direction: 'diagonal' } }),
      'root[0].layout.direction',
      'row or column',
    );
    expect(
      problems(
        only({
          type: 'group',
          clip: true,
          radius: 4,
          layout: { direction: 'row', gap: 2 },
          children: [{ type: 'ellipse' }],
        }),
      ),
    ).toEqual([]);
  });

  it('checks the alignment of a layout: a known value, and a length to align in', () => {
    const aligned = (layout: Record<string, unknown>, node: Record<string, unknown> = {}) =>
      only({ type: 'group', children: [], layout: { direction: 'row', ...layout }, ...node });
    expectProblem(aligned({ align: 'left' }), 'root[0].layout.align', 'start, center or end');
    expectProblem(aligned({ align: 'end' }), 'root[0].layout', "needs the group's width");
    expectProblem(
      aligned({ direction: 'column', align: 'center' }, { width: 10 }),
      'root[0].layout',
      "needs the group's height",
    );
    expect(problems(aligned({ align: 'end' }, { width: 'box.width - 4' }))).toEqual([]);
    expect(problems(aligned({ direction: 'column', align: 'center' }, { height: 10 }))).toEqual([]);
    // Starting at the start needs no length.
    expect(problems(aligned({ align: 'start' }))).toEqual([]);
  });

  it('checks polygons: points, each with pointX/pointY, close', () => {
    expect(
      problems(
        only({
          type: 'polygon',
          points: [
            [0, 0],
            [10, 0],
            ['box.width', 5],
          ],
          close: 'path',
        }),
      ),
    ).toEqual([]);
    expectProblem(only({ type: 'polygon', points: [[0, 0]] }), 'root[0].points', '2 to 64');
    expectProblem(only({ type: 'polygon' }), 'root[0]', 'exactly one of points and each');
    expectProblem(
      only({
        type: 'polygon',
        points: [
          [0, 0],
          [1, 1],
        ],
        pointX: 1,
      }),
      'root[0].pointX',
      'only used with each',
    );
  });

  it('says a polygon point is pixels when it is written as a share', () => {
    const shareMessage =
      'root[0].points[1][0]: uses "100%", which is the number 1 here: a polygon\'s points are pixels, not shares of a box. Write the pixels, or follow the pack\'s box with box.width and box.height ("box.width - 8")';
    const polygon = (x: unknown) =>
      only({
        type: 'polygon',
        points: [
          [0, 0],
          [x, 10],
        ],
      });
    expect(problems(polygon('100%'))).toEqual([shareMessage]);
    expectProblem(polygon('50% - 8'), 'root[0].points[1][0]', '"50%", which is the number 0.5');
    expect(problems(polygon('box.width * 50%'))).toEqual([]);
  });

  it('checks the polygon of a list in a strain graph, and its list rule', () => {
    const graph = packWith((p) => {
      p.type = 'strainGraph';
      p.id = 'test:strainGraph.x';
      p.root = [
        {
          type: 'polygon',
          each: 'strains',
          pointX: 'item.x * box.width',
          pointY: 'box.height - item.aim * box.height',
          close: 'path',
        },
      ];
    });
    expect(problems(graph)).toEqual([]);
    const wrongElement = packWith(
      (p) =>
        (p.root = [{ type: 'polygon', each: 'strains', pointX: 'item.x', pointY: 'item.aim' }]),
    );
    expectProblem(wrongElement, 'root[0].each', 'belongs to the strainGraph element');
  });

  it('checks text templates: parts, braces, fixed text length', () => {
    expect(
      problems(
        only({ type: 'text', text: 'UR {fixed(hitError.unstableRate ?? 0, 2)} {{braces}}' }),
      ),
    ).toEqual([]);
    expectProblem(only({ type: 'text', text: '{hp' }), 'root[0].text', 'not closed');
    expectProblem(only({ type: 'text', text: 'a}' }), 'root[0].text', 'without a {');
    expectProblem(
      only({ type: 'text', text: '{inBreak}' }),
      'root[0].text',
      'boolean, not text or a number',
    );
    expectProblem(only({ type: 'text', text: 'x'.repeat(201) }), 'root[0].text', '200 characters');
    expectProblem(only({ type: 'text' }), 'root[0].text', 'template');
  });

  it('refuses URLs and paths as an image source, and what is not an image', () => {
    for (const src of [
      'https://example.com/a.png',
      'images/a.png',
      'a.png',
      'file:///etc/passwd',
      'data:image/png;base64,AA',
      '..\\a',
    ]) {
      expectProblem(
        only({ type: 'image', src, width: 1, height: 1 }),
        'root[0].src',
        'only images inside the pack: no URLs or paths',
      );
    }
    expectProblem(only({ type: 'image', src: 'hp' }), 'root[0].src', 'number, where an image');
    expect(problems(only({ type: 'image', src: 'player.avatar', width: 1, height: 1 }))).toEqual(
      [],
    );
    expect(problems(only({ type: 'image', src: 'beatmap.background' }))).toEqual([]);
  });
});

describe('repeat', () => {
  const marks = (change: Json) =>
    packWith((p) => {
      p.type = 'hitError';
      p.id = 'test:hitError.x';
      p.root = [
        {
          type: 'repeat',
          each: 'hitError.marks',
          max: 50,
          item: { type: 'rect', x: 'item.offset', opacity: '1 - item.fade' },
          ...change,
        },
      ];
    });

  const marksWithout = (key: string) => {
    const pack = marks({});
    delete (pack.root as Json[])[0]![key];
    return pack;
  };

  it('reads item fields and index', () => {
    expect(problems(marks({}))).toEqual([]);
    expect(
      problems(
        packWith(
          (p) =>
            (p.root = [
              {
                type: 'repeat',
                count: 3,
                max: 10,
                item: { type: 'rect', x: 'index * 10 + count' },
              },
            ]),
        ),
      ),
    ).toEqual([]);
  });

  it('needs max within 200, exactly one of each and count, and an item', () => {
    expectProblem(marks({ max: 201 }), 'root[0].max', 'from 1 to 200');
    expectProblem(marksWithout('max'), 'root[0].max', 'from 1 to 200');
    expectProblem(marks({ count: 3 }), 'root[0]', 'exactly one of each and count');
    expectProblem(marksWithout('item'), 'root[0].item', 'required');
    expectProblem(marks({ each: 'hp' }), 'root[0].each', 'where a list is wanted');
    expectProblem(marks({ each: 'nope' }), 'root[0].each', 'is not a value a style pack can read');
  });

  it('refuses unknown item fields and item reads in a count repeat', () => {
    expectProblem(
      marks({ item: { type: 'rect', x: 'item.nothing' } }),
      'root[0].item.x',
      'does not have',
    );
    expectProblem(
      packWith(
        (p) =>
          (p.root = [
            { type: 'repeat', count: 3, max: 3, item: { type: 'rect', x: 'item.offset' } },
          ]),
      ),
      'root[0].item.x',
      'does not have',
    );
  });
});

describe('animations and keyframes', () => {
  const animated = (animation: Json, keyframes: Json = { pop: { '50%': { scale: 1.2 } } }) =>
    packWith((p) => {
      p.keyframes = keyframes;
      p.root = [{ type: 'rect', width: 1, height: 1, animations: [animation] }];
    });

  it('accepts on and while animations with every easing form', () => {
    for (const easing of [
      'linear',
      'ease',
      'ease-in',
      'ease-out',
      'ease-in-out',
      'in-quad',
      'out-quad',
      'out-cubic',
      'out-quint',
      'in-back',
      'out-back',
      'in-out-back',
      'out-elastic',
      'cubic-bezier(0.4, 0, 0.2, 1)',
      'steps(4)',
      'out-back(1.5)',
      'in-back(0)',
      'in-out-back(10)',
    ]) {
      expect(
        problems(animated({ keyframes: 'pop', on: 'combo.increase', duration: '150ms', easing })),
      ).toEqual([]);
    }
    expect(
      problems(
        animated({ keyframes: 'pop', while: 'hp < 0.3', duration: 1000, iterations: 'infinite' }),
      ),
    ).toEqual([]);
  });

  it('reports a keyframe set or event that does not exist, and the trigger rule', () => {
    expectProblem(
      animated({ keyframes: 'nope', on: 'miss', duration: 1 }),
      'root[0].animations[0].keyframes',
      'not a keyframe set',
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'explode', duration: 1 }),
      'root[0].animations[0].on',
      'not an event',
    );
    expectProblem(
      animated({ keyframes: 'pop', duration: 1 }),
      'root[0].animations[0]',
      'exactly one of on and while',
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'miss', while: 'true', duration: 1 }),
      'root[0].animations[0]',
      'exactly one',
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'scene.enter', duration: 1 }),
      'root[0].animations[0].on',
      'only happens in scenes',
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'miss' }),
      'root[0].animations[0].duration',
      'number',
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'miss', duration: 1, easing: 'bounce' }),
      'root[0].animations[0].easing',
      'must be',
    );
    for (const easing of ['out-back(11)', 'in-back(-1)', 'out-back(hp)']) {
      expectProblem(
        animated({ keyframes: 'pop', on: 'miss', duration: 1, easing }),
        'root[0].animations[0].easing',
        'overshoot',
      );
    }
    expectProblem(
      animated({ keyframes: 'pop', on: 'miss', duration: 1, iterations: 0 }),
      'root[0].animations[0].iterations',
      'from 1',
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'miss', duration: 1, extra: 1 }),
      'root[0].animations[0].extra',
      'not an animation',
    );
  });

  it('reads event data only where the triggering events carry it', () => {
    const lost = { pop: { '100%': { x: 'event.lost' } } };
    expect(problems(animated({ keyframes: 'pop', on: 'combo.break', duration: 1 }, lost))).toEqual(
      [],
    );
    expectProblem(
      animated({ keyframes: 'pop', on: 'miss', duration: 1 }, lost),
      'keyframes.pop.100%.x',
      'does not carry',
    );
    expectProblem(
      animated({ keyframes: 'pop', while: 'true', duration: 1 }, lost),
      'keyframes.pop.100%.x',
      'does not carry',
    );
  });

  it('checks the keyframes: percentages, animatable properties, values, counts', () => {
    const on = { keyframes: 'pop', on: 'miss', duration: 1 };
    expectProblem(animated(on, { pop: { '150%': { x: 1 } } }), 'keyframes.pop.150%', 'percentage');
    expectProblem(
      animated(on, { pop: { '0%': { visible: true } } }),
      'keyframes.pop.0%.visible',
      'cannot be animated',
    );
    expectProblem(
      animated(on, { pop: { '0%': { x: 'nonsense' } } }),
      'keyframes.pop.0%.x',
      'not a value',
    );
    expectProblem(animated(on, { pop: {} }), 'keyframes.pop', 'at least one keyframe');
    expectProblem(
      animated(on, { pop: { '0%': { fill: 'linear-gradient(90deg, #fff, #000)' } } }),
      'keyframes.pop.0%.fill',
      'gradient',
    );
    const seventeen = Object.fromEntries(
      Array.from({ length: 17 }, (_, index) => [`${index}%`, { x: index }]),
    );
    expectProblem(animated(on, { pop: seventeen }), 'keyframes.pop', 'more than 16');
    const sets = Object.fromEntries(
      Array.from({ length: 33 }, (_, index) => [`k${index}`, { '0%': { x: 1 } }]),
    );
    expectProblem(animated(on, sets), 'keyframes', 'at most 32');
    expectProblem(
      packWith((p) => {
        p.root = [
          {
            type: 'rect',
            animations: new Array(9).fill({ keyframes: 'pop', on: 'miss', duration: 1 }),
          },
        ];
        p.keyframes = { pop: { '0%': { x: 1 } } };
      }),
      'root[0].animations',
      'at most 8',
    );
  });
});

describe('images and fonts', () => {
  const withImage = (change: (pack: Json) => void) =>
    packWith((p) => {
      p.assets = { frame: { file: 'images/frame.png', slice: [4, 4, 4, 4] } };
      p.root = [{ type: 'image', src: 'frame', width: 10, height: 10 }];
      change(p);
    });
  const files = ['style.json', 'images/frame.png'];

  it('accepts a listed, present and used image', () => {
    expect(
      problems(
        withImage(() => {}),
        files,
      ),
    ).toEqual([]);
  });

  it('reports a missing file, an unused image, an unlisted file and a bad slice', () => {
    expect(
      problems(
        withImage(() => {}),
        ['style.json'],
      ),
    ).toContain('assets.frame.file: images/frame.png is not in the pack');
    expect(
      problems(
        withImage((p) => (p.root = [{ type: 'rect' }])),
        files,
      ),
    ).toContain('assets.frame: is not used by the pack');
    expect(
      problems(
        withImage(() => {}),
        [...files, 'images/other.png'],
      ),
    ).toContain('images/other.png: is not listed in style.json');
    expect(
      problems(
        withImage(() => {}),
        [...files, 'scripts/run.js'],
      ),
    ).toContain('scripts/run.js: has no place in a style pack');
    expect(
      problems(
        withImage((p) => ((p.assets as Json).frame = { file: 'images/frame.png', slice: [1] })),
        files,
      ),
    ).toContain('assets.frame.slice: must be [top, right, bottom, left], pixels of the picture');
    expect(
      problems(
        withImage((p) => ((p.assets as Json).frame = { file: 'http://x/y.png' })),
        files,
      ).join('\n'),
    ).toContain('assets.frame.file');
    expect(
      problems(
        withImage((p) => ((p.assets as Json).frame = { file: 'images/a b.png' })),
        files,
      ).join('\n'),
    ).toContain('must be images/');
  });

  it('refuses two images that are the same file and more than 32 images', () => {
    const twice = withImage((p) => {
      (p.assets as Json).copy = { file: 'images/frame.png' };
      (p.root as Json[]).push({ type: 'image', src: 'copy' });
    });
    expect(problems(twice, files)).toContain('assets.copy.file: is the same file as assets.frame');
    const many = packWith((p) => {
      p.assets = Object.fromEntries(
        Array.from({ length: 33 }, (_, i) => [`a${i}`, { file: `images/a${i}.png` }]),
      );
    });
    expect(problems(many, ['style.json']).join('\n')).toContain('at most 32');
  });

  const withFont = (change: (pack: Json) => void) =>
    packWith((p) => {
      p.fonts = {
        display: {
          file: 'fonts/display.woff2',
          family: 'Display',
          weight: 700,
          license: 'OFL-1.1',
        },
      };
      p.fonts = { disp: (p.fonts as Json).display };
      p.root = [{ type: 'text', text: 'x', font: 'disp' }];
      change(p);
    });
  const fontFiles = ['style.json', 'fonts/display.woff2'];

  it('accepts a pack font and requires its licence', () => {
    expect(
      problems(
        withFont(() => {}),
        fontFiles,
      ),
    ).toEqual([]);
    expect(
      problems(
        withFont((p) => delete ((p.fonts as Json).disp as Json).license),
        fontFiles,
      ),
    ).toContain('fonts.disp.license: must be a text of 1 to 80 characters');
    expect(
      problems(
        withFont((p) => (((p.fonts as Json).disp as Json).weight = 50)),
        fontFiles,
      ).join('\n'),
    ).toContain('100 to 900');
    expect(
      problems(
        withFont((p) => (((p.fonts as Json).disp as Json).style = 'oblique')),
        fontFiles,
      ).join('\n'),
    ).toContain('normal or italic');
    expect(
      problems(
        withFont((p) => (p.root = [{ type: 'rect' }])),
        fontFiles,
      ),
    ).toContain('fonts.disp: is not used by the pack');
  });

  it('refuses a pack font named like a font the program has, and more than 4 fonts', () => {
    expect(
      problems(
        withFont(
          (p) =>
            (p.fonts = { inter: { file: 'fonts/display.woff2', family: 'A', license: 'MIT' } }),
        ),
        fontFiles,
      ).join('\n'),
    ).toContain('the name of a font the program has');
    const many = packWith((p) => {
      p.fonts = Object.fromEntries(
        Array.from({ length: 5 }, (_, i) => [
          `f${i}`,
          { file: `fonts/f${i}.ttf`, family: 'A', license: 'MIT' },
        ]),
      );
    });
    expect(problems(many).join('\n')).toContain('at most 4');
  });

  it('accepts shipped fonts, theme fonts and a font parameter', () => {
    expect(
      problems(
        packWith(
          (p) =>
            (p.root = [
              { type: 'text', text: 'x', font: 'inter' },
              { type: 'text', text: 'y', font: 'theme.numbers' },
            ]),
        ),
      ),
    ).toEqual([]);
    expect(
      problems(
        packWith((p) => {
          p.params = [{ key: 'face', kind: 'font', label: 'Font', default: 'numbers' }];
          p.root = [{ type: 'text', text: 'x', font: 'var(--face)' }];
        }),
      ),
    ).toEqual([]);
    expectProblem(
      packWith((p) => (p.root = [{ type: 'text', text: 'x', font: 'comic-sans' }])),
      'root[0].font',
      'not a value',
    );
  });

  it('makes an image parameter reference the pack images, used through the parameter', () => {
    const pack = withImage((p) => {
      p.params = [
        { key: 'picture', kind: 'image', label: 'Picture', default: 'frame', choices: ['frame'] },
      ];
      p.root = [{ type: 'image', src: 'var(--picture)', width: 10, height: 10 }];
    });
    expect(problems(pack, files)).toEqual([]);
  });
});

describe('limits', () => {
  it('refuses more than 500 nodes', () => {
    const nodes = Array.from({ length: 501 }, () => ({ type: 'rect' }));
    expectProblem(
      packWith((p) => (p.root = nodes)),
      'root',
      'more than 500',
    );
    expect(problems(packWith((p) => (p.root = nodes.slice(0, 500))))).toEqual([]);
  });

  it('refuses nesting deeper than 16 levels', () => {
    const nest = (depth: number): Json =>
      depth === 0 ? { type: 'rect' } : { type: 'group', children: [nest(depth - 1)] };
    expect(problems(packWith((p) => (p.root = [nest(14)])))).toEqual([]);
    expect(problems(packWith((p) => (p.root = [nest(16)]))).join('\n')).toContain('deeper than 16');
  });

  it('refuses a frame that could draw more than 2,000 shapes', () => {
    const repeat = (max: number, item: Json): Json => ({ type: 'repeat', count: 5, max, item });
    expect(
      problems(packWith((p) => (p.root = [repeat(200, repeat(10, { type: 'rect' }))]))),
    ).toEqual([]);
    expectProblem(
      packWith((p) => (p.root = [repeat(200, repeat(11, { type: 'rect' }))])),
      'root',
      'more than 2000',
    );
  });

  it('refuses more than 64 variables', () => {
    const vars = Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`v${index}`, '1']));
    expectProblem(
      packWith((p) => (p.vars = vars)),
      'vars',
      'at most 64',
    );
  });

  it('refuses expressions over the character, token and depth limits', () => {
    const long = `${'1 + '.repeat(200)}1`;
    expectProblem(
      packWith((p) => (p.root = [{ type: 'rect', x: long }])),
      'root[0].x',
      'longer than 512',
    );
    const tokens = `${'1+'.repeat(101)}1`.replaceAll('+', ' + ');
    expectProblem(
      packWith((p) => (p.root = [{ type: 'rect', x: tokens.slice(0, 500) }])),
      'root[0].x',
      'tokens',
    );
    const deep = `${'('.repeat(40)}1${')'.repeat(40)}`;
    expectProblem(
      packWith((p) => (p.root = [{ type: 'rect', x: deep }])),
      'root[0].x',
      'nested deeper than 32',
    );
    expect(STYLE_PACK_LIMITS.expressionDepth).toBe(32);
  });

  it('lists at most 20 errors and says how many were left out', () => {
    const nodes = Array.from({ length: 30 }, () => ({ type: 'rect', x: 'nonsense' }));
    const result = validateStylePack(
      packWith((p) => (p.root = nodes)),
      ['style.json'],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(20);
      expect(result.omitted).toBe(10);
    }
  });
});
