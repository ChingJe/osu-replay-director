import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkLayers } from '../check-folder-layers.mjs';
import { findImports } from '../read-imports.mjs';

const REAL_BANS = path.resolve(import.meta.dirname, '..', '..', 'packages', 'import-bans.json');

/** The tables of the made-up packages: a few folders in a few tiers each. */
const TABLES: Record<string, unknown> = {
  core: {
    topLevelFiles: 'tiered',
    tiers: [
      { name: 'leaf', folders: ['images'], files: ['types.ts'] },
      { name: 'rules', folders: ['rules'] },
      { name: 'styles', folders: ['styles'], alsoBans: ['rules'] },
      { name: 'built on styles', folders: ['edit', 'scenes'], allowedAbove: ['api*.ts'] },
      { name: 'contract', folders: ['layout'], files: ['api*.ts'] },
    ],
    entries: ['index.ts'],
  },
  server: {
    tiers: [
      { name: 'low', folders: ['fs'] },
      { name: 'high', folders: ['library'] },
    ],
    entries: ['index.ts'],
  },
  desktop: {
    tiers: [
      { name: 'low', folders: ['app'] },
      { name: 'high', folders: ['ipc'] },
    ],
    entries: ['main.ts'],
  },
  web: {
    tiers: [
      { name: 'blocks', folders: ['render'] },
      { name: 'export', folders: ['export'], files: ['export-main.ts'] },
      { name: 'screen', folders: ['studio'], interface: true },
    ],
    entries: ['main.ts', 'export-main.ts'],
  },
};

/** One file per folder of each table, so that nothing is listed but gone. */
const BASE_FILES: Record<string, string> = {
  'core/src/images/a.ts': 'export const a = 1;\n',
  'core/src/types.ts': 'export type T = 1;\n',
  'core/src/rules/a.ts': 'export const a = 1;\n',
  'core/src/styles/a.ts': 'export const a = 1;\n',
  'core/src/edit/a.ts': "import { api } from '../api.ts';\nexport const a = api;\n",
  'core/src/scenes/a.ts': 'export const a = 1;\n',
  'core/src/layout/a.ts': 'export const a = 1;\n',
  'core/src/api.ts': 'export const api = 1;\n',
  'core/src/index.ts': "export * from './api.ts';\n",
  'server/src/fs/a.ts': 'export const a = 1;\n',
  'server/src/library/a.ts': 'export const a = 1;\n',
  'server/src/index.ts': '',
  'desktop/src/app/a.ts': 'export const a = 1;\n',
  'desktop/src/ipc/a.ts': 'export const a = 1;\n',
  'desktop/src/main.ts': '',
  'web/src/render/a.ts': 'export const a = 1;\n',
  'web/src/export/a.ts': 'export const a = 1;\n',
  'web/src/studio/a.ts': 'export const a = 1;\n',
  'web/src/dom.ts': 'export const dom = 1;\n',
  'web/src/export-main.ts': '',
  'web/src/main.ts': '',
  'builtin-skin/src/generate.ts': 'export const a = 1;\n',
};

let repo = '';

const write = async (file: string, text: string) => {
  const full = path.join(repo, 'packages', file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, text);
};

