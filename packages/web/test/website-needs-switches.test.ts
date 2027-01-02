// A clip lacks only the website's values its style still draws with a switch off: a value is drawn
// when taking it away changes the frame.
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, BUILTIN_STYLES, playerFieldsOf } from '@ord/core';
import type { PlayerField, StyleDefinition, StylePackManifest } from '@ord/core';
import type { SceneClip, ElementClip } from '@ord/core/edit';
import { styledOwnerOf } from '@ord/core/edit';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { playerFieldsOfNames } from '../../core/src/styles/player-names.ts';
import { sceneValues } from '../../core/src/style-packs/run/scene-values.ts';
import type { Value } from '../../core/src/style-packs/run/values.ts';
import { DIRECTOR_THEME } from '../../core/src/theme/theme.ts';
import { cardFrame } from '../../core/test/card-fixtures.ts';
import { middle } from '../../core/src/style-folders/hud-states.ts';
import { PACK_STATES, frameIn } from '../../core/test/set-pack-states.ts';
import { playerNeeds, topPlayNames } from '../src/project/website-needs.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';

type StyledClip = ElementClip | SceneClip;

// The play's own values, and the picture, whose rule is not the switches'.
const NOT_PROFILE = new Set<PlayerField>(['name', 'place', 'avatar']);
const WITH_PROFILE = BUILTIN_STYLES.styles.filter((style) =>
  (style.players ?? []).some((field) => !NOT_PROFILE.has(field)),
);
const TYPES = new Set(WITH_PROFILE.map((style) => style.type));

const COVER = 'https://assets.ppy.sh/cover.jpg';
const SAMPLE = sampleSceneData({ online: true, failed: false });
const DATA = {
  ...SAMPLE,
  pictures: { ...SAMPLE.pictures, [COVER]: 'cover' },
  player: { ...SAMPLE.player, online: { ...SAMPLE.player.online!, coverUrl: COVER } },
};
const SCENE_VALUES = sceneValues(DATA);
const MIDDLE = PACK_STATES.find((state) => state.name === 'normal')!;

function namesOf(field: PlayerField | 'topPlays', names: Iterable<string>): string[] {
  return [...names].filter((name) => {
    const ofPlay = name.replace(/^(?:left|right)\./u, '');
    return field === 'topPlays'
      ? ofPlay === 'online.topPlays'
      : playerFieldsOfNames([ofPlay]).includes(field);
  });
}

function frame(
  manifest: StylePackManifest,
  options: Record<string, boolean>,
  gone: readonly string[],
): string {
  const taken: Record<string, Value> = Object.fromEntries(gone.map((name) => [name, null]));
  if (manifest.scene !== undefined) {
    const time = manifest.scene.natural - 1;
    return JSON.stringify(
      cardFrame(manifest, DATA, options, time, DIRECTOR_THEME, undefined, null, [], taken),
    );
  }
  const state = {
    ...MIDDLE,
    params: { ...MIDDLE.params, ...options },
    values: { ...MIDDLE.values, ...taken },
  };
  return JSON.stringify(frameIn(manifest, state, DIRECTOR_THEME));
}

const HUD_NAMES = Object.keys({ ...middle(), ...MIDDLE.values });

function valueNames({ scene, plays }: StylePackManifest): Iterable<string> {
  if (scene === undefined) return HUD_NAMES;
  const names = [...SCENE_VALUES.keys()];
  return plays === undefined ? names : names.flatMap((name) => [`left.${name}`, `right.${name}`]);
}

function lacks(clip: StyledClip, field: PlayerField | 'topPlays'): boolean {
  const styles = currentStyles();
  if (field === 'topPlays') return topPlayNames(styles, clip, 'horizontal').length > 0;
  const player = Object.fromEntries(
    playerFieldsOf(styles, styledOwnerOf(clip, 'horizontal'))
      .filter((shown) => shown !== field)
      .map((shown) => [shown, null]),
  );
  return playerNeeds(styles, [{ ...clip, player } as StyledClip], 'horizontal').player;
}

function clipOf(style: StyleDefinition, options: Record<string, boolean>): StyledClip {
  const card = ['playerCard', 'beatmapCard', 'results'].includes(style.type);
  return {
    ...(card ? { kind: 'scene', scene: style.type } : { kind: 'element', type: style.type }),
    styleId: style.id,
    options,
  } as StyledClip;
}

/** The fields some case compared: a field the sample does not draw would be held by none. */
const seen = new Set<string>();

const cases = WITH_PROFILE.flatMap((style) => {
  const manifest = BUILTIN_PACKS.find((pack) => pack.manifest.id === style.id)?.manifest;
  if (manifest === undefined) return [];
  const switches = (manifest.params ?? []).filter(
    (param) => param.kind === 'boolean' && param.default === true,
  );
  return switches.map((param) => ({ id: style.id, style, manifest, key: param.key }));
});

describe('the values of the website a switched-off option leaves out', () => {
  it('are looked at for some styles of each kind', () => {
    for (const type of TYPES)
      expect(
        cases.some(({ style }) => style.type === type),
        type,
      ).toBe(true);
  });

  it.each(cases)('are those $id no longer draws with $key off', ({ style, manifest, key }) => {
    const shown = playerFieldsOf(currentStyles(), styledOwnerOf(clipOf(style, {}), 'horizontal'));
    const fields = [
      ...shown.filter((field) => !NOT_PROFILE.has(field)),
      ...(style.type === 'results' ? (['topPlays'] as const) : []),
    ];
    const wrong: string[] = [];
    let compared = 0;
    for (const field of fields) {
      const names = namesOf(field, valueNames(manifest));
      if (names.length === 0) continue;
      const drawn = (options: Record<string, boolean>): boolean =>
        frame(manifest, options, names) !== frame(manifest, options, []);
      if (!drawn({})) continue;
      compared += 1;
      if (drawn({}) !== drawn({ [key]: false })) seen.add(field);
      const off = { [key]: false };
      const still = drawn(off);
      const lacked = lacks(clipOf(style, off), field);
      if (lacked !== still) wrong.push(`${field}: drawn ${still}, said to be lacking ${lacked}`);
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(0);
  });

  it('were each drawn before the option went off', () => {
    const parts = ['cover', 'badges', 'monthly', 'accuracy', 'playCount', 'playTime', 'level'];
    expect([...seen].sort()).toEqual(
      [...parts, 'topPlays', 'globalRank', 'countryRank', 'country'].sort(),
    );
  });
});
