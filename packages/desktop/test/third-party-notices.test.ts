/**
 * `THIRD_PARTY_NOTICES.md` lists the version of every npm runtime dependency and of the .NET
 * helper's direct packages. A dependency update that does not touch the notices fails here, so
 * the file cannot drift from `package-lock.json` and `Directory.Packages.props`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const repoFile = (relative: string): string =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');

const notices = repoFile('THIRD_PARTY_NOTICES.md');

/** The text of the section that starts at the heading `heading`, up to the next `## ` heading. */
function section(heading: string): string {
  const start = notices.indexOf(`\n${heading}\n`);
  expect(start, `heading "${heading}" in the notices`).toBeGreaterThanOrEqual(0);
  const rest = notices.slice(start + heading.length + 2);
  const end = rest.search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The table rows of `text` as cell lists (the header and separator rows included). */
function tableRows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .slice(1, line.lastIndexOf('|'))
        .split('|')
        .map((cell) => cell.trim()),
    );
}

/** The package name a first cell links to: the npm name is the repository's last path segment. */
function lockName(cell: string, versions: ReadonlyMap<string, string>): string | null {
  const label = /^\[([^\]]+)\]/.exec(cell)?.[1];
  if (label === undefined) return null;
  const candidates = [label, label.toLowerCase()];
  const repoPath = /\]\(https:\/\/github\.com\/([^)]+)\)/.exec(cell)?.[1];
  if (repoPath !== undefined) candidates.push(repoPath.split('/').pop() ?? '');
  return candidates.find((name) => versions.has(name)) ?? null;
}

/** Version of an npm package in the lock file's root `node_modules` folder. */
function lockVersions(): Map<string, string> {
  const lock = JSON.parse(repoFile('package-lock.json')) as {
    packages: Record<string, { version?: string }>;
  };
  const versions = new Map<string, string>();
  for (const [key, entry] of Object.entries(lock.packages)) {
    const match = /^node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(key);
    if (match?.[1] !== undefined && entry.version !== undefined) {
      versions.set(match[1], entry.version);
    }
  }
  return versions;
}

describe('THIRD_PARTY_NOTICES.md', () => {
  it('lists the lock file version of every npm runtime dependency', () => {
    const versions = lockVersions();
    const rows = tableRows(section('## Runtime dependencies')).filter((cells) =>
      (cells[0] ?? '').startsWith('['),
    );
    expect(rows.length).toBeGreaterThan(10);
    const problems: string[] = [];
    for (const cells of rows) {
      const version = cells[1] ?? '';
      // A row without a version of its own (bundled with Electron) says so with a dash.
      if (version === '—') continue;
      const name = lockName(cells[0] ?? '', versions);
      if (!/^\d+\.\d+\.\d+$/.test(version)) {
        problems.push(`${cells[0]}: "${version}" is neither a plain version nor a dash`);
      } else if (name === null) {
        problems.push(`${cells[0]}: not found in package-lock.json`);
      } else if (versions.get(name) !== version) {
        problems.push(`${name}: notices say ${version}, lock says ${versions.get(name)}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('has a row for every runtime dependency of the packages that ship', () => {
    const shipped = [
      'package.json',
      ...['core', 'server', 'web', 'desktop'].map((n) => `packages/${n}/package.json`),
    ];
    const needed = new Set<string>(['electron']);
    for (const file of shipped) {
      const manifest = JSON.parse(repoFile(file)) as { dependencies?: Record<string, string> };
      for (const name of Object.keys(manifest.dependencies ?? {})) {
        if (!name.startsWith('@ord/')) needed.add(name);
      }
    }
    const versions = lockVersions();
    const listed = new Set<string>();
    for (const cells of tableRows(section('## Runtime dependencies'))) {
      const name = lockName(cells[0] ?? '', versions);
      if (name !== null) listed.add(name);
    }
    expect([...needed].filter((name) => !listed.has(name))).toEqual([]);
  });

  it('lists the version of the helper packages that Directory.Packages.props pins', () => {
    const props = repoFile('helpers/ord-helper/Directory.Packages.props');
    const pinned = new Map<string, string>();
    for (const match of props.matchAll(/<PackageVersion Include="([^"]+)" Version="([^"]+)"/g)) {
      pinned.set(match[1] ?? '', match[2] ?? '');
    }
    // Packages that ship, with the text that identifies their row in the notices; the other
    // pinned packages are excluded from the build or test-only and are described in prose.
    const shipped: Record<string, string> = {
      Realm: '[Realm .NET]',
      'ppy.osu.Game.Rulesets.Osu': '`ppy.osu.Game.Rulesets.Osu`',
    };
    const helperRows = tableRows(section('## The .NET helper'));
    for (const [pkg, needle] of Object.entries(shipped)) {
      const row = helperRows.find((cells) => (cells[0] ?? '').includes(needle));
      expect(row, `row of ${pkg}`).toBeDefined();
      expect(row?.[1], pkg).toBe(pinned.get(pkg));
    }
  });
});
