import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CLI_USAGE,
  applicationArguments,
  parseCliArgs,
  relaunchArguments,
} from '../src/cli/cli.ts';

const cwd = path.resolve('/work');
const parse = (...argv: string[]) => parseCliArgs(argv, cwd);
const error = (...argv: string[]) => {
  const command = parse(...argv);
  if (command.kind !== 'error') throw new Error(`expected an error, got ${command.kind}`);
  return command.message;
};

describe('parseCliArgs', () => {
  it('starts the application without --export or --help', () => {
    expect(parse()).toEqual({ kind: 'app' });
    expect(parse('/some/app/folder')).toEqual({ kind: 'app' });
    expect(parse('--no-sandbox', 'file.osr')).toEqual({ kind: 'app' });
  });

  it('shows the help', () => {
    expect(parse('--help')).toEqual({ kind: 'help' });
    expect(parse('--export', '--help')).toEqual({ kind: 'help' });
    expect(CLI_USAGE).toContain(
      [
        '      writes a folder to start from: a built-in look (arc, block, hairline, arcade, riso, visor,',
        '      facet, stable-plus, showcase, no-hud, arc-vertical, block-vertical, hairline-vertical,',
        '      arcade-vertical, riso-vertical, visor-vertical, facet-vertical)',
        '      or one built-in style (builtin:combo.arc), with GUIDE.md, VALUES.md and schema/',
      ].join('\n'),
    );
    expect(CLI_USAGE).toContain('--motion-blur <frames|off>');
    expect(CLI_USAGE).toContain('--layout-preset <file|name>');
    expect(CLI_USAGE).toContain('or a built-in one');
    for (const size of ['1280x720', '3840x2160', '720x1280', '1080x1920', '2160x3840']) {
      expect(CLI_USAGE).toContain(size);
    }
  });

  it('takes the sizes of both shapes', () => {
    for (const [width, height] of [
      [1920, 1080],
      [1080, 1920],
      [2160, 3840],
    ] as const) {
      expect(parse('--export', '--resolution', `${width}X${height}`, 'a.osr')).toMatchObject({
        overrides: { resolution: { width, height } },
      });
    }
  });

  it('reads the inputs, made absolute, in order', () => {
    expect(parse('--export', 'a.osr', 'jobs/B.JSON', path.resolve('/abs/c.OSR'))).toEqual({
      kind: 'export',
      inputs: [
        path.join(cwd, 'a.osr'),
        path.join(cwd, 'jobs', 'B.JSON'),
        path.resolve('/abs/c.OSR'),
      ],
      overrides: {},
      json: false,
    });
    // After `--`, a name that looks like an option is an input.
    expect(parse('--export', '--', '--odd.osr')).toMatchObject({
      inputs: [path.join(cwd, '--odd.osr')],
    });
  });

  it('reads every option, in both spellings', () => {
    const command = parse(
      '--export',
      '--out',
      'videos',
      '--name={player} {title}',
      '--encoder',
      'ffmpeg',
      '--ffmpeg-encoder=h264_nvenc',
      '--resolution',
      '2560x1440',
      '--fps',
      '120',
      '--quality=archive',
      '--motion-blur',
      '12',
      '--layout-preset',
      'looks/Channel.ORDLAYOUT',
      '--json',
      'play.osr',
    );
    expect(command).toEqual({
      kind: 'export',
      inputs: [path.join(cwd, 'play.osr')],
      overrides: {
        out: path.join(cwd, 'videos'),
        name: '{player} {title}',
        encoder: 'ffmpeg',
        ffmpegEncoder: 'h264_nvenc',
        resolution: { width: 2560, height: 1440 },
        fps: 120,
        quality: 'archive',
        motionBlur: 12,
        layoutPreset: path.join(cwd, 'looks/Channel.ORDLAYOUT'),
      },
      json: true,
    });
    // A layout preset of the library is named, not a file.
    expect(parse('--export', '--layout-preset=My Look', 'a.osr')).toMatchObject({
      overrides: { layoutPreset: 'My Look' },
    });
    expect(error('--export', '--layout-preset', ' ', 'a.osr')).toMatch(
      /--layout-preset needs a file/,
    );
    expect(parse('--export', '--codec', 'av1', '--motion-blur=off', 'a.json')).toMatchObject({
      overrides: { codec: 'av1', motionBlur: 0 },
    });
  });

  it('names what is wrong', () => {
    expect(error('--export')).toMatch(/No input/);
    expect(error('--export', 'replay.mp4')).toMatch(/"replay.mp4" is not a .osr replay/);
    expect(error('--export', '--bogus', 'a.osr')).toBe('Unknown option --bogus.');
    expect(error('--export', 'a.osr', '--out')).toBe('--out needs a value.');
    expect(error('--export', '--fps', '50', 'a.osr')).toMatch(/--fps must be one of 30, 60/);
    expect(error('--export', '--fps', '60.0', 'a.osr')).toMatch(/--fps/);
    expect(error('--export', '--resolution', '1000x1000', 'a.osr')).toBe(
      '--resolution must be one of 1280x720, 1920x1080, 2560x1440, 3840x2160, 720x1280, 1080x1920, 1440x2560, 2160x3840 (got "1000x1000").',
    );
    expect(error('--export', '--codec', 'hevc', 'a.osr')).toMatch(
      /--codec must be one of h264, av1/,
    );
    expect(error('--export', '--encoder', 'x264', 'a.osr')).toMatch(/--encoder/);
    expect(error('--export', '--ffmpeg-encoder', 'libx265', 'a.osr')).toMatch(/--ffmpeg-encoder/);
    expect(error('--export', '--quality', 'best', 'a.osr')).toMatch(/--quality/);
    expect(error('--export', '--motion-blur', '1', 'a.osr')).toMatch(
      /--motion-blur must be off or 2 to 16/,
    );
    expect(error('--export', '--motion-blur', '17', 'a.osr')).toMatch(/--motion-blur/);
    expect(error('--export', '--name', '   ', 'a.osr')).toMatch(/--name/);
    expect(error('--export', '--name', 'x'.repeat(201), 'a.osr')).toMatch(/--name/);
    expect(error('--export', '--out', '', 'a.osr')).toMatch(/--out/);
    expect(error('--export', '--fps', '30', '--fps', '60', 'a.osr')).toBe('--fps is given twice.');
    expect(error('--export', '--json=yes', 'a.osr')).toBe('--json takes no value.');
    expect(error('--export', '--encoder', 'ffmpeg', '--codec', 'h264', 'a.osr')).toMatch(/--codec/);
    expect(
      error('--export', '--encoder', 'webcodecs', '--ffmpeg-encoder', 'libx264', 'a.osr'),
    ).toMatch(/--ffmpeg-encoder/);
    expect(error('--export', '--codec', 'h264', '--ffmpeg-encoder', 'libx264', 'a.osr')).toMatch(
      /different encoders/,
    );
  });

  it('passes over the runtime’s switches', () => {
    expect(
      parse(
        '--no-sandbox',
        '--export',
        '--disable-gpu',
        '--enable-logging=stderr',
        '--inspect=0',
        '--inspect-brk',
        '--remote-debugging-port=0',
        '--remote-debugging-pipe',
        'a.osr',
      ),
    ).toEqual({ kind: 'export', inputs: [path.join(cwd, 'a.osr')], overrides: {}, json: false });
    // After `--` nothing is a switch.
    expect(error('--export', '--', '--no-sandbox')).toMatch(/not a .osr replay/);
  });

  it('takes a value starting with -- only after =', () => {
    expect(error('--export', '--out', '--json', 'a.osr')).toMatch(
      /--out needs a value \(write --out=--json/,
    );
    expect(parse('--export', '--out=--odd', 'a.osr')).toMatchObject({
      overrides: { out: path.join(cwd, '--odd') },
    });
    expect(parse('--export', '--name', '-x-', 'a.osr')).toMatchObject({
      overrides: { name: '-x-' },
    });
  });

  it('takes options only with --export', () => {
    expect(error('--help', '--bogus')).toBe('Unknown option --bogus.');
  });
});

describe('applicationArguments', () => {
  it('takes what follows the executable of a packaged application', () => {
    expect(applicationArguments(['/opt/app', '--export', 'a.osr'], false)).toEqual([
      '--export',
      'a.osr',
    ]);
  });

  it('takes what follows the application’s path, after any runtime switches', () => {
    expect(applicationArguments(['electron', '.', '--export', 'a.osr'], true)).toEqual([
      '--export',
      'a.osr',
    ]);
    expect(
      applicationArguments(
        ['electron', '--inspect=0', '--remote-debugging-port=0', 'dist/main.js', '--export'],
        true,
      ),
    ).toEqual(['--export']);
    expect(applicationArguments(['electron', '--no-sandbox'], true)).toEqual([]);
  });
});

describe('relaunchArguments', () => {
  const program = '/app/osu-replay-director';

  it('keeps the runtime and launcher switches', () => {
    const argv = [
      program,
      '--user-data-dir=/data',
      '--mute-audio',
      '--ozone-platform=x11',
      '--no-sandbox',
      '--remote-debugging-port=0',
    ];
    expect(relaunchArguments(argv, false)).toEqual(argv.slice(1));
  });

  it('keeps a settings folder with spaces in it as one argument', () => {
    const argv = [program, '--user-data-dir=/my data/with spaces'];
    expect(relaunchArguments(argv, false)).toEqual(['--user-data-dir=/my data/with spaces']);
  });

  it('drops a switch it does not know', () => {
    expect(relaunchArguments([program, '--surprise', '--other=1', '--mute-audio'], false)).toEqual([
      '--mute-audio',
    ]);
  });

  it('drops an export with its options, values and files', () => {
    const argv = [program, '--export', 'a.osr', '--out', 'videos', '--fps=60', '--json'];
    expect(relaunchArguments(argv, false)).toEqual([]);
  });

  it('drops a style command and a file the system passed', () => {
    expect(relaunchArguments([program, '--style-check', '/looks/a'], false)).toEqual([]);
    expect(relaunchArguments([program, '/replays/a.osr'], false)).toEqual([]);
  });

  it('keeps the folder of the application when Electron runs it from there', () => {
    const argv = ['electron', '--ozone-platform=x11', '/repo/desktop', '--export', 'a.osr'];
    expect(relaunchArguments(argv, true)).toEqual(['--ozone-platform=x11', '/repo/desktop']);
  });

  it('gives nothing for a plain start', () => {
    expect(relaunchArguments([program], false)).toEqual([]);
  });
});
