// Writes docs/reference/style-pack-catalogue.md, the list of everything a style pack may read or
// call, from the tables the program checks packs against (packages/core/src/style-pack/catalogue.ts
// and limits.ts), so the reference cannot drift from the code:
//
//   node scripts/generate-catalogue-reference.mjs           # rewrite the file
//   node scripts/generate-catalogue-reference.mjs --check   # fail when the file is out of date
//
// A unit test (packages/core/test/style-pack-catalogue-reference.test.ts) runs the same check.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './lib.mjs';

const REFERENCE = path.join(root, 'docs', 'reference', 'style-pack-catalogue.md');

const catalogue = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-pack/catalogue.ts')).href
);
const { STYLE_PACK_LIMITS } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-pack/limits.ts')).href
);
const { SCENE_FIELD_TYPES } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-pack/scene-values.ts')).href
);

/** A markdown table; cells are written between backticks when `code` says so. */
function table(head, rows) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

const code = (text) => `\`${text}\``;
/** Plain code point order, so that every platform writes the same file. */
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Needs are written as a list; none as a dash. */
function needsOf(need) {
  if (need === undefined) return '-';
  return [need].flat().map(code).join(', ');
}

function valuesSection() {
  const general = [];
  const specific = [];
  for (const name of Object.keys(catalogue.VALUES)) {
    const info = catalogue.VALUES[name];
    const row = [code(name), code(info.type), needsOf(info.need)];
    if (info.scope === 'general') general.push([name, row]);
    else specific.push([name, [...row.slice(0, 1), code(info.scope), ...row.slice(1)]]);
  }
  const byName = (a, b) => byCodePoint(a[0], b[0]);
  return [
    '## Values',
    '',
    'What a pack reads in play. A **general** value can be read by any element; the application',
    'prepares what it needs (`needs`) only when a pack reads a value that depends on it.',
    '',
    table(
      ['Name', 'Type', 'Needs'],
      general.sort(byName).map(([, row]) => row),
    ),
    '',
    '### Values of one element',
    '',
    'Lists and an element’s own layout data, open only to the element named.',
    '',
    table(
      ['Name', 'Type', 'Element', 'Needs'],
      specific.sort(byName).map(([, row]) => row),
    ),
    '',
    '### Values `transition()` can smooth',
    '',
    [...catalogue.TRANSITION_VALUES].map(code).join(', '),
  ].join('\n');
}

function listsSection() {
  const parts = [
    '## List fields',
    '',
    'The fields of the items of each list value, read as `item.<field>` inside a `repeat`.',
  ];
  for (const list of Object.keys(catalogue.LIST_FIELDS)) {
    const fields = catalogue.LIST_FIELDS[list];
    parts.push(
      '',
      `### ${code(list)}`,
      '',
      table(
        ['Field', 'Type'],
        Object.keys(fields).map((field) => [code(field), code(fields[field])]),
      ),
    );
    const key = catalogue.MOVE_LISTS[list];
    if (key !== undefined) {
      parts.push('', `Moves: the \`key\` of a moving item may read ${key.map(code).join(', ')}.`);
    }
  }
  return parts.join('\n');
}

function eventsSection() {
  const rows = Object.keys(catalogue.EVENTS).map((name) => {
    const info = catalogue.EVENTS[name];
    const fields = Object.keys(info.fields);
    return [
      code(name),
      fields.length === 0 ? '-' : fields.map((f) => `${code(f)} (${info.fields[f]})`).join(', '),
      needsOf(info.need),
      info.scenes === true ? 'scenes only' : 'every element',
    ];
  });
  return [
    '## Events',
    '',
    'Start an animation (`on`), give `since()` its time and are read as `event.<field>` in the',
    'keyframes they start.',
    '',
    table(['Name', 'Fields', 'Needs', 'Open to'], rows),
  ].join('\n');
}

function themeSection() {
  return [
    '## Theme',
    '',
    table(
      ['Name', 'Type'],
      Object.keys(catalogue.THEME_NAMES).map((name) => [
        code(name),
        code(catalogue.THEME_NAMES[name]),
      ]),
    ),
  ].join('\n');
}