beforeEach(async () => {
  repo = await mkdtemp(path.join(os.tmpdir(), 'layers-'));
  await mkdir(path.join(repo, 'packages'), { recursive: true });
  // The bans are the real ones, so that these tests also prove what the repository enforces.
  await cp(REAL_BANS, path.join(repo, 'packages', 'import-bans.json'));
  for (const [name, table] of Object.entries(TABLES)) {
    await write(`${name}/folder-tiers.json`, JSON.stringify(table));
  }
  for (const [file, text] of Object.entries(BASE_FILES)) await write(file, text);
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

const problemsOf = async () => (await checkLayers(repo, { docs: false })).problems;

/** Adds `text` as a file and returns the problems that mention it. */
async function problemsWith(file: string, text: string) {
  await write(file, text);
  const where = `packages/${file}`;
  return (await problemsOf()).filter((problem) => problem.startsWith(`${where}:`));
}

describe('the made-up repository', () => {
  it('has no problem to begin with', async () => {
    expect(await problemsOf()).toEqual([]);
  });

  it('is checked against the real bans file too', async () => {
    const bans = JSON.parse(await readFile(REAL_BANS, 'utf8'));
    expect(Object.keys(bans).sort()).toEqual(
      ['builtin-skin', 'comment', 'core', 'desktop', 'server', 'web'].sort(),
    );
  });
});

describe('the imports a source file may not have, whatever the kind of import', () => {
  const kinds = (target: string) => ({
    import: `import { a } from '${target}';`,
    'import type': `import type { a } from '${target}';`,
    'export from': `export { a } from '${target}';`,
    'export star': `export * from '${target}';`,
    'side-effect import': `import '${target}';`,
    'dynamic import': `const m = await import('${target}');`,
    'type of a dynamic import': `type M = typeof import('${target}');`,
    'import over several lines': `import {\n  a,\n  b,\n} from '${target}';`,
  });

  describe.each([
    ['core', 'core/src/rules/x.ts', '../edit/a.ts'],
    ['server', 'server/src/fs/x.ts', '../library/a.ts'],
    ['desktop', 'desktop/src/app/x.ts', '../ipc/a.ts'],
    ['web', 'web/src/render/x.ts', '../studio/a.ts'],
  ])('%s: a folder of a higher tier', (_name, file, target) => {
    for (const [kind, code] of Object.entries(kinds(target))) {
      it(`is found as an ${kind}`, async () => {
        const found = await problemsWith(file, `// header\n${code}\n`);
        expect(found).toHaveLength(1);
        expect(found[0]).toContain('higher tier');
        expect(found[0]).toContain(`:2:`);
      });
    }
  });

  it('lets a folder import its own tier, lower tiers and itself', async () => {
    expect(
      await problemsWith('core/src/edit/x.ts', "import { a } from '../scenes/a.ts';\n"),
    ).toEqual([]);
    expect(
      await problemsWith('core/src/edit/y.ts', "import { a } from '../images/a.ts';\n"),
    ).toEqual([]);
    expect(await problemsWith('core/src/edit/z.ts', "import { a } from './a.ts';\n")).toEqual([]);
  });

  it('finds a deep import and one that goes up and down again', async () => {
    const found = await problemsWith(
      'core/src/images/deep/x.ts',
      "import { a } from '../../rules/../edit/a.ts';\n",
    );
    expect(found).toHaveLength(1);
  });

  it('reads files with Windows line endings', async () => {
    const found = await problemsWith(
      'core/src/images/x.ts',
      "// c\r\nimport {\r\n  a,\r\n} from '../edit/a.ts';\r\n",
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(':2:');
  });

  it('does not count an import that is written in a comment or a string', async () => {
    const code =
      "// import { a } from '../edit/a.ts';\nconst s = \"import { a } from '../edit/a.ts'\";\n/* import('../edit/a.ts') */\n";
    expect(await problemsWith('core/src/images/x.ts', code)).toEqual([]);
  });

  it('allows what the table allows above a tier, and bans what it bans below', async () => {
    expect(await problemsWith('core/src/edit/x.ts', "import { api } from '../api.ts';\n")).toEqual(
      [],
    );
    expect(
      await problemsWith('core/src/rules/x.ts', "import { api } from '../api.ts';\n"),
    ).toHaveLength(1);
    const banned = await problemsWith(
      'core/src/styles/x.ts',
      "import { a } from '../rules/a.ts';\n",
    );
    expect(banned).toHaveLength(1);
    expect(banned[0]).toContain('the table bans it');
  });

  it('keeps a module at the top of src in its tier', async () => {
    const found = await problemsWith('core/src/types.ts', "import { a } from './rules/a.ts';\n");
    expect(found).toHaveLength(1);
  });

  it('keeps the top-level modules of the other packages free of folders', async () => {
    expect(
      await problemsWith('web/src/dom.ts', "import { a } from './studio/a.ts';\n"),
    ).toHaveLength(1);
    expect(await problemsWith('web/src/main.ts', "import { a } from './studio/a.ts';\n")).toEqual(
      [],
    );
    expect(
      await problemsWith('web/src/export-main.ts', "import { a } from './studio/a.ts';\n"),
    ).toHaveLength(1);
  });
});

describe('the packages, modules and Node.js modules a package may not import', () => {
  const FILES: Record<string, string> = {
    core: 'core/src/images/x.ts',
    server: 'server/src/fs/x.ts',
    desktop: 'desktop/src/app/x.ts',
    web: 'web/src/render/x.ts',
    'builtin-skin': 'builtin-skin/src/x.ts',
  };
  const BANNED_PACKAGES: Record<string, string[]> = {
    core: ['server', 'desktop', 'web', 'builtin-skin'],
    server: ['desktop', 'web', 'builtin-skin'],
    desktop: ['web'],
    web: ['server', 'desktop', 'builtin-skin'],
    'builtin-skin': ['core', 'server', 'desktop', 'web'],
  };

  for (const [name, banned] of Object.entries(BANNED_PACKAGES)) {
    for (const other of banned) {
      it(`${name} may not import ${other} by name, subpath or path`, async () => {
        const file = FILES[name] as string;
        for (const [i, spec] of [
          `@ord/${other}`,
          `@ord/${other}/deep/file.ts`,
          `../../../${other}/src/a.ts`,
          `../../../${other}/test/a.ts`,
        ].entries()) {
          for (const code of [
            `import { a } from '${spec}';`,
            `import type { a } from '${spec}';`,
            `const m = import('${spec}');`,
          ]) {
            const found = await problemsWith(file.replace('x.ts', `x${i}.ts`), `${code}\n`);
            expect(found, `${name}: ${code}`).toHaveLength(1);
            expect(found[0]).toContain(other);
          }
        }
      });
    }
  }

  it('lets a package import the ones it may use', async () => {
    expect(await problemsWith('server/src/fs/x.ts', "import { a } from '@ord/core';\n")).toEqual(
      [],
    );
    expect(await problemsWith('web/src/render/x.ts', "import { a } from '@ord/core';\n")).toEqual(
      [],
    );
    expect(
      await problemsWith('desktop/src/app/x.ts', "import { a } from '@ord/server';\n"),
    ).toEqual([]);
    expect(
      await problemsWith('desktop/src/app/y.ts', "import { a } from '@ord/builtin-skin';\n"),
    ).toEqual([]);
  });

  it('bans desktop from reaching builtin-skin by a path, not by name', async () => {
    const found = await problemsWith(
      'desktop/src/app/x.ts',
      "import { a } from '../../../builtin-skin/src/a.ts';\n",
    );
    expect(found).toHaveLength(1);
  });

  it('bans a package by a relative path that the resolution finds', async () => {
    const found = await problemsWith(
      'core/src/images/x.ts',
      "import { a } from '../../../web/src/a.ts';\n",
    );
    expect(found).toHaveLength(1);
  });

  for (const [name, modules] of Object.entries({
    core: ['electron', 'pixi.js'],
    server: ['electron', 'pixi.js'],
    desktop: ['pixi.js'],
    web: ['electron'],
    'builtin-skin': ['electron', 'pixi.js'],
  })) {
    for (const module of modules) {
      it(`bans ${module} in ${name}`, async () => {
        const file = FILES[name] as string;
        expect(await problemsWith(file, `import { a } from '${module}';\n`)).toHaveLength(1);
        expect(
          await problemsWith(file.replace('x.ts', 'y.ts'), `const m = import('${module}/sub');\n`),
        ).toHaveLength(1);
      });
    }
  }

  it('lets desktop import electron and web import pixi.js', async () => {
    expect(await problemsWith('desktop/src/app/x.ts', "import { app } from 'electron';\n")).toEqual(
      [],
    );
    expect(
      await problemsWith('web/src/render/x.ts', "import { Sprite } from 'pixi.js';\n"),
    ).toEqual([]);
  });

  for (const name of ['core', 'web']) {
    it(`bans a Node.js module in the source of ${name}, but not in its tests`, async () => {
      const file = FILES[name] as string;
      for (const [i, spec] of [
        'node:fs',
        'node:fs/promises',
        'fs',
        'path',
        'fs/promises',
      ].entries()) {
        expect(
          await problemsWith(file.replace('x.ts', `n${i}.ts`), `import x from '${spec}';\n`),
          spec,
        ).toHaveLength(1);
        expect(
          await problemsWith(file.replace('x.ts', `d${i}.ts`), `const m = import('${spec}');\n`),
          spec,
        ).toHaveLength(1);
      }
      expect(await problemsWith(`${name}/test/x.test.ts`, "import fs from 'node:fs';\n")).toEqual(
        [],
      );
    });
  }

  it('lets server and desktop import Node.js modules', async () => {
    expect(await problemsWith('server/src/fs/x.ts', "import fs from 'node:fs';\n")).toEqual([]);
    expect(await problemsWith('desktop/src/app/x.ts', "import path from 'path';\n")).toEqual([]);
  });

  it('bans core from importing itself by name in its source only', async () => {
    expect(
      await problemsWith('core/src/images/x.ts', "import { a } from '@ord/core';\n"),
    ).toHaveLength(1);
    expect(
      await problemsWith('core/src/images/y.ts', "import { a } from '@ord/core/sub';\n"),
    ).toHaveLength(1);
    expect(await problemsWith('core/test/x.test.ts', "import { a } from '@ord/core';\n")).toEqual(
      [],
    );
  });

  it('checks the tests of a package against the bans too', async () => {
    expect(
      await problemsWith('core/test/x.test.ts', "import { a } from '@ord/web';\n"),
    ).toHaveLength(1);
    expect(
      await problemsWith('web/test/x.test.ts', "import { a } from '../../server/src/a.ts';\n"),
    ).toHaveLength(1);
  });
});

describe('the table', () => {
  it('fails for a folder that is in no tier', async () => {
    await write('server/src/extra/a.ts', 'export const a = 1;\n');
    expect((await problemsOf()).join('\n')).toContain('packages/server/src/extra/ is in no tier');
  });

  it('fails for a module at the top of core that is in no tier', async () => {
    await write('core/src/loose.ts', 'export const a = 1;\n');
    expect((await problemsOf()).join('\n')).toContain('packages/core/src/loose.ts is in no tier');
  });

  it('fails for a folder that is in two tiers', async () => {
    const table = {
      ...(TABLES.server as object),
      tiers: [
        { name: 'a', folders: ['fs', 'library'] },
        { name: 'b', folders: ['library'] },
      ],
    };
    await write('server/folder-tiers.json', JSON.stringify(table));
    expect((await problemsOf()).join('\n')).toContain('lists "library" twice');
  });

  it('fails for a folder that is listed but gone', async () => {
    const table = {
      ...(TABLES.desktop as object),
      tiers: [{ name: 'a', folders: ['app', 'ipc', 'gone'] }],
    };
    await write('desktop/folder-tiers.json', JSON.stringify(table));
    expect((await problemsOf()).join('\n')).toContain('lists "gone", which is not a folder');
  });

  it('fails for a package that has no entry in the bans', async () => {
    await write('extra/src/a.ts', '');
    expect((await problemsOf()).join('\n')).toContain('packages/extra has no entry');
  });

  it('fails for an interface tier that is followed by one that is not', async () => {
    const table = {
      tiers: [
        { name: 'ui', folders: ['fs'], interface: true },
        { name: 'logic', folders: ['library'] },
      ],
      entries: ['index.ts'],
    };
    await write('server/folder-tiers.json', JSON.stringify(table));
    expect((await problemsOf()).join('\n')).toContain('is not an interface tier but follows one');
  });
});

describe('the paragraph of docs/architecture.md on the layers', () => {
  it('names every folder of a package', async () => {
    await mkdir(path.join(repo, 'docs'), { recursive: true });
    const paragraph = (name: string, folders: string[]) =>
      `Inside \`${name}\` the folders are layered: ${folders.map((f) => `\`${f}/\``).join(', ')}.\n\n`;
    const text =
      paragraph('core', ['images', 'rules', 'styles', 'edit', 'scenes', 'layout']).replace(
        '.\n\n',
        ' and `types.ts`, `api*.ts`.\n\n',
      ) +
      paragraph('server', ['fs']) +
      paragraph('desktop', ['app', 'ipc']) +
      paragraph('web', ['render', 'export', 'studio']);
    await writeFile(path.join(repo, 'docs', 'architecture.md'), text.replace(/\n/g, '\r\n'));
    const problems = (await checkLayers(repo)).problems;
    expect(problems).toEqual([
      'docs/architecture.md does not name the folder `library/` in its paragraph on the layers inside `server`.',
    ]);
  });
});

describe('the reader of imports', () => {
  const specifiers = (text: string, file = 'file.ts') =>
    findImports(text, file).map((found) => [found.specifier, found.line, found.kind]);

  it('reads every kind of import with its line', () => {
    const text = [
      "import a from 'one';",
      "import type { B } from 'two';",
      "export { c } from 'three';",
      "export type { D } from 'four';",
      "import 'five.css';",
      "const x = import('six');",
      'export const y = 1;',
      "import * as ns from 'seven';",
      "export * as other from 'eight';",
      'import { "a-b" as c } from \'nine\';',
      "import q = require('ten');",
      "const r = require('eleven');",
      "type T = typeof import('twelve');",
      'const t = import(`thirteen`);',
      'const u = `$' + "{import('fourteen')}`;",
    ].join('\r\n');
    expect(specifiers(text)).toEqual([
      ['one', 1, 'static'],
      ['two', 2, 'static'],
      ['three', 3, 'reexport'],
      ['four', 4, 'reexport'],
      ['five.css', 5, 'side-effect'],
      ['six', 6, 'dynamic'],
      ['seven', 8, 'static'],
      ['eight', 9, 'reexport'],
      ['nine', 10, 'static'],
      ['ten', 11, 'require'],
      ['eleven', 12, 'require'],
      ['twelve', 13, 'dynamic'],
      ['thirteen', 14, 'dynamic'],
      ['fourteen', 15, 'dynamic'],
    ]);
  });

  it('reports a computed specifier with none', () => {
    expect(specifiers('const m = import(name);\nconst t = import(`./$' + '{x}.ts`);')).toEqual([
      [null, 1, 'dynamic'],
      [null, 2, 'dynamic'],
    ]);
  });

  it('finds imports after what a lexer would take for a quote, a template or a comment', () => {
    const text = [
      'const a = s.replace(/\'/g, "\\\\\'");',
      "const b = import('first');",
      'const c = /`/;',
      "const d = import('second');",
      'const e = /^\\/*$/;',
      "const f = import('third');",
      "// import('comment');",
      'const g = "import(\'string\')";',
    ].join('\n');
    expect(specifiers(text).map((found) => found[0])).toEqual(['first', 'second', 'third']);
  });

  it('reads JSX and tells a file that cannot be parsed by its name', () => {
    expect(specifiers("import a from 'x';\nexport const v = <a.b />;", 'view.tsx')).toEqual([
      ['x', 1, 'static'],
    ]);
    expect(() => findImports('import { from', 'broken.ts')).toThrow(/broken\.ts cannot be parsed/);
  });
});

