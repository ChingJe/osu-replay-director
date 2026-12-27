// Writes site/reference/third-party-licences.md, the list of third-party code and files that end up
// in the built user manual, with each licence text. The versions and texts are read from the
// installed packages, so the page follows the dependency tree:
//
//   node scripts/generate-site-licences.mjs                # rewrite the page
//   node scripts/generate-site-licences.mjs --check        # fail when the page is out of date
//   node scripts/generate-site-licences.mjs --audit-bundle # fail when the built site contains a
//                                                          # package that BUNDLED does not list
//
// `--file <path>` writes or checks another file than the page (the test of `--check` uses it).
// Which packages the site bundles is not derivable from package.json (VitePress ships its own
// dependencies inside the client), so BUNDLED is a list kept by hand and `--audit-bundle` proves it:
// it builds the site into a temporary folder with source maps and reads the package of every
// module that went into the client chunks. A unit test runs both checks.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './lib.mjs';

const fileArgument = process.argv.indexOf('--file');
const PAGE =
  fileArgument >= 0
    ? path.resolve(process.argv[fileArgument + 1] ?? '')
    : path.join(root, 'site', 'reference', 'third-party-licences.md');

const { REPO_URL } = await import(
  pathToFileURL(path.join(root, 'site', '.vitepress', 'site-config.ts')).href
);

const siteRequire = createRequire(path.join(root, 'package.json'));

/**
 * The npm packages whose code is in the built site's scripts (found with `--audit-bundle`): the Vue
 * runtime, the VitePress client, and what the default theme's search box and layout use.
 */
export const BUNDLED = [
  'vitepress',
  '@vue/reactivity',
  '@vue/runtime-core',
  '@vue/runtime-dom',
  '@vue/shared',
  '@vueuse/core',
  '@vueuse/integrations',
  '@vueuse/shared',
  'focus-trap',
  'mark.js',
  'minisearch',
  'tabbable',
];

/** The faces the site takes from the app; the licence of each is beside its files. */
const APP_FONTS = [
  {
    name: 'Saira Semi Condensed',
    licence: 'SairaSemiCondensed-LICENSE.txt',
    copyright: 'Copyright 2016 The Saira Project Authors',
  },
  {
    name: 'JetBrains Mono',
    licence: 'JetBrainsMono-LICENSE.txt',
    copyright: 'Copyright 2020 The JetBrains Mono Project Authors',
  },
];

/** Folder of an installed package (the workspace hoists every dependency of the site to the root). */
function packageFolder(name) {
  return path.join(root, 'node_modules', ...name.split('/'));
}

function licenceFile(folder) {
  const file = readdirSync(folder).find((name) => /^licen[cs]e(\.(md|txt))?$/i.test(name));
  if (!file) throw new Error(`no licence file in ${folder}`);
  return path.join(folder, file);
}

const normalise = (text) => text.replace(/\r\n/g, '\n').trim();

/** The `## Inter` entry of VitePress's own notices file: the font files of the default theme. */
function interNotice() {
  const notices = normalise(
    readFileSync(path.join(packageFolder('vitepress'), 'THIRD-PARTY-NOTICES.md'), 'utf8'),
  );
  const start = notices.indexOf('\n## Inter\n');
  if (start < 0) throw new Error('VitePress no longer lists Inter in its notices');
  const rest = notices.slice(start + 1);
  const end = rest.indexOf('\n## ', 3);
  const lines = (end < 0 ? rest : rest.slice(0, end)).split('\n').filter((l) => l.startsWith('>'));
  return lines
    .map((line) => line.replace(/^> ?/, ''))
    .join('\n')
    .trim();
}

