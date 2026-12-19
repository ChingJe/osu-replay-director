// End-to-end check that a finger's tap on a button of the inspector, right after a field of it was
// typed in, does what the button does. A tap is not a mouse press: the field is left only when the
// browser makes the tap's mouse events and click, after the touch has ended and in a task of its
// own, so a timer the page set at the end of the touch (the end of a panel's press hold) may run
// first. A panel drawn again between that mouse press and its release would lose the click. The
// second test makes that order itself, as the browser's touch input takes it only now and then,
// with a field whose edit is refused when the tap leaves it.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuFile } from '../test-support/osu-file.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { tapTouch, tapTouchTimersFirst } from './press-hold.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import {
  addElement,
  openAutoStudio,
  placeElement,
  savedElementClip,
  selectClip,
} from './studio-elements.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const OSU = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
  metadata: {
    Title: 'Synthetic Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'Auto Test',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 9 },
  events: [],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: ['100,100,9000,5,0,0:0:0:0:', '220,140,10000,1,2,0:0:0:0:'],
});

const TEXT = '[data-field="option-text"]';
const RESET = '[data-studio="transform-reset"]';
const STATUS = '[data-studio="status-line"]';

/** How many times the refused edit is tapped away: see the test. */
const TAPS = 6;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched, OSU);
});

afterAll(async () => {
  await launched?.close();
});

describe('a tap on a button of the inspector right after a field was typed in', () => {
  it('keeps what was typed and does what the button does', async () => {
    const id = await addElement(page, 'text');
    const position = async (): Promise<number[]> =>
      (await savedElementClip(page, id)).transform.position.value;
    await placeElement(page, id, 30, 40);
    // The text is typed and the field is not left: the tap is what leaves it.
    await page.fill(TEXT, 'Tapped');
    await tapTouch(page, RESET);
    await savedProjectWhen(page, (saved) => JSON.stringify(saved.project).includes('Tapped'));
    // A tap whose click was lost leaves the clip where it was put.
    expect(await untilValue(position, ([x, y]) => x === 0 && y === 0)).toEqual([0, 0]);
  });

  it('lands when the field left is refused and the press hold ended before the tap', async () => {
    const id = await addElement(page, 'text');
    const { timeline } = (await savedProject(page)).project;
    const track = timeline.video.find((entry) => entry.clips.some((clip) => clip.id === id))!;
    // On a locked track the text typed is refused as the tap leaves the field.
    const refused = await page.evaluate((edit) => window.__ordTestEdit!(edit as never), {
      op: 'setTrack',
      track: track.id,
      patch: { locked: true },
    });
    expect(refused).toBeNull();
    await selectClip(page, id);
    for (let round = 0; round < TAPS; round++) {
      await page.fill(TEXT, 'Refused');
      const tap = await tapTouchTimersFirst(page, RESET, STATUS, TEXT);
      if (round === 0) {
        // The field's edit is refused as the tap's mouse press leaves it, before the button's
        // release and click: what Reset transform does on the locked track comes only after.
        expect(tap.before).not.toContain('locked');
        expect(tap.atPress).toContain('locked');
      }
      expect(tap.clicks).toBe(1);
      // The panel is drawn again at the next frame, and shows the field with what the project
      // has. The panel also draws again by itself every few frames, which may come first, so the
      // tap is made several times: without the redraw asked for, one of them shows the refused text.
      expect(tap.nextFrame).not.toBe('');
      expect(tap.nextFrame).not.toBe('Refused');
    }
  });
});