describe('what the check does with the reader', () => {
  const FILE = 'core/src/images/x.ts';

  it('finds a forbidden import behind an unclosed quote, a template and a regular expression', async () => {
    const text =
      "const a = s.replace(/'/g, \"x\");\nawait import('electron');\nconst t = `$" +
      "{import('pixi.js')}`;\n";
    const found = await problemsWith(FILE, text);
    expect(found).toHaveLength(2);
    expect(found[0]).toContain(':2:');
    expect(found[1]).toContain(':3:');
  });

  it('finds require, an import equals and a type import', async () => {
    const text =
      "import a = require('electron');\nconst r = require('electron');\ntype T = typeof import('electron');\n";
    expect(await problemsWith(FILE, text)).toHaveLength(3);
  });

  it('fails for a file that cannot be parsed, naming it', async () => {
    await write(FILE, 'import { from');
    const problems = await problemsOf();
    expect(
      problems.some(
        (p) => p.startsWith('packages/core/src/images/x.ts') && p.includes('cannot be parsed'),
      ),
    ).toBe(true);
  });

  it('counts the computed imports it cannot check', async () => {
    await write(FILE, 'export const m = (name: string) => import(name);\n');
    const { summary, problems } = await checkLayers(repo, { docs: false });
    expect(problems).toEqual([]);
    expect(summary.join('\n')).toContain('core OK (');
    expect(summary.find((line) => line.startsWith('core'))).toContain(
      '1 computed imports not checked',
    );
  });

  it('fails for a relative import that resolves to no file, and accepts a query', async () => {
    const lost = await problemsWith(FILE, "import { a } from '../edit/missing.ts';\n");
    expect(lost).toHaveLength(1);
    expect(lost[0]).toContain('resolves to no file');
    expect(await problemsWith('core/src/images/y.ts', "import { a } from './x.ts?raw';\n")).toEqual(
      [],
    );
    expect(await problemsWith('core/src/images/z.ts', "import { a } from './a';\n")).toEqual([]);
  });

  it('fails for a folder importing an entry of its package', async () => {
    const found = await problemsWith(FILE, "import { a } from '../index.ts';\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('an entry of the package');
  });

  it('fails for an allowance that no file uses', async () => {
    const table = TABLES.core as { tiers: { name: string; allowedAbove?: string[] }[] };
    const tiers = table.tiers.map((tier) =>
      tier.name === 'rules' ? { ...tier, allowedAbove: ['api*.ts'] } : tier,
    );
    await write('core/folder-tiers.json', JSON.stringify({ ...table, tiers }));
    expect((await problemsOf()).join('\n')).toContain(
      'tier "rules" allows "api*.ts", but no file of it imports one',
    );
  });
});