/** The licence of the icons VitePress draws itself (Lucide, ISC); the package ships no copy. */
const LUCIDE_LICENCE = `ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;

function copyrightLine(text) {
  return (
    text
      .split('\n')
      .find((line) => /copyright/i.test(line))
      ?.trim() ?? ''
  );
}

/** One row per package; packages with the same licence text share one section below the table. */
function build() {
  const rows = [];
  const sections = new Map();
  const add = (name, version, licence, text, note, copyright) => {
    const body = normalise(text);
    rows.push({ name, version, licence, copyright: copyright ?? copyrightLine(body), note });
    const section = sections.get(body) ?? { licence, names: [], body };
    section.names.push(name);
    sections.set(body, section);
  };

  for (const name of BUNDLED) {
    const folder = packageFolder(name);
    const { version, license } = JSON.parse(
      readFileSync(path.join(folder, 'package.json'), 'utf8'),
    );
    add(name, version, license, readFileSync(licenceFile(folder), 'utf8'), 'script');
  }
  const vitepress = JSON.parse(
    readFileSync(path.join(packageFolder('vitepress'), 'package.json'), 'utf8'),
  );
  add('Inter', 'as subsetted by VitePress', 'OFL-1.1', interNotice(), 'font files');
  for (const { name, licence, copyright } of APP_FONTS) {
    const text = readFileSync(path.join(root, 'packages/web/src/fonts', licence), 'utf8');
    add(name, 'as in the app', 'OFL-1.1', text, 'font files', copyright);
  }
  add(
    'Lucide',
    'icons drawn by VitePress',
    'ISC',
    LUCIDE_LICENCE,
    'icons in the style sheet',
    'Copyright (c) Lucide Contributors, and Cole Bemis (Feather)',
  );
  const simpleIcons = JSON.parse(
    readFileSync(path.join(packageFolder('@iconify-json/simple-icons'), 'package.json'), 'utf8'),
  );
  rows.push({
    name: 'Simple Icons (the GitHub mark)',
    version: simpleIcons.version,
    licence: simpleIcons.license,
    copyright: 'Dedicated to the public domain; no notice is required',
    note: 'icon in the style sheet',
  });

  const lines = [
    '---',
    'title: Third-party licences',
    '---',
    '',
    '<!-- Generated by scripts/generate-site-licences.mjs (`npm run generate:site-licences`); do not edit by hand. -->',
    '',
    '# Third-party licences',
    '',
    'This site is built with [VitePress](https://vitepress.dev/) ' +
      `${vitepress.version}. The scripts, style sheets and fonts it sends to your browser contain the third-party software listed below, each under its own licence. The user manual's own text is released under the [MIT licence](${REPO_URL}/blob/main/LICENSE). The licences of the program itself and of what it ships are in its [third-party notices](${REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md).`,
    '',
    '| Package | Version | Licence | In the site as | Copyright |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.name} | ${r.version} | ${r.licence} | ${r.note} | ${r.copyright.replace(/\|/g, '\\|')} |`,
    ),
    '',
    '## Licence texts',
    '',
  ];
  for (const { licence, names, body } of sections.values()) {
    lines.push(`### ${names.join(', ')} (${licence})`, '', '````text', body, '````', '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** Builds the site with source maps into a temporary folder; returns the packages in the client. */
async function bundledPackages() {
  const { build: buildSite } = await import(pathToFileURL(siteRequire.resolve('vitepress')).href);
  const out = mkdtempSync(path.join(tmpdir(), 'site-licences-'));
  try {
    await buildSite(path.join(root, 'site'), { outDir: out, sourcemap: true, logLevel: 'silent' });
    const found = new Set();
    const maps = [];
    const walk = (folder) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.js.map')) maps.push(full);
      }
    };
    walk(out);
    for (const map of maps) {
      for (const source of JSON.parse(readFileSync(map, 'utf8')).sources) {
        const at = source.lastIndexOf('node_modules/');
        if (at < 0) continue;
        const parts = source.slice(at + 'node_modules/'.length).split('/');
        found.add(parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]);
      }
    }
    return [...found].sort();
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

if (process.argv.includes('--audit-bundle')) {
  const found = await bundledPackages();
  const missing = found.filter((name) => !BUNDLED.includes(name));
  const unused = BUNDLED.filter((name) => !found.includes(name));
  if (missing.length > 0 || unused.length > 0) {
    console.error(
      `The built site's packages differ from BUNDLED in scripts/generate-site-licences.mjs.\n` +
        `  in the site but not listed: ${missing.join(', ') || '-'}\n` +
        `  listed but not in the site: ${unused.join(', ') || '-'}`,
    );
    process.exit(1);
  }
  console.log(`BUNDLED matches the built site (${found.length} packages).`);
} else {
  const page = build();
  if (process.argv.includes('--check')) {
    let current = '';
    try {
      current = readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
    } catch {}
    if (current !== page) {
      console.error(`${PAGE} is out of date; run \`npm run generate:site-licences\`.`);
      process.exit(1);
    }
  } else {
    writeFileSync(PAGE, page);
  }
}
