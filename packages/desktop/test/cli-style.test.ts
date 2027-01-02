import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLI_USAGE, parseCliArgs } from '../src/cli/cli.ts';
import { builtinLookNames, guideText, newFolder } from '@ord/core/style-commands';
import { fakeBuiltinPictures } from '../../../test-support/builtin-pictures.ts';
import { KNOWN_STYLE_WARNINGS } from '../../../test-support/style-warning-allowlist.ts';
import { checkStyleTarget, osuFoldersOf } from '@ord/server';
import { runStyleCheck, runStyleNew, runStylePack } from '../src/cli/style-cli.ts';
import { previewPlan } from '../src/cli/style-preview-job.ts';

const cwd = path.resolve('/work');
const parse = (...argv: string[]) => parseCliArgs(argv, cwd);
const message = (...argv: string[]) => {
  const command = parse(...argv);
  if (command.kind !== 'error') throw new Error(`expected an error, got ${command.kind}`);
  return command.message;
};

describe('the arguments of the style commands', () => {
  it('reads --style-check with a path', () => {
    expect(parse('--style-check', 'looks/mine')).toEqual({
      kind: 'style-check',
      target: path.join(cwd, 'looks', 'mine'),
      json: false,
    });
    expect(parse('--style-check=a.ordstyle', '--json')).toEqual({
      kind: 'style-check',
      target: path.join(cwd, 'a.ordstyle'),
      json: true,
    });
  });

  it('reads --style-preview with its options', () => {
    expect(parse('--style-preview', 'x', '--out', 'pics', '--only', 'combo', '--json')).toEqual({
      kind: 'style-preview',
      target: path.join(cwd, 'x'),
      out: path.join(cwd, 'pics'),
      only: 'combo',
      json: true,
    });
    expect(parse('--style-preview', 'x')).toMatchObject({ out: null, only: null });
  });

  it('reads --style-pack with where the file goes', () => {
    expect(parse('--style-pack', 'mine')).toEqual({
      kind: 'style-pack',
      target: path.join(cwd, 'mine'),
      out: null,
      json: false,
    });
    expect(parse('--style-pack', 'mine', '--out', 'file.ordstyle', '--json')).toMatchObject({
      out: path.join(cwd, 'file.ordstyle'),
      json: true,
    });
  });

  it('reads --style-new with where it starts from', () => {
    expect(parse('--style-new', 'fresh', '--from', 'arc')).toEqual({
      kind: 'style-new',
      folder: path.join(cwd, 'fresh'),
      from: 'arc',
      json: false,
    });
  });

  it('refuses wrong arguments in words', () => {
    expect(message('--style-check')).toBe('--style-check needs a value.');
    expect(message('--style-check', '--json')).toContain('needs a value');
    expect(message('--style-check', 'x', '--only', 'combo')).toBe(
      '--only is not an option of --style-check.',
    );
    expect(message('--style-new', 'x')).toBe('--style-new needs --from <look or style>.');
    expect(message('--style-check', 'a', '--style-preview', 'b')).toContain('Give one command');
    expect(message('--style-check', 'a', '--export')).toContain('Give one command');
    expect(message('--style-check', 'a', '--nope')).toBe(
      '--nope is not an option of --style-check.',
    );
    expect(message('--style-check', 'a', 'b')).toContain('is not an option');
    expect(message('--style-preview', 'x', '--out', 'a', '--out', 'b')).toBe(
      '--out is given twice.',
    );
  });

  it('keeps --help for the help, and lists the commands in it, how to run them and where they need a display', () => {
    expect(parse('--style-check', 'x', '--help')).toEqual({ kind: 'help' });
    for (const flag of [
      '--style-check',
      '--style-preview',
      '--style-new',
      '--style-pack',
      '--only',
      '--from',
    ]) {
      expect(CLI_USAGE).toContain(flag);
    }
    expect(CLI_USAGE).toContain('xvfb-run');
    expect(CLI_USAGE).toContain('start /wait');
    expect(CLI_USAGE).toContain('-preview" added');
  });
});

