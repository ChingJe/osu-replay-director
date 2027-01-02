// Writes docs/reference/style-pack-catalogue.md, the list of everything a style pack may read or
// call, from the tables the program checks packs against (packages/core/src/style-packs/catalogue.ts,
// catalogue-values.ts, catalogue-lists.ts, catalogue-functions.ts and limits.ts), so the reference
// cannot drift from the code:
//
//   node scripts/generate-catalogue-reference.mjs           # rewrite the file
//   node scripts/generate-catalogue-reference.mjs --check   # fail when the file is out of date
//
// `--file <path>` writes or checks another file than the reference (the test of `--check` uses it).
//
// A unit test (scripts/test/style-pack-catalogue-reference.test.ts) runs the same check.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './lib.mjs';

const fileArgument = process.argv.indexOf('--file');
/** The module that carries `VALUES.md`'s text, which `--style-new` writes into a folder. */
const VALUES_MODULE = path.join(root, 'packages', 'core', 'src', 'style-folders', 'values-text.ts');
const SCHEMA_FILE = path.join(root, 'docs', 'reference', 'style-pack.schema.json');
const SCHEMA_MODULE = path.join(
  root,
  'packages',
  'core',
  'src',
  'style-folders',
  'style-schema-text.ts',
);
const REFERENCE =
  fileArgument >= 0
    ? path.resolve(process.argv[fileArgument + 1] ?? '')
    : path.join(root, 'docs', 'reference', 'style-pack-catalogue.md');

const catalogue = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/catalogue.ts')).href
);
const { VALUES } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/catalogue-values.ts')).href
);
const lists = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/catalogue-lists.ts')).href
);
const {
  FONT_SINCE,
  FORMAT_VERSION_3,
  FORMAT_VERSION_5,
  FORMAT_VERSION_6,
  STYLE_PACK_FORMAT_VERSION,
} = await import(pathToFileURL(path.join(root, 'packages/core/src/style-packs/types.ts')).href);
const { FOLLOW_SINCE } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/follow-names.ts')).href
);
const functions = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/catalogue-functions.ts')).href
);
const { STYLE_PACK_LIMIT_INFO } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/styles/style-pack-limits.ts')).href
);
const {
  SCENE_FIELD_TYPES,
  SCENE_FIELD_NOTES,
  SCENE_GENERAL_VALUES,
  SCENE_TEXT_INFO,
  SCENE_VALUE_INFO,
  sceneName,
} = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/scene-names.ts')).href
);

const { COMPARED_VALUES, SIDED_SCENE_NAMES } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/sided-scene-names.ts')).href
);

const { sceneText } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/scenes/scene-data.ts')).href
);
const { SAMPLE_SCENE_DATA } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/scenes/sample-scene-data.ts')).href
);
const { FAILED: FAILED_SCENE_DATA } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-folders/card-states.ts')).href
);

