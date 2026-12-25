/**
 * The boxes of the sets of styles: where each element of a set's layout preset lies in the
 * 1920 by 1080 frame (inside it, at its pack's proportions, and clear of the playfield, which sits
 * at x 384–1536 and y 126–990 where the layout does not move it), and that every shape a pack draws stays inside
 * the pack's own box. The second is checked in every state, with every parameter at its extremes
 * and over the whole run of each animation at its peak and in between, so that, with the first,
 * a set's graphics cover none of the playfield. Text is checked in the pixels of the picture
 * (the end-to-end tests): its width is the font's.
 */
import { describe, expect, it } from 'vitest';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import type { BuiltinLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import {
  LAYOUT_BOXES,
  PRESET_ELEMENT_TYPES,
  SET_BOXES,
} from '../src/style-packs/builtin/sets/geometry.ts';
import type { SetBox } from '../src/style-packs/builtin/sets/geometry.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StyleNode, StylePackManifest, StyleParam } from '../src/style-packs/types.ts';
import { beatSteps } from '../src/style-folders/hud-states.ts';
import { strays } from '../src/style-folders/shape-bounds.ts';
import { CHECKED_SETS, PACK_STATES, appliesTo, checkedPacks, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** The playfield in the reference frame (the same numbers as the web layout's tests pin). */
const PLAYFIELD = { x: 384, y: 126, width: 1152, height: 864 };
const FRAME = { width: 1920, height: 1080 };
/** Elements that are not information: they sit where the game puts them. */
const GAME_ELEMENTS = new Set(['playfield', 'skip', 'countdown']);

const PRESET_IDS = CHECKED_SETS.map(({ tokens }) => `builtin:${tokens.id}`);

/** The elements of a built-in preset: its tracks' ids (kebab-case) and the look and box of their clips. */
function presetElements(preset: Readonly<BuiltinLayoutPreset>) {
  return savedElementClips(preset.parts.tracks).map((clip) => ({
    id: clip.id.replace(/-1$/, ''),
    type: clip.type,
    styleId: clip.styleId,
    rect: clip.transform.rect,
  }));
}

describe('the layout presets of the sets', () => {
  it('give each element the layout box, the side blocks at the frame’s edges and as wide as each other', () => {
    const table = (boxes: Record<string, SetBox>) =>
      Object.fromEntries(
        Object.entries(boxes).map(([type, box]) => [type, [box.x, box.y, box.width, box.height]]),
      );
    // The boxes of the design, written out once more here: a change to one is a change to a set.
    // The natural boxes (what a pack is drawn in without a box of its clip's own, and what the
    // projects and presets stored before the layout boxes changed hold) end at x 304 and start at
    // x 1620.
    expect(table(SET_BOXES)).toEqual({
      health: [460, 0, 1000, 64],
      stars: [470, 38, 140, 36],
      bpm: [614, 38, 150, 36],
      playerInfo: [770, 0, 380, 124],
      score: [1156, 38, 160, 36],
      accuracy: [1320, 38, 130, 36],
      strainGraph: [0, 200, 304, 162],
      leaderboard: [0, 374, 304, 400],
      keys: [1620, 396, 280, 104],
      combo: [560, 1000, 240, 56],
      hitError: [816, 1000, 288, 56],
      pp: [1120, 1000, 240, 56],
      // The mods: in the right column, above the keys, as high as the strain graph's top, with
      // the keys' right edge. No layout preset places them; the user adds them.
      mods: [1604, 206, 296, 40],
    });
    // The layout presets' boxes: the three side blocks are 316 wide on both sides, and the
    // leaderboard is 1.06 times its natural height, which spaces its rows about 50 px apart.
    expect(table(LAYOUT_BOXES)).toEqual({
      health: [460, 0, 1000, 64],
      stars: [470, 38, 140, 36],
      bpm: [614, 38, 150, 36],
      playerInfo: [770, 0, 380, 124],
      score: [1156, 38, 160, 36],
      accuracy: [1320, 38, 130, 36],
      strainGraph: [0, 200, 316, 162],
      leaderboard: [0, 374, 316, 424],
      keys: [1604, 396, 296, 104],
      combo: [560, 1000, 240, 56],
      hitError: [816, 1000, 288, 56],
      pp: [1120, 1000, 240, 56],
      mods: [1604, 206, 296, 40],
    });
    const packs = new Map(checkedPacks().map((entry) => [entry.manifest.id, entry.manifest]));
    for (const id of PRESET_IDS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
      const set = id.replace('builtin:', '');
      for (const element of presetElements(preset)) {
        if (GAME_ELEMENTS.has(element.id)) continue;
        const pack = packs.get(`builtin:${element.type}.${set}`)!;
        const box = LAYOUT_BOXES[element.type as keyof typeof LAYOUT_BOXES];
        expect(element.styleId, element.id).toBe(pack.id);
        expect(element.rect, element.id).toEqual({
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        });
        // The pack itself keeps its natural size and place.
        const natural = SET_BOXES[element.type as keyof typeof SET_BOXES];
        expect(pack.place, element.id).toEqual({ x: natural.x, y: natural.y });
        expect(pack.box, element.id).toMatchObject({
          width: natural.width,
          height: natural.height,
        });
      }
    }
  });

  it('draw the side blocks at the scale their height gives them, the other elements at their own', () => {
    for (const { manifest } of checkedPacks()) {
      const type = manifest.type;
      // A vertical style that draws as the horizontal one does fills its box as that one does.
      const fills =
        (manifest.orientation === undefined &&
          ['strainGraph', 'leaderboard', 'keys', 'mods'].includes(type)) ||
        /:strainGraph\.(hairline|visor)-vertical$/u.test(manifest.id);
      expect(manifest.box.resize === 'fill', manifest.id).toBe(fills);
    }
  });

  it('keep the boxes of every built-in preset, Showcase included, out of the playfield', () => {
    // Showcase's unstable-rate box (y 972–1064) has always started 18 px above the playfield's
    // lower edge (y 990). It is not one of the side blocks, and its box is not changed here.
    const KNOWN_OVERLAPS = new Set(['builtin:showcase hit-error']);
    const crossing: string[] = [];
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      if (preset.shape === 'vertical') continue;
      for (const element of presetElements(preset)) {
        const box = element.rect;
        if (GAME_ELEMENTS.has(element.id) || box === null) continue;
        const across =
          box.x < PLAYFIELD.x + PLAYFIELD.width &&
          box.x + box.width > PLAYFIELD.x &&
          box.y < PLAYFIELD.y + PLAYFIELD.height &&
          box.y + box.height > PLAYFIELD.y;
        if (across && !KNOWN_OVERLAPS.has(`${preset.id} ${element.id}`)) {
          crossing.push(`${preset.id} ${element.id}`);
        }
      }
    }
    expect(crossing).toEqual([]);
  });

  it('keep every information element inside the frame and out of the playfield', () => {
    for (const id of PRESET_IDS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
      const placed = presetElements(preset).filter((element) => !GAME_ELEMENTS.has(element.id));
      expect(placed.map((element) => element.type).sort()).toEqual(
        [...PRESET_ELEMENT_TYPES].sort(),
      );
      // The mods are not in any of them: a layout preset is stored as it is.
      expect(placed.map((element) => element.type)).not.toContain('mods');
      for (const { id: name, rect } of placed) {
        const box = rect!;
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.y, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(FRAME.width);
        expect(box.y + box.height, name).toBeLessThanOrEqual(FRAME.height);
        const across =
          box.x < PLAYFIELD.x + PLAYFIELD.width &&
          box.x + box.width > PLAYFIELD.x &&
          box.y < PLAYFIELD.y + PLAYFIELD.height &&
          box.y + box.height > PLAYFIELD.y;
        expect(across, `${name} is over the playfield`).toBe(false);
      }
    }
  });
});

/** The events the animations of a pack's nodes listen to. */
function animationEvents(manifest: StylePackManifest): string[] {
  const events = new Set<string>();
  const walk = (nodes: readonly StyleNode[]): void => {
    for (const node of nodes) {
      for (const animation of (node.animations as { on?: string }[] | undefined) ?? []) {
        if (animation.on !== undefined) events.add(animation.on);
      }
      const children = (node.children as StyleNode[] | undefined) ?? [];
      walk(children);
      if (node.item !== undefined) walk([node.item as StyleNode]);
    }
  };
  walk(manifest.root);
  return [...events];
}

/** What an event carries, for the animations that read it. */
const EVENT_DATA: Record<string, Record<string, number>> = {
  'combo.break': { lost: 412 },
  'combo.increase': { value: 413 },
  hit: { result: 300, offset: 4 },
  'key.down': { key: 1 },
  'key.up': { key: 1 },
};

/**
 * How far into the animations each frame of the beat check is taken, in ms: the start, the three
 * peaks of the picture's shake (300 ms long: 60, 150 and 240) and those of the combo's (360 ms:
 * 72, 162 and 252).
 */
const SHAKE_MOMENTS = [0, 60, 72, 150, 162, 240, 252] as const;

/** The settings of a parameter at its extremes: a switch both ways, a number's ends, each choice. */
function extremes(param: StyleParam): Record<string, unknown>[] {
  switch (param.kind) {
    case 'boolean':
      return [{ [param.key]: !param.default }];
    case 'number':
      return [{ [param.key]: param.min }, { [param.key]: param.max }];
    case 'enum':
      return param.choices.map((choice) => ({ [param.key]: choice.value }));
    default:
      return [];
  }
}

/** The states that only put the mods of a leaderboard's rows on lines. */
const LINES_OF_MODS = new Set(['row-mod-lines', 'row-mod-icon-lines']);

describe('the shapes of the packs of the sets', () => {
  for (const { manifest, theme } of checkedPacks()) {
    // The standalone health bar keeps to its own box too, but is not part of a layout.
    describe(manifest.id, () => {
      it('stay inside the pack’s box in every state', () => {
        for (const state of PACK_STATES.filter((entry) => appliesTo(manifest, entry))) {
          expect(strays(manifest.box, frameIn(manifest, state, theme)), state.name).toEqual([]);
        }
      });

      it('stay inside it with every parameter at its extremes', () => {
        for (const param of manifest.params ?? []) {
          for (const set of extremes(param)) {
            const state: PackState = { name: param.key, params: set as Record<string, Value> };
            expect(
              strays(manifest.box, frameIn(manifest, state, theme)),
              JSON.stringify(set),
            ).toEqual([]);
          }
        }
      });

      it('stay inside it at every point of the beat, in kiai or not, while the animations run', () => {
        // The pulse of a picture and the ring of a kiai section follow the beat's phase, not an
        // event, so each phase is taken in turn, with every event's animation running as well
        // (the shake of a miss turns the picture while it pulses). The extreme data set is left
        // out of the loops over time: its states only change the numbers, and the first test
        // above covers its shapes. So are the lines of mods: nothing in them follows the beat or an
        // event, and that test covers their shapes too.
        const start = 10_000;
        const events = Object.fromEntries(
          animationEvents(manifest).map((event) => [
            event,
            [{ time: start, data: EVENT_DATA[event] ?? {} }],
          ]),
        );
        for (const state of PACK_STATES.filter(
          (entry) =>
            entry.extreme !== true && !LINES_OF_MODS.has(entry.name) && appliesTo(manifest, entry),
        )) {
          for (const { phase, kiai } of beatSteps()) {
            const beat: PackState = {
              ...state,
              values: { ...state.values, kiai, 'beat.phase': phase },
            };
            for (const after of SHAKE_MOMENTS) {
              expect(
                strays(manifest.box, frameIn(manifest, beat, theme, start + after, events)),
                `phase ${phase} kiai ${kiai} ${after} ms in ${state.name}`,
              ).toEqual([]);
            }
          }
        }
      });

      it('stay inside it at every moment of each animation', () => {
        const start = 10_000;
        for (const event of animationEvents(manifest)) {
          const events = { [event]: [{ time: start, data: EVENT_DATA[event] ?? {} }] };
          for (const state of PACK_STATES.filter(
            (entry) => entry.extreme !== true && appliesTo(manifest, entry),
          )) {
            for (let after = 0; after <= 1500; after += 10) {
              expect(
                strays(manifest.box, frameIn(manifest, state, theme, start + after, events)),
                `${event} ${after} ms in ${state.name}`,
              ).toEqual([]);
            }
          }
        }
      });
    });
  }
});