function sceneSection() {
  const fixed = Object.keys(catalogue.SCENE_VALUES).map((name) => [
    code(name),
    code(catalogue.SCENE_VALUES[name]),
  ]);
  const fields = Object.keys(SCENE_FIELD_TYPES)
    .sort(byCodePoint)
    .map((name) => [code(name), code(SCENE_FIELD_TYPES[name])]);
  return [
    '## Scenes',
    '',
    'A pack for a scene reads the scene’s own values instead of the play’s.',
    '',
    table(['Name', 'Type'], [...fixed, ...fields]),
  ].join('\n');
}

function functionsSection() {
  const rows = Object.keys(catalogue.FUNCTIONS).map((name) => {
    const signature = catalogue.FUNCTIONS[name];
    const args = signature.args.map((type, index) => {
      const open = signature.minArgs !== undefined && index >= signature.minArgs;
      const rest = signature.variadicFrom !== undefined && index >= signature.variadicFrom;
      return `${type}${open ? '?' : ''}${rest ? '...' : ''}`;
    });
    return [code(`${name}(${args.join(', ')})`), code(signature.result)];
  });
  return [
    '## Functions',
    '',
    'An argument marked `?` may be left out, `...` may repeat. A function called with a missing',
    'argument gives no value.',
    '',
    table(['Call', 'Result'], rows),
    '',
    `A colour stop with a position inside \`linear-gradient\` is written \`#rrggbb 80%\` (the program reads it as a call of \`${catalogue.STOP_FUNCTION}\`, which is not a function a pack writes).`,
    '',
    '### Easings',
    '',
    `${catalogue.EASING_NAMES.map(code).join(', ')}, \`cubic-bezier(a, b, c, d)\` and \`steps(n)\`.`,
  ].join('\n');
}

function limitsSection() {
  const unitOf = (name) => {
    if (name.endsWith('Bytes')) return 'bytes';
    if (name.endsWith('Chars')) return 'characters';
    if (/(Width|Height|Side)$/.test(name)) return 'pixels';
    return '';
  };
  const rows = Object.keys(STYLE_PACK_LIMITS).map((name) => [
    code(name),
    String(STYLE_PACK_LIMITS[name]),
    unitOf(name) || '-',
  ]);
  return [
    '## Limits',
    '',
    'A pack beyond any of them is refused whole when it is installed, never cut.',
    '',
    table(['Name', 'Value', 'Unit'], rows),
  ].join('\n');
}

/** The whole reference as markdown text. */
function catalogueReference() {
  return `${[
    '# Style pack catalogue',
    '',
    'Everything a style pack may read or call, with the limits it has to stay within. This file is',
    'generated from the tables the program checks packs against (`catalogue.ts` and `limits.ts` in',
    '`packages/core/src/style-pack`); do not edit it. After a change to those tables, run',
    '`npm run generate:catalogue`.',
    '',
    'Types are `number`, `boolean`, `text`, `colour`, `gradient`, `image`, `list`, `font` and',
    '`easing`; no data (`null`) is a value of every type. `needs` name what the application loads',
    'for a pack that reads the value: `performance` (the pp calculation), `online` (the osu! API),',
    '`keys` (the key presses) and `hits` (the judgements as they happen).',
    '',
    valuesSection(),
    '',
    listsSection(),
    '',
    eventsSection(),
    '',
    themeSection(),
    '',
    sceneSection(),
    '',
    functionsSection(),
    '',
    limitsSection(),
  ].join('\n')}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = catalogueReference();
  if (process.argv.includes('--check')) {
    const current = readFileSync(REFERENCE, 'utf8').replace(/\r\n/g, '\n');
    if (current !== text) {
      console.error(
        'docs/reference/style-pack-catalogue.md is out of date: run `npm run generate:catalogue`.',
      );
      process.exit(1);
    }
  } else {
    writeFileSync(REFERENCE, text);
    console.log(`Wrote ${path.relative(root, REFERENCE)}`);
  }
}