const { THUMBNAIL_GENERAL_VALUES, THUMBNAIL_VALUE_INFO } = await import(
  pathToFileURL(path.join(root, 'packages/core/src/style-packs/thumbnail-names.ts')).href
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

/** The unit column of a row: the unit, or a dash. */
const unitOf = (info) => info.unit ?? '-';

function valuesSection() {
  const general = [];
  const specific = [];
  for (const name of Object.keys(VALUES)) {
    const info = VALUES[name];
    // A value a later version added says so, as a field of a list does (the follow values come
    // with `follow` itself and say so there).
    const needsVersion =
      info.since !== undefined && info.since !== FOLLOW_SINCE
        ? ` Needs \`formatVersion\` ${info.since}.`
        : '';
    const row = [
      code(name),
      code(info.type),
      unitOf(info),
      needsOf(info.need),
      `${info.description}${needsVersion}`,
    ];
    if (info.scope === 'general') general.push([name, row]);
    else specific.push([name, [row[0], code(info.scope), ...row.slice(1)]]);
  }
  const byName = (a, b) => byCodePoint(a[0], b[0]);
  return [
    '## Values',
    '',
    'What a pack reads in play. A **general** value can be read by any element; the application',
    'prepares what it needs (`needs`) only when a pack reads a value that depends on it. A',
    'value with no data is no value (`null`); a pack decides what to show then.',
    '',
    table(
      ['Name', 'Type', 'Unit', 'Needs', 'Meaning'],
      general.sort(byName).map(([, row]) => row),
    ),
    '',
    '### Values of one element',
    '',
    'Lists and an element’s own layout data, open only to the element named.',
    '',
    table(
      ['Name', 'Element', 'Type', 'Unit', 'Needs', 'Meaning'],
      specific.sort(byName).map(([, row]) => row),
    ),
    '',
    '### Values `transition()` can smooth',
    '',
    [...catalogue.TRANSITION_VALUES].map(code).join(', '),
    '',
    '### Names that are not play values',
    '',
    'Read like values, but from the element itself, not from the play. `--name` reads a parameter',
    'or variable of the pack, and an easing name (see Easings) is a value of type `easing`.',
    '',
    table(
      ['Name', 'Type', 'Unit', 'Open in', 'Meaning'],
      [
        ...Object.keys(catalogue.OWN_VALUES).map((name) => {
          const info = catalogue.OWN_VALUES[name];
          return [code(name), code(info.type), unitOf(info), info.where, info.description];
        }),
        ...Object.keys(catalogue.ENDS_INFO).map((name) => {
          const info = catalogue.ENDS_INFO[name];
          return [
            code(name),
            code(info.type),
            unitOf(info),
            'the `before` and `after` points of a polygon',
            info.description,
          ];
        }),
      ],
    ),
  ].join('\n');
}

/** What a pack of a version needs of the program besides understanding the version, by version. */
const VERSION_NEEDS = new Map([
  [3, 'osu-replay-director 0.3.0 or later'],
  [4, 'osu-replay-director 0.4.0 or later'],
  [5, 'osu-replay-director 0.4.0 or later'],
  [6, 'osu-replay-director 0.5.0 or later'],
]);

/** What each format version added to what a pack may read, after the first, as markdown. */
function versionAdditions() {
  const added = new Map();
  for (const list of Object.keys(lists.LIST_FIELD_SINCE)) {
    if (list === 'follow.rows') continue;
    for (const [field, since] of Object.entries(lists.LIST_FIELD_SINCE[list])) {
      added.set(since, [...(added.get(since) ?? []), `\`item.${field}\` of \`${list}\``]);
    }
  }
  // The values a later version added (`play.hasModIcons`, `leaderboard.rowMods`).
  const values = { ...VALUES, ...SCENE_VALUE_INFO, ...THUMBNAIL_VALUE_INFO };
  for (const [name, { since }] of Object.entries(values)) {
    if (since === undefined || since === FOLLOW_SINCE) continue;
    added.set(since, [...(added.get(since) ?? []), code(name)]);
  }
  for (const [name, { since }] of Object.entries(functions.FUNCTIONS)) {
    if (since !== undefined) added.set(since, [...(added.get(since) ?? []), code(`${name}()`)]);
  }
  for (const [name, { since }] of Object.entries(catalogue.THEME_INFO)) {
    if (since !== undefined) added.set(since, [...(added.get(since) ?? []), code(name)]);
  }
  // The window a leaderboard pack's `follow` gives comes whole with the option itself.
  const followValues = Object.keys(VALUES).filter((name) => VALUES[name].since === FOLLOW_SINCE);
  added.set(FOLLOW_SINCE, [
    ...(added.get(FOLLOW_SINCE) ?? []),
    `\`follow\` of a leaderboard pack with the values it opens (${followValues.map(code).join(', ')}) and the fields of \`follow.rows\``,
  ]);
  // Version 3 added no name a pack reads: it opened properties of the text node, which the JSON
  // schema describes, and the fonts of `FONT_SINCE`.
  const fonts = Object.entries(FONT_SINCE).filter(([, since]) => since === FORMAT_VERSION_3);
  added.set(FORMAT_VERSION_3, [
    ...(added.get(FORMAT_VERSION_3) ?? []),
    ...(fonts.length === 0
      ? []
      : [`the font${fonts.length === 1 ? '' : 's'} ${fonts.map(([id]) => code(id)).join(', ')}`]),
    'the properties `overflow`, `textEdge`, `fitSpacing` and `endBefore` of a text, `slant` of its `plate` and `stepped` of a polygon',
  ]);
  added.set(FORMAT_VERSION_5, [
    ...(added.get(FORMAT_VERSION_5) ?? []),
    '`orientation` of a style made for vertical videos',
    '`onChip` of a text',
    '`shadowIsPrint` of a text',
    '`outlineEdge` of a rectangle, ellipse or polygon',
  ]);
  added.set(FORMAT_VERSION_6, [
    ...(added.get(FORMAT_VERSION_6) ?? []),
    '`under` of a parameter',
    '`optional` of a child of a row that hugs and has `fitWidth`',
    '`scene.fade`',
    'an expression as `scene.out`',
    'the element types `character` and `comparison`',
    '`plays` of a card for videos of two plays, and what it reads of each',
    '`play.unstableRate` of a card',
    '`balance` of a text',
  ]);
  return added;
}

/** The description of `formatVersion` in the JSON Schema: every version's additions, from the same table as the reference. */
function formatVersionDescription() {
  const added = versionAdditions();
  const versions = [...added.keys()].sort((a, b) => a - b);
  const lines = versions.map(
    (since) => `version ${since} adds ${added.get(since).join(', ').replaceAll('`', '')}`,
  );
  const needs = [...VERSION_NEEDS].map(
    ([version, what]) => `a pack of version ${version} needs ${what}`,
  );
  return `The version of the format the pack is written for. A pack may only use what its version has: ${lines.join('; ')}. ${needs.join('; ').replace(/^a/, 'A')}.`;
}

/** The JSON Schema file's text with the description of `formatVersion` the tables give (the rest as it is written). */
function schemaFileText() {
  const description = /("formatVersion": \{\n\s+"description": )"(?:[^"\\]|\\.)*"/;
  const raw = readFileSync(SCHEMA_FILE, 'utf8');
  if (!description.test(raw))
    throw new Error('The description of formatVersion is not in the schema file');
  return raw.replace(
    description,
    (_, head) => `${head}${JSON.stringify(formatVersionDescription())}`,
  );
}

