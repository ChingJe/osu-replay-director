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
import { SET_BOXES, SET_LAYOUT_RECTS } from '../src/style-packs/builtin/sets/geometry.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StyleNode, StylePackManifest, StyleParam } from '../src/style-packs/types.ts';
import { strays } from './set-pack-bounds.ts';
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
  it('give each element its pack’s box, the side blocks scaled to the frame’s edges', () => {
    const boxes = Object.fromEntries(
      Object.entries(SET_BOXES).map(([type, box]) => [type, [box.x, box.y, box.width, box.height]]),
    );
    // The boxes of the design, written out once more here: a change to one is a change to a set.
    expect(boxes).toEqual({
      health: [460, 0, 1000, 64],
      stars: [470, 38, 140, 36],
      bpm: [614, 38, 150, 36],
      playerInfo: [770, 0, 380, 124],
      score: [1156, 38, 160, 36],
      accuracy: [1320, 38, 130, 36],
      strainGraph: [20, 136, 344, 162],
      leaderboard: [16, 304, 348, 400],
      keys: [1560, 396, 320, 104],
      combo: [560, 1000, 240, 56],
      hitError: [816, 1000, 288, 56],
      pp: [1120, 1000, 240, 56],
    });
    // The side blocks at 7/8, the column flush left and the keys 20 px from the right edge.
    const sides = ['strainGraph', 'leaderboard', 'keys'] as const;
    expect(
      Object.fromEntries(
        sides.map((type) => {
          const { x, y, width, height } = SET_LAYOUT_RECTS[type];
          return [type, [x, y, width, height]];
        }),
      ),
    ).toEqual({
      strainGraph: [0, 200, 301, 141.75],
      leaderboard: [0, 347, 304.5, 350],
      keys: [1620, 403, 280, 91],
    });
    const packs = new Map(checkedPacks().map((entry) => [entry.manifest.id, entry.manifest]));
    for (const id of PRESET_IDS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
      const set = id.replace('builtin:', '');
      for (const element of presetElements(preset)) {
        if (GAME_ELEMENTS.has(element.id)) continue;
        const pack = packs.get(`builtin:${element.type}.${set}`)!;
        expect(element.styleId, element.id).toBe(pack.id);
        const side = (sides as readonly string[]).includes(element.type);
        const scale = side ? 0.875 : 1;
        const place = side ? SET_LAYOUT_RECTS[element.type as (typeof sides)[number]] : pack.place;
        expect(element.rect, element.id).toEqual({
          x: place.x,
          y: place.y,
          width: pack.box.width * scale,
          height: pack.box.height * scale,
        });
      }
    }
  });

  it('keep every information element inside the frame and out of the playfield', () => {
    for (const id of PRESET_IDS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
      const placed = presetElements(preset).filter((element) => !GAME_ELEMENTS.has(element.id));
      expect(placed.map((element) => element.type).sort()).toEqual(Object.keys(SET_BOXES).sort());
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
        // above covers its shapes.
        const start = 10_000;
        const events = Object.fromEntries(
          animationEvents(manifest).map((event) => [
            event,
            [{ time: start, data: EVENT_DATA[event] ?? {} }],
          ]),
        );
        for (const state of PACK_STATES.filter(
          (entry) => entry.extreme !== true && appliesTo(manifest, entry),
        )) {
          for (const kiai of [false, true]) {
            for (let step = 0; step < 20; step++) {
              const phase = step / 20;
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
