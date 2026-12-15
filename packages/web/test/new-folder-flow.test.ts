// What the dialogs that make a new style folder share: an answer that comes too late is dropped,
// the start shown is taken back before the step and shown again when it fails.
import { describe, expect, it } from 'vitest';
import type { StyleFolderState } from '@ord/core';
import type { ProjectMark, StyleLinks } from '../src/project/style-links.ts';
import { NewFolderFlow } from '../src/studio/style/new-folder-flow.ts';
import type { FolderStep } from '../src/studio/style/new-folder-flow.ts';

const MARK: ProjectMark = { away: 0, whose: null };
const STATE = { link: 'folder' } as StyleFolderState;

/** The page's links and the dialog's preview, as one log of what was done in what order. */
function setup(here = true) {
  const log: string[] = [];
  const links = {
    here: () => MARK,
    isHere: () => here,
    discard: async (link: string) => void log.push(`discard ${link}`),
    adopt: (state: StyleFolderState) => void log.push(`adopt ${state.link}`),
  } as unknown as StyleLinks;
  const flow = new NewFolderFlow(links, {
    show: () => log.push('show'),
    takeBack: () => log.push('takeBack'),
  });
  return { flow, log };
}

const ended = (log: string[], step: FolderStep) => async (): Promise<FolderStep> => {
  log.push('step');
  return step;
};

describe('NewFolderFlow', () => {
  it('takes the start back, follows the link, then makes the step, and says to close', async () => {
    const { flow, log } = setup();
    expect(await flow.finish(STATE, flow.here(), ended(log, 'done'))).toBe(true);
    expect(log).toEqual(['takeBack', 'adopt folder', 'step']);
  });

  it('does not close for a step that says the page was left', async () => {
    const { flow, log } = setup();
    expect(await flow.finish(STATE, flow.here(), ended(log, 'left'))).toBe(false);
    expect(log).toEqual(['takeBack', 'adopt folder', 'step']);
  });

  it('stops the link and changes nothing when the project was left before the answer', async () => {
    const { flow, log } = setup(false);
    expect(await flow.finish(STATE, flow.here(), ended(log, 'done'))).toBe(false);
    expect(log).toEqual(['discard folder']);
  });

  it('stops the link and changes nothing when the dialog was closed before the answer', async () => {
    const { flow, log } = setup();
    flow.close();
    log.length = 0;
    expect(flow.closed).toBe(true);
    expect(await flow.finish(STATE, flow.here(), ended(log, 'done'))).toBe(false);
    expect(log).toEqual(['discard folder']);
  });

  it('stops the link, shows the start again and passes the error on when the step fails', async () => {
    const { flow, log } = setup();
    const failing = async (): Promise<FolderStep> => {
      throw new Error('no room');
    };
    await expect(flow.finish(STATE, flow.here(), failing)).rejects.toThrow('no room');
    expect(log).toEqual(['takeBack', 'adopt folder', 'discard folder', 'show']);
  });

  it('does not show the start again when the dialog was closed while the step ran', async () => {
    const { flow, log } = setup();
    const failing = async (): Promise<FolderStep> => {
      flow.close();
      throw new Error('no room');
    };
    await expect(flow.finish(STATE, flow.here(), failing)).rejects.toThrow('no room');
    expect(log).toEqual(['takeBack', 'adopt folder', 'discard folder']);
  });

  it('takes the start back on close only while one is shown', async () => {
    const shown = setup();
    shown.flow.close();
    expect(shown.log).toEqual(['takeBack']);
    const taken = setup();
    await taken.flow.finish(STATE, taken.flow.here(), ended(taken.log, 'done'));
    taken.log.length = 0;
    taken.flow.close();
    expect(taken.log).toEqual([]);
  });
});