/** What each format version added to what a pack may read, after the first. */
function versionsSection() {
  const added = versionAdditions();
  return [
    '## Format versions',
    '',
    `\`formatVersion\` in \`style.json\` says which version of this format the pack is written for, from 1 to ${STYLE_PACK_FORMAT_VERSION}. A pack of an older version is read and drawn as it always was; a pack that uses something added by a later version than its own is refused.`,
    '',
    '- Version 1: everything in this reference that no version below adds.',
    ...[...added.keys()]
      .sort((a, b) => a - b)
      .map(
        (since) =>
          `- Version ${since} adds ${added.get(since).join(', ')}${VERSION_NEEDS.has(since) ? `; a pack of this version needs ${VERSION_NEEDS.get(since)}` : ''}.`,
      ),
  ].join('\n');
}

function listsSection() {
  const parts = [
    '## List fields',
    '',
    'The fields of the items of each list value, read as `item.<field>` inside a `repeat`.',
  ];
  for (const list of Object.keys(lists.LIST_FIELD_INFO)) {
    const fields = lists.LIST_FIELD_INFO[list];
    parts.push(
      '',
      `### ${code(list)}`,
      '',
      table(
        ['Field', 'Type', 'Unit', 'Meaning'],
        Object.keys(fields).map((field) => [
          code(field),
          code(fields[field].type),
          unitOf(fields[field]),
          fields[field].since === undefined
            ? fields[field].description
            : `${fields[field].description} Needs \`formatVersion\` ${fields[field].since}.`,
        ]),
      ),
    );
    const key = lists.MOVE_LISTS[list];
    if (key !== undefined) {
      parts.push('', `Moves: the \`key\` of a moving item may read ${key.map(code).join(', ')}.`);
    }
  }
  return parts.join('\n');
}