describe('the guide and the command line', () => {
  it('the guide names the flags the command line has, and no other', () => {
    for (const kind of ['style', 'look'] as const) {
      // `var(--key)` reads an option of a style; it is no flag.
      const flags = new Set(
        guideText(kind)
          .replace(/var\(--[a-z]+\)/g, '')
          .match(/--[a-z][a-z-]*/g),
      );
      expect([...flags].sort()).toEqual([
        '--from',
        '--json',
        '--only',
        '--out',
        '--ozone-platform',
        '--style-check',
        '--style-new',
        '--style-pack',
        '--style-preview',
      ]);
      for (const flag of flags) expect(CLI_USAGE, flag).toContain(flag);
    }
  });
});

describe('the commands', () => {
  let root: string;
  const out: string[] = [];
  const err: string[] = [];
  const io = { stdout: (line: string) => out.push(line), stderr: (line: string) => err.push(line) };
  const noOsu = { refuse: async () => {} };
  let builtinStyles: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ord-style-cli-'));
    builtinStyles = path.join(root, 'builtin-styles');
    out.length = 0;
    err.length = 0;
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes a folder of one built-in style under a name of its own, and it passes its check', async () => {
    const folder = path.join(root, 'small');
    expect(
      await runStyleNew(
        { kind: 'style-new', folder, from: 'builtin:score.small', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(0);
    const style = JSON.parse(await readFile(path.join(folder, 'style.json'), 'utf-8')) as {
      name: string;
    };
    expect(style.name).toBe('Small text (copy)');
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: false }, io)).toBe(0);
  });

  it('writes the pictures of a built-in style that has some beside it', async () => {
    await fakeBuiltinPictures(root);
    const folder = path.join(root, 'girl');
    const from = 'builtin:character.horns';
    const made = { osuFolders: noOsu, builtinStyles };
    expect(await runStyleNew({ kind: 'style-new', folder, from, json: true }, made, io)).toBe(0);
    const files = (JSON.parse(out[0]!) as { files: string[] }).files;
    const pictures = files.filter((file) => file.startsWith('images/'));
    expect(pictures.length).toBeGreaterThan(20);
    expect((await readdir(path.join(folder, 'images'))).sort()).toEqual(
      pictures.map((file) => path.basename(file)),
    );
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: false }, io)).toBe(0);
  });

  it('writes a look folder that passes its own check, and says so', async () => {
    const folder = path.join(root, 'arc');
    expect(
      await runStyleNew(
        { kind: 'style-new', folder, from: 'arc', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(0);
    const names = await readdir(folder);
    expect(names).toEqual(
      expect.arrayContaining([
        'layout.json',
        'GUIDE.md',
        'VALUES.md',
        'schema',
        'styles',
        'cards',
        'thumbnail',
      ]),
    );
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: false }, io)).toBe(0);
    expect(out.join('\n')).toContain('is sound: look folder');
    expect(out.filter((line) => line.startsWith('Warning'))).toEqual([]);
  });

  it('writes every built-in look as a folder that passes, with only the known warnings', async () => {
    for (const name of builtinLookNames()) {
      const folder = path.join(root, name);
      expect(
        await runStyleNew(
          { kind: 'style-new', folder, from: name, json: false },
          { osuFolders: noOsu, builtinStyles },
          io,
        ),
      ).toBe(0);
      // Each style of the folder is a built-in pack under the id of the folder's namespace.
      const expected: string[] = [];
      const { elements } = JSON.parse(await readFile(path.join(folder, 'layout.json'), 'utf8')) as {
        elements: Record<string, { options?: Record<string, unknown> }>;
      };
      const files = await readdir(folder, { recursive: true });
      for (const file of files.filter((entry) => path.basename(entry) === 'style.json')) {
        const { id, type } = JSON.parse(await readFile(path.join(folder, file), 'utf8')) as {
          id: string;
          type: string;
        };
        const pack = id.replace(/^mine:/, 'builtin:');
        for (const known of KNOWN_STYLE_WARNINGS.filter((entry) => entry.pack === pack)) {
          const { unlessOption } = known;
          if (unlessOption !== undefined && elements[type]?.options?.[unlessOption] === true)
            continue;
          expected.push(`Warning: ${file.split(path.sep).join('/')}: ${known.message}`);
        }
      }
      out.length = 0;
      expect(await runStyleCheck({ kind: 'style-check', target: folder, json: false }, io)).toBe(0);
      const warnings = out.filter((line) => line.startsWith('Warning'));
      expect({ name, warnings: warnings.sort() }).toEqual({ name, warnings: expected.sort() });
    }
  });

  it('warns, and still passes and packs, a look named as a built-in look; a $schema path of before is accepted', async () => {
    const folder = path.join(root, 'named');
    expect(
      await runStyleNew(
        { kind: 'style-new', folder, from: 'arc', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(0);
    const layoutFile = path.join(folder, 'layout.json');
    const layout = JSON.parse(await readFile(layoutFile, 'utf8')) as Record<string, unknown>;
    expect(layout.name).toBe('Arc (copy)');
    layout.name = 'Arc';
    await writeFile(layoutFile, JSON.stringify(layout));
    // A folder written before the paths were relative to each file.
    const comboFile = path.join(folder, 'styles', 'combo', 'style.json');
    const combo = JSON.parse(await readFile(comboFile, 'utf8')) as Record<string, unknown>;
    combo.$schema = 'schema/style.schema.json';
    await writeFile(comboFile, JSON.stringify(combo));
    const warning =
      'Warning: layout.json: name: is the name of the built-in look "Arc": the preset would be listed under the same name. Give the look a name of its own.';
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: false }, io)).toBe(0);
    expect(out).toContain(warning);
    expect(out.join('\n')).toContain('is sound: look folder');
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: true }, io)).toBe(0);
    expect(JSON.parse(out[0]!)).toMatchObject({
      ok: true,
      warnings: [{ file: 'layout.json', path: 'name', text: warning.slice('Warning: '.length) }],
    });
    out.length = 0;
    const file = path.join(root, 'named.ordlayout');
    expect(
      await runStylePack(
        { kind: 'style-pack', target: folder, out: file, json: false },
        { appVersion: '0.0.0', osuFolders: noOsu },
        io,
      ),
    ).toBe(0);
    expect(out).toContain(warning);
    expect(out[0]).toContain('Wrote ');
  });

  it('refuses a folder that is not empty and an unknown start', async () => {
    await writeFile(path.join(root, 'file.txt'), 'x');
    expect(
      await runStyleNew(
        { kind: 'style-new', folder: root, from: 'arc', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(2);
    expect(err.join('\n')).toContain('is not empty');
    err.length = 0;
    expect(
      await runStyleNew(
        { kind: 'style-new', folder: path.join(root, 'n'), from: 'nope', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(2);
    expect(err.join('\n')).toContain('is not a built-in look');
  });

  it('writes nothing in an osu! folder, whatever the settings say of it', async () => {
    const settings = path.join(root, 'settings');
    const osu = path.join(root, 'osu');
    await mkdir(settings);
    await mkdir(path.join(osu, 'Skins'), { recursive: true });
    await mkdir(path.join(osu, 'Songs'));
    await writeFile(
      path.join(settings, 'local-sources.json'),
      JSON.stringify({
        version: 1,
        stable: { mode: 'manual', path: osu },
        lazer: { mode: 'off' },
      }),
    );
    const osuFolders = osuFoldersOf(settings, false);
    const inside = path.join(osu, 'Skins', 'mine');
    const command = { kind: 'style-new', folder: inside, from: 'arc', json: false } as const;
    expect(await runStyleNew(command, { osuFolders, builtinStyles }, io)).toBe(2);
    expect(err.join('\n')).toContain('inside an osu! folder');

    err.length = 0;
    const folder = path.join(root, 'small');
    const from = 'builtin:score.small';
    expect(
      await runStyleNew(
        { kind: 'style-new', folder, from, json: false },
        { osuFolders, builtinStyles },
        io,
      ),
    ).toBe(0);
    const file = path.join(osu, 'Skins', 'small.ordstyle');
    expect(
      await runStylePack(
        { kind: 'style-pack', target: folder, out: file, json: false },
        { appVersion: '0.0.0', osuFolders },
        io,
      ),
    ).toBe(2);
    expect(err.join('\n')).toContain('inside an osu! folder');
    expect(await readdir(path.join(osu, 'Skins'))).toEqual([]);
  });

  it('warns of a shape drawn outside the box, and still passes', async () => {
    const folder = path.join(root, 'ruled');
    expect(
      await runStyleNew(
        { kind: 'style-new', folder, from: 'builtin:score.small', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(0);
    const file = path.join(folder, 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as {
      box: { width: number; height: number };
      root: unknown[];
    };
    const { width, height } = manifest.box;
    // A line along the bottom edge: half of its 4 px is below the box.
    manifest.root.push({
      type: 'polygon',
      id: 'rule',
      points: [
        [2, height],
        [width - 2, height],
      ],
      close: 'none',
      stroke: { width: 4, colour: '#ffffff' },
    });
    await writeFile(file, JSON.stringify(manifest));
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: false }, io)).toBe(0);
    const warnings = out.filter((line) => line.startsWith('Warning: '));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^Warning: style\.json: the polygon "rule" is drawn 2 px past the bottom edge of the style's box/,
    );
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: true }, io)).toBe(0);
    expect(JSON.parse(out[0]!)).toMatchObject({
      ok: true,
      warnings: [{ file: 'style.json', path: null, text: warnings[0]!.slice('Warning: '.length) }],
    });
  });

  it('exits 1 with every problem, as data with --json, and 2 for a path that is not there', async () => {
    const folder = path.join(root, 'style');
    expect(
      await runStyleNew(
        { kind: 'style-new', folder, from: 'builtin:combo.arc', json: false },
        { osuFolders: noOsu, builtinStyles },
        io,
      ),
    ).toBe(0);
    const file = path.join(folder, 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    manifest.name = '';
    manifest.version = '1';
    await writeFile(file, JSON.stringify(manifest));
    out.length = 0;
    expect(await runStyleCheck({ kind: 'style-check', target: folder, json: true }, io)).toBe(1);
    const report = JSON.parse(out[0]!) as {
      ok: boolean;
      problems: { file: string; text: string }[];
    };
    expect(report.ok).toBe(false);
    expect(report.problems.map((problem) => problem.text)).toEqual([
      'style.json: name: must be a text of 1 to 40 characters',
      'style.json: version: must be a version such as 1.0.0',
    ]);
    expect(
      await runStyleCheck(
        { kind: 'style-check', target: path.join(root, 'missing'), json: false },
        io,
      ),
    ).toBe(2);
  });
});

describe('what --style-preview draws', () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'ord-style-plan-'));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it.each([
    ['arc', 'horizontal'],
    ['arc-vertical', 'vertical'],
    ['block-vertical', 'vertical'],
    ['hairline-vertical', 'vertical'],
    ['arcade-vertical', 'vertical'],
    ['riso-vertical', 'vertical'],
    ['visor-vertical', 'vertical'],
    ['facet-vertical', 'vertical'],
  ])('draws the whole picture of the look %s in a %s frame', async (from, shape) => {
    const made = newFolder(from);
    if ('error' in made) throw new Error(made.error);
    for (const [name, text] of made.files) {
      const file = path.join(folder, ...name.split('/'));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    const check = await checkStyleTarget(folder, true);
    expect(check.problems).toEqual([]);
    expect(previewPlan(check.folder!, null).job.shape).toBe(shape);
  });

  it('plans every state of every style of a look, with the files it serves from memory', async () => {
    const made = newFolder('arc');
    if ('error' in made) throw new Error(made.error);
    for (const [name, text] of made.files) {
      const file = path.join(folder, ...name.split('/'));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    const check = await checkStyleTarget(folder, true);
    expect(check.problems).toEqual([]);
    const plan = previewPlan(check.folder!, null);
    // One whole picture of the elements, and each style in several states.
    expect(plan.job.whole.length).toBeGreaterThan(5);
    const states = new Set(
      plan.job.cases.filter((c) => c.style === 'styles/combo').map((c) => c.state),
    );
    expect([...states]).toEqual(expect.arrayContaining(['start', 'ordinary', 'combo-break']));
    for (const style of plan.job.styles) {
      // Every style the folder holds is served by its hash; none needs a file it lacks.
      expect(style.sha256).not.toBeNull();
      expect(plan.served.get(style.sha256!)!.files.has('style.json')).toBe(true);
    }
    expect(
      previewPlan(check.folder!, 'combo').job.cases.every((c) => c.style === 'styles/combo'),
    ).toBe(true);
  });
});
