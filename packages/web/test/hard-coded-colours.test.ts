/// <reference types="node" />
/**
 * The interface's stylesheets write no colour out: every colour is a token, defined once in
 * `ui/tokens.css` (the same in every theme) or in the theme blocks of `ui/themes.css` (one value
 * per theme). The few exceptions are listed below, each with its reason.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const TOKENS = 'ui/tokens.css';
const THEMES = 'ui/themes.css';

/** Declarations that may still write a colour out, by file and value, with the reason. */
const COLOUR_EXCEPTIONS: readonly {
  readonly file: string;
  readonly value: string;
  readonly reason: string;
}[] = [];

/**
 * CSS's named colours, but for two rare ones (`transparent` and `currentColor` are not colours of
 * their own).
 */
const NAMED = [
  'aliceblue antiquewhite aqua aquamarine bisque black blanchedalmond blue',
  'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk',
  'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki',
  'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen',
  'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue',
  'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite',
  'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki',
  'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan',
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen',
  'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen',
  'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen',
  'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream',
  'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid',
  'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum',
  'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown',
  'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen',
  'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow',
  'yellowgreen',
  // System colours.
  'accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext',
  'field fieldtext graytext highlight highlighttext linktext mark marktext selecteditem',
  'selecteditemtext visitedtext',
].join(' ');

const COLOUR = new RegExp(
  [
    '(?<!url\\()#[0-9a-f]{3,8}\\b',
    '\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(',
    `(?<![\\w-])(?:${NAMED.split(' ').join('|')})(?![\\w(-])`,
  ].join('|'),
  'i',
);

/** A reference to a token, with or without a fallback: `var(--name)`, `var(--name, 0)`. */
const REFERENCE = /var\(\s*--[a-z0-9-]+(?:\s*,[^()]*)?\)/gi;

/**
 * Whether a declaration's value writes a colour out (custom property names don't count, and
 * neither does a colour function whose every argument is a reference to a token: the hue of a
 * mixer group is set per strip by script, its saturation and lightness are tokens).
 */
function writesColour(value: string): boolean {
  const assembled = value
    .replace(REFERENCE, '§')
    .replace(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*(?:§\s*)+\)/gi, '');
  return COLOUR.test(assembled.replace(/--[a-z0-9-]+/gi, ''));
}

/** Every `.css` file below `dir`, relative to `src/`. */
function cssFiles(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? cssFiles(`${dir}${entry.name}/`)
      : entry.name.endsWith('.css')
        ? [`${dir}${entry.name}`.slice(SRC.length)]
        : [],
  );
}

const read = (file: string): string =>
  readFileSync(`${SRC}${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * The declarations of a stylesheet: property, value, and the selector of their rule. Only
 * innermost blocks are read: the stylesheets don't nest rules.
 */
function declarations(css: string): { property: string; value: string; selector: string }[] {
  const result: { property: string; value: string; selector: string }[] = [];
  for (const rule of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    for (const match of rule[2]!.matchAll(/(-{0,2}[a-z][a-z0-9-]*)\s*:\s*([^;]+)(?:;|$)/gi)) {
      result.push({
        property: match[1]!,
        value: match[2]!.trim().replace(/\s+/g, ' '),
        selector: rule[1]!.trim().replace(/\s+/g, ' '),
      });
    }
  }
  return result;
}

describe('the colour check', () => {
  it('catches every way of writing a colour, and nothing else', () => {
    for (const value of ['#fff', '#10131A', 'rgba(0, 0, 0, 0.5)', 'hsl(230 10% 10%)', 'white']) {
      expect(writesColour(value), value).toBe(true);
    }
    expect(writesColour('0 1px 2px oklch(0.5 0.1 200)')).toBe(true);
    // A colour function of tokens only writes none; one with a number of its own does.
    expect(writesColour('hsl(var(--hue, 0) var(--saturation) var(--lightness))')).toBe(false);
    expect(writesColour('inset 0 3px 0 hsl(var(--hue) 45% var(--lightness))')).toBe(true);
    expect(writesColour('rgb(var(--ink) / 0.5)')).toBe(true);
    // light-dark() is how the tokens write the two modes; its arguments are colours.
    expect(writesColour('light-dark(#fff, #000)')).toBe(true);
    expect(writesColour('1px solid CanvasText')).toBe(true);
    expect(writesColour('color-mix(in srgb, var(--a) 84%, black 16%)')).toBe(true);
    for (const value of [
      'var(--color-grade-silver)',
      'var(--color-clip-selected-tint)',
      'transparent',
      'currentColor',
      '1px solid var(--color-border)',
      'nowrap',
      'italic',
      'pulse-red 1s infinite',
      'url(#face)',
      'tan(45deg)',
    ]) {
      expect(writesColour(value), value).toBe(false);
    }
  });
});

describe("the interface's stylesheets", () => {
  it('write no colour out, outside the tokens and the listed exceptions', () => {
    const found: string[] = [];
    for (const file of cssFiles()) {
      if (file === TOKENS || file === THEMES) continue;
      for (const { property, value } of declarations(read(file))) {
        if (!writesColour(value)) continue;
        const excepted = COLOUR_EXCEPTIONS.some((e) => e.file === file && e.value === value);
        if (!excepted) found.push(`${file}: ${property}: ${value}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('still need every exception, and give each a reason', () => {
    for (const exception of COLOUR_EXCEPTIONS) {
      const values = declarations(read(exception.file)).map((d) => d.value);
      expect(values, exception.value).toContain(exception.value);
      expect(exception.reason.length, exception.value).toBeGreaterThan(10);
    }
  });

  it('write colours in tokens.css only as token values', () => {
    const outside = declarations(read(TOKENS)).filter(
      ({ property, value }) => !property.startsWith('--') && writesColour(value),
    );
    expect(outside).toEqual([]);
  });

  it("write colours in themes.css only under a theme's selector", () => {
    const outside = declarations(read(THEMES)).filter(
      ({ selector, value }) =>
        writesColour(value) &&
        !selector
          .split(',')
          .every((s) =>
            /^(?::where\()?:root(?:\[data-theme=|:not\(\[data-theme\]\))/.test(s.trim()),
          ),
    );
    expect(outside).toEqual([]);
  });

  it('define each token in one place: tokens.css or the theme blocks, not both', () => {
    const shared = new Set(
      declarations(read(TOKENS))
        .filter(({ property, selector }) => property.startsWith('--') && selector === ':root')
        .map(({ property }) => property),
    );
    const themed = declarations(read(THEMES))
      .filter(({ property }) => property.startsWith('--'))
      .map(({ property }) => property);
    expect(themed.filter((name) => shared.has(name))).toEqual([]);
  });

  it('refer in tokens.css only to tokens of the root, which resolve the same there', () => {
    const rootTokens = new Set(
      [...declarations(read(TOKENS)), ...declarations(read(THEMES))]
        .filter(({ property }) => property.startsWith('--'))
        .map(({ property }) => property),
    );
    const local = declarations(read(TOKENS)).flatMap(({ property, value }) =>
      [...value.matchAll(/var\((--[a-z0-9-]+)/g)]
        .map((match) => match[1]!)
        .filter((name) => !rootTokens.has(name))
        .map((name) => `${property}: ${name}`),
    );
    expect(local).toEqual([]);
  });
});