function eventsSection() {
  const rows = Object.keys(catalogue.EVENTS).map((name) => {
    const info = catalogue.EVENTS[name];
    const fields = Object.keys(info.fieldInfo);
    return [
      code(name),
      info.description,
      fields.length === 0
        ? '-'
        : fields
            .map((f) => {
              const one = info.fieldInfo[f];
              const unit = one.unit === undefined ? '' : `, ${one.unit}`;
              return `${code(f)} (${one.type}${unit}): ${one.description}`;
            })
            .join('<br>'),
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
    table(['Name', 'When', 'Fields', 'Needs', 'Open to'], rows),
  ].join('\n');
}

function themeSection() {
  return [
    '## Theme',
    '',
    table(
      ['Name', 'Type', 'Unit', 'Meaning'],
      Object.keys(catalogue.THEME_INFO).map((name) => {
        const info = catalogue.THEME_INFO[name];
        const needsVersion =
          info.since === undefined ? '' : ` Needs \`formatVersion\` ${info.since}.`;
        return [code(name), code(info.type), unitOf(info), `${info.description}${needsVersion}`];
      }),
    ),
  ].join('\n');
}

function sceneSection() {
  const row = (name, type, info) => [
    code(name),
    code(type),
    unitOf(info),
    needsOf(sceneName(name)?.need),
    info.description,
  ];
  const fixed = Object.keys(SCENE_VALUE_INFO).map((name) =>
    row(name, SCENE_VALUE_INFO[name].type, SCENE_VALUE_INFO[name]),
  );
  const fields = Object.keys(SCENE_FIELD_TYPES)
    .sort(byCodePoint)
    .map((name) => row(name, SCENE_FIELD_TYPES[name], SCENE_FIELD_NOTES[name]));
  // Each text with what the program writes for the made-up play the previews use (a failed one
  // for the fields only a failed play has), so the example is the program's own.
  const texts = Object.keys(SCENE_TEXT_INFO)
    .sort(byCodePoint)
    .map((name) => {
      const field = name.slice(0, -'.text'.length);
      const example =
        sceneText(SAMPLE_SCENE_DATA, field) ?? sceneText(FAILED_SCENE_DATA, field) ?? null;
      const info = SCENE_TEXT_INFO[name];
      return row(name, info.type, {
        ...info,
        description:
          example === null ? info.description : `${info.description} Example: ${code(example)}.`,
      });
    });
  return [
    '## Scenes',
    '',
    'A pack for a scene (`playerCard`, `beatmapCard`, `results`) reads the scene’s own values below,',
    'the theme, its parameters and its box, and of the values of a play only the ones that do not',
    `change during it: ${[...SCENE_GENERAL_VALUES].map(code).join(', ')}. Any other value of a play`,
    '(`hp`, `combo`, `time`…) and every event of a play is refused in a scene, as is `transition()`;',
    'the scene’s events are `scene.enter` and `scene.exit`. Where a scene field has the name of a play',
    'value (`beatmap.bpm`, `play.mods`), a scene reads the scene field, which is fixed for the whole',
    'scene; the tempo that changes during a play is `beat.bpm`. The fields below are the raw values',
    '(a number, or a text for those that are written as one, no value when the data is missing); the',
    'text each is written as on the cards is the `<field>.text` below. A `.text` value already carries',
    'its unit and signs (`x`, `pp`, `%`, `#`, `ms`, `px`, `h`): write `{play.pp.text}`, not',
    '`{play.pp.text}pp`. Each example is what the program writes for the made-up play of the previews.',
    '',
    table(['Name', 'Type', 'Unit', 'Needs', 'Meaning'], [...fixed, ...fields, ...texts]),
    '',
    '### Cards of two plays',
    '',
    `A card with \`"plays": 2\` (\`formatVersion\` ${FORMAT_VERSION_6} or later) is for a video of two plays. It reads what is`,
    'above, where a name of a play or a player is of the video’s first play, and these values of each',
    'play with its side before the name: `left.` or `right.`, above or below in a vertical video. A',
    'person chooses which play is on the left, and the values follow. What is above says what each',
    'value is.',
    '',
    `- As above: ${SIDED_SCENE_NAMES.map(code).join(', ')}.`,
    `- As a comparison reads them: ${COMPARED_VALUES.map(code).join(', ')}. The pp of a failed play is what it had when it failed, and the score is out of a million for both plays. Each client counts its own score, so \`play.score\` has no side.`,
  ].join('\n');
}

function thumbnailSection() {
  const rows = Object.keys(THUMBNAIL_VALUE_INFO).map((name) => [
    code(name),
    code(THUMBNAIL_VALUE_INFO[name].type),
    unitOf(THUMBNAIL_VALUE_INFO[name]),
    THUMBNAIL_VALUE_INFO[name].since === undefined
      ? THUMBNAIL_VALUE_INFO[name].description
      : `${THUMBNAIL_VALUE_INFO[name].description} Needs \`formatVersion\` ${THUMBNAIL_VALUE_INFO[name].since}.`,
  ]);
  return [
    '## Thumbnails',
    '',
    'A pack for a thumbnail (`thumbnail`) is a still picture of 1280 × 720: it has no time, no',
    'animations and no keyframes. It reads the values below, the theme, its parameters and its box,',
    `and of the values of a play only ${[...THUMBNAIL_GENERAL_VALUES].map(code).join(', ')}; the pictures`,
    '`player.avatar` and `beatmap.background` have no value when the thumbnail has none. Any other value',
    'of a play (`hp`, `combo`, `time`…), the clock and the fields of a scene, every event, `since()` and',
    '`transition()` are refused. The `token.…` values are the texts of the thumbnail’s own texts, so a',
    'text typed in the thumbnail’s Data tab reaches the pack.',
    '',
    table(['Name', 'Type', 'Unit', 'Meaning'], rows),
  ].join('\n');
}

function functionsSection() {
  const rows = Object.keys(functions.FUNCTIONS).map((name) => {
    const signature = functions.FUNCTIONS[name];
    const args = signature.args.map((type, index) => {
      const open = signature.minArgs !== undefined && index >= signature.minArgs;
      const rest = signature.variadicFrom !== undefined && index >= signature.variadicFrom;
      return `${type}${open ? '?' : ''}${rest ? '...' : ''}`;
    });
    return [code(`${name}(${args.join(', ')})`), code(signature.result), signature.description];
  });
  return [
    '## Functions',
    '',
    `${functions.OPERATORS_TEXT} A number with ${code('%')} is a fraction (${code('50%')} is 0.5): only ${code('"50%"')} written alone as the ${code('x')}, ${code('y')}, ${code('width')} or ${code('height')} of a node, or of a step of its keyframes, is a share of the parent’s box (in ${code('origin')}, of the node’s own), so ${code('"100% - 8"')} is 1 − 8 = −7.`,
    '',
    'An argument marked `?` may be left out, `...` may repeat. A function called with a missing',
    'argument gives no value.',
    '',
    table(['Call', 'Result', 'Meaning'], rows),
    '',
    `A colour stop with a position inside \`linear-gradient\` or \`radial-gradient\` is written \`#rrggbb 80%\` (the program reads it as a call of \`${functions.STOP_FUNCTION}\`, which is not a function a pack writes).`,
    '',
    '### Easings',
    '',
    `${functions.EASING_NAMES.map(code).join(', ')}, \`cubic-bezier(a, b, c, d)\`, \`steps(n)\` and the back curves with an overshoot of their own, \`in-back(s)\`, \`out-back(s)\` and \`in-out-back(s)\` (s a number written out, 0 to 10; the bare names use 1.70158).`,
  ].join('\n');
}

function limitsSection() {
  const rows = Object.keys(STYLE_PACK_LIMIT_INFO).map((name) => {
    const info = STYLE_PACK_LIMIT_INFO[name];
    return [code(name), String(info.value), unitOf(info), info.description];
  });
  return [
    '## Limits',
    '',
    'A pack beyond any of them is refused whole when it is installed, never cut, but for',
    '`frameNodes`, `framePoints` and `frameWork`: a frame beyond one of them leaves out the',
    'element, which is not drawn. A limit with no unit counts things.',
    '',
    table(['Name', 'Value', 'Unit', 'Limits'], rows),
  ].join('\n');
}

/** The first lines of the reference as it is published. */
const PUBLISHED_HEAD = [
  '# Style pack catalogue',
  '',
  'Everything a style pack may read or call, with the limits it has to stay within. This file is',
  'generated from the tables the program checks packs against (`catalogue.ts`,',
  '`catalogue-functions.ts` and `limits.ts` in `packages/core/src/style-packs`); do not edit it.',
  'After a change to those tables, run `npm run generate:catalogue`.',
];

/** The first lines of `VALUES.md`, the copy a folder of styles carries. */
const VALUES_HEAD = [
  '# Values, functions and limits',
  '',
  'Everything a style may read or call, with the limits it has to stay within, as this version of',
  'the program knows them. The check (`--style-check`) refuses a name that is not listed here.',
];

/** The whole reference as markdown text. */
function catalogueReference(head = PUBLISHED_HEAD) {
  return `${[
    ...head,
    '',
    'Types are `number`, `boolean`, `text`, `colour`, `gradient`, `image`, `list`, `font` and',
    '`easing`; no data (`null`) is a value of every type. `needs` name what the application loads',
    'for a pack that reads the value: `performance` (the pp calculation), `online` (the osu! API),',
    '`keys` (the key presses) and `hits` (the judgements as they happen).',
    '',
    versionsSection(),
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
    thumbnailSection(),
    '',
    functionsSection(),
    '',
    limitsSection(),
  ].join('\n')}\n`;
}

/** The module's text: the values file as one constant. */
function valuesModule() {
  return `// Generated by scripts/generate-catalogue-reference.mjs (npm run generate:catalogue); do not edit.\n/** The text of VALUES.md in a folder of styles. */\nexport const VALUES_TEXT = ${JSON.stringify(catalogueReference(VALUES_HEAD))};\n`;
}

/** The module's text: the public JSON Schema of `style.json` as one constant (core imports no file outside its folder). */
function schemaModule() {
  return `// Generated by scripts/generate-catalogue-reference.mjs (npm run generate:catalogue); do not edit.\n/** The text of schema/style.schema.json in a folder of styles (docs/reference/style-pack.schema.json). */\nexport const STYLE_SCHEMA_TEXT = ${JSON.stringify(`${JSON.stringify(JSON.parse(schemaFileText()), null, 2)}\n`)};\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = catalogueReference();
  // The module is checked and written with the reference itself, not with another file.
  const modules =
    fileArgument >= 0
      ? []
      : [
          [VALUES_MODULE, valuesModule()],
          [SCHEMA_FILE, schemaFileText()],
          [SCHEMA_MODULE, schemaModule()],
        ];
  if (process.argv.includes('--check')) {
    const current = readFileSync(REFERENCE, 'utf8').replace(/\r\n/g, '\n');
    const stale = [
      ...(current === text ? [] : [REFERENCE]),
      ...modules
        .filter(([file, wanted]) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== wanted)
        .map(([file]) => file),
    ];
    if (stale.length > 0) {
      console.error(
        `${stale.map((file) => path.relative(root, file)).join(', ')} is out of date: run \`npm run generate:catalogue\`.`,
      );
      process.exit(1);
    }
  } else {
    writeFileSync(REFERENCE, text);
    console.log(`Wrote ${path.relative(root, REFERENCE)}`);
    for (const [file, wanted] of modules) {
      writeFileSync(file, wanted);
      console.log(`Wrote ${path.relative(root, file)}`);
    }
  }
}
