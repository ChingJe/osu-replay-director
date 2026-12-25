import { afterEach, expect, it, vi } from 'vitest';
import { importDroppedFiles } from '../src/shell/screen/library-input.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

afterEach(() => vi.unstubAllGlobals());

it('imports the other files of a drop when one project file is refused', async () => {
  installFakeDom();
  vi.stubGlobal('window', {
    setTimeout: () => 0,
    clearTimeout: () => {},
    ord: {
      dropProjectFile: async (file: File) =>
        file.name === 'broken.ordproject'
          ? { ok: false, error: { code: 'INVALID_CALL', message: 'Not a file.' } }
          : { ok: true, value: `project ${file.name}` },
      dropFiles: async (files: File[]) => ({
        ok: true,
        value: files.map((file) => ({ ok: true, name: file.name, token: `file ${file.name}` })),
      }),
    },
  });
  const projects: string[] = [];
  const imported: string[][] = [];

  await importDroppedFiles(
    ['broken.ordproject', 'map.osz', 'good.ordproject'].map((name) => new File(['x'], name)),
    {
      project: (token) => void projects.push(token),
      files: async (tokens) => void imported.push(tokens),
    },
  );

  expect(projects).toEqual(['project good.ordproject']);
  expect(imported).toEqual([['file map.osz']]);
  expect(allOf(FakeElement.body, '.toast').map((toast) => toast.textContent)).toEqual([
    expect.stringMatching(/^broken\.ordproject: /),
  ]);
});
