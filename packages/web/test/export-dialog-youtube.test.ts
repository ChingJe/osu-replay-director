/** "YouTube files" in the export dialog: what it says, warns of, sends and keeps. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportSettingsChoice } from '../src/prefs/export-prefs.ts';
import { openExportDialog } from '../src/export-ui/export-dialog.ts';
import type { ThumbnailLack } from '../src/export-ui/youtube-row.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { nextTurn, until } from '../../../test-support/timing.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

const FILES = { files: { png: new Uint8Array([1]), text: 'Title' }, warning: null };

let asked: [string, unknown][];
let lacking: ThumbnailLack | null;
let reads: boolean[];

beforeEach(() => {
  installFakeDom();
  asked = [];
  reads = [];
  lacking = null;
  vi.stubGlobal('window', {
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    ord: {
      on: () => () => {},
      invoke: async (name: string, request: unknown) => {
        asked.push([name, request]);
        if (name === 'export.enqueue') return { ok: true, value: { fileName: 'Song.mp4' } };
        return { ok: false, error: { code: 'NOT_FOUND', message: 'no' } };
      },
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

function open(on: boolean) {
  const kept: ExportSettingsChoice[] = [];
  const maker = {
    read: vi.fn(async (again: boolean) => {
      reads.push(again);
      return lacking;
    }),
    make: vi.fn(async (): Promise<typeof FILES | null> => FILES),
    dispose: vi.fn(),
  };
  const job = sampleExportJob();
  job.output.fileNameTemplate = 'Song';
  void openExportDialog(job, {
    marks: { in: null, out: null, end: 1000 },
    youtube: { on, maker },
    remember: (choice) => kept.push(choice),
    openMixer: () => {},
    missing: () => ({ files: [] }) as never,
    replace: async () => null,
  });
  return { kept, maker };
}

const one = (selector: string): FakeElement => FakeElement.body.querySelector(selector)!;
const toggle = (): FakeElement => one('[data-switch="export-youtube-files"]');
const preview = (): string => one('[data-export-preview]').textContent;
const warning = (): FakeElement => one('[data-export-youtube-warning]');
const queued = () => asked.find(([name]) => name === 'export.enqueue')?.[1] as object;

describe('YouTube files in the export dialog', () => {
  it('is off as the settings say, reads nothing, and adds nothing to the job', async () => {
    const { kept, maker } = open(false);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(preview()).toBe('Song.mp4');
    one('[data-export-action="export"]').click();
    await until(() => kept.length > 0);
    expect(queued()).not.toHaveProperty('youtube');
    expect(kept[0]!.youtubeFiles).toBe(false);
    expect(maker.read).not.toHaveBeenCalled();
    expect(maker.make).not.toHaveBeenCalled();
    expect(maker.dispose).toHaveBeenCalled();
  });

  it('names the files, sends them with the job and is kept once exported', async () => {
    const { kept } = open(false);
    toggle().click();
    expect(preview()).toBe('Song.mp4 + .png + .txt');
    expect(kept).toEqual([]);
    one('[data-export-action="export"]').click();
    await until(() => kept.length > 0);
    expect(queued()).toMatchObject({ youtube: FILES });
    expect(kept[0]!.youtubeFiles).toBe(true);
  });

  it('is not kept when the dialog is cancelled', () => {
    const { kept } = open(false);
    toggle().click();
    one('[data-export-action="cancel"]').click();
    expect(kept).toEqual([]);
    expect(queued()).toBeUndefined();
  });

  it('gets ready before the job is queued, and Cancel then queues and keeps nothing', async () => {
    const { kept, maker } = open(true);
    let made!: () => void;
    maker.make.mockReturnValue(new Promise((resolve) => (made = () => resolve(FILES))));
    const start = one('[data-export-action="export"]');
    start.click();
    await until(() => maker.make.mock.calls.length > 0);
    expect(start.disabled).toBe(true);
    expect(start.textContent).toBe('Preparing…');
    expect(one('.export-form').inert).toBe(true);
    expect(one('[data-export-action="cancel"]').disabled).toBe(false);
    one('[data-export-action="cancel"]').click();
    made();
    await until(() => maker.dispose.mock.calls.length > 0);
    await nextTurn();
    await nextTurn();
    expect(queued()).toBeUndefined();
    expect(kept).toEqual([]);
    expect(FakeElement.body.textContent).not.toContain('Queued');
  });

  it('queues nothing and stays open when the user does not export without a skin of the thumbnail', async () => {
    const { kept, maker } = open(true);
    maker.make.mockResolvedValueOnce(null);
    const start = one('[data-export-action="export"]');
    start.click();
    await until(() => maker.make.mock.calls.length > 0 && !start.disabled);
    expect(start.textContent).toBe('Export');
    expect(one('.export-form').inert).toBe(false);
    expect(queued()).toBeUndefined();
    start.click();
    await until(() => kept.length > 0);
    expect(queued()).toMatchObject({ youtube: FILES });
  });

  it('can be exported again when the files could not be made', async () => {
    const { kept, maker } = open(true);
    maker.make.mockRejectedValueOnce(new Error('No memory.'));
    const start = one('[data-export-action="export"]');
    start.click();
    await until(() => !one('.export-error').hidden);
    expect(start.textContent).toBe('Export');
    expect(start.disabled).toBe(false);
    expect(one('.export-form').inert).toBe(false);
    expect(kept).toEqual([]);
  });

  it('says that only a picture is missing when the values are there', async () => {
    lacking = 'pictures';
    open(true);
    await until(() => !warning().hidden);
    expect(warning().textContent).toBe(
      'A picture of the thumbnail could not be read. The video and the text are not affected; the thumbnail will be drawn without it.Try again',
    );
  });

  it('warns when the thumbnail’s data cannot be read, tries again, and exports all the same', async () => {
    lacking = 'values';
    const { kept } = open(true);
    await until(() => !warning().hidden);
    expect(warning().textContent).toBe(
      'The thumbnail’s data could not be read. The video is not affected; the thumbnail and the text will lack its values.Try again',
    );
    expect(one('[data-export-action="export"]').disabled).toBe(false);
    toggle().click();
    expect(warning().hidden).toBe(true);
    toggle().click();
    expect(warning().hidden).toBe(false);
    const retry = one('[data-export-youtube-retry]');
    retry.click();
    expect(retry.textContent).toBe('Trying…');
    await until(() => retry.textContent === 'Try again');
    expect(warning().hidden).toBe(false);
    lacking = null;
    retry.click();
    await until(() => warning().hidden);
    expect(reads.filter(Boolean).length).toBe(2);
    lacking = 'values';
    one('[data-export-action="export"]').click();
    await until(() => kept.length > 0);
    expect(queued()).toHaveProperty('youtube');
  });
});
