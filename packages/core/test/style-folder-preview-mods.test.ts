/**
 * The preview of a style draws every card and the thumbnail with a heavy set of mods, and the
 * thumbnail with a long caption: the row of mods on the results card's grade, the figures the mods
 * changed on the beatmap card, and the thumbnail's caption beside its grade. In those states,
 * with the fonts of their own theme, no built-in results card lists its mods as running into the
 * grade, and no built-in thumbnail its caption.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { guideText } from '../src/style-folders/guide.ts';
import { THUMBNAIL_PICKED, previewCases } from '../src/style-folders/preview-cases.ts';
import { previewFindings, shrinkFloors } from '../src/style-folders/preview-findings.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { BUILTIN_THEMES, CLASSIC_THEME } from '../src/theme/theme.ts';
import { lookCases } from './look-cases.ts';
import { thumbnailFrame, thumbnailInputs } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';
import type { ThumbnailState } from './thumbnail-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const NEW_STATES = ['heavy-mods', 'long-caption'];

/** The new states each type of style is drawn in; the other types are drawn in neither. */
const DRAWN_IN: Record<string, readonly string[]> = {
  playerCard: ['heavy-mods'],
  beatmapCard: ['heavy-mods'],
  results: ['heavy-mods'],
  thumbnail: NEW_STATES,
};

/** The states the preview draws `manifest` in, in the classic theme with its default options. */
function statesOf(id: string): string[] {
  const { manifest, needs } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;
  const options = defaultOptions(packStyleDefinition(manifest, needs, '0'.repeat(64)).options);
  return previewCases(manifest, CLASSIC_THEME, options).map((entry) => entry.state);
}

describe('the states with a heavy set of mods', () => {
  it('are drawn for every card and the thumbnails, not for the elements of the HUD', () => {
    for (const { manifest } of BUILTIN_PACKS) {
      const states = statesOf(manifest.id);
      const drawn = NEW_STATES.filter((state) => states.includes(state));
      expect(drawn, manifest.id).toEqual(DRAWN_IN[manifest.type] ?? []);
    }
  });

  it('give the thumbnail its mods beside the grade, and a long caption', () => {
    const manifest = THUMBNAIL_BY_LOOK.arc;
    const cases = previewCases(manifest, CLASSIC_THEME, {});
    const values = (state: string) =>
      (cases.find((entry) => entry.state === state)!.request as { values: Record<string, unknown> })
        .values;
    expect(values('heavy-mods')['token.grade']).toBe('S');
    expect(values('long-caption')['token.grade']).toBe('A');
    expect(values('heavy-mods')['token.caption']).toBe('#1 {HDDT(1.37x)HRFLSOSDTD} FC');
    expect(values('long-caption')['token.caption']).toBe('#100 {HDDT(1.37x)HRFLSOSDTD} 999x');
  });

  it('are named in the guide with the caption each writes', () => {
    const guide = guideText('style');
    expect(guide).toContain('`#100 HDDT(1.37x)HRFLSOSDTD 999x` in `long-caption`');
    expect(guide).toMatch(/\| `play\.mods\.text` \|.*\| `HD DT\(1\.37x\) HR FL SO SD TD` \|/);
  });
});

describe.each(LOOK_IDS)('the preview of the %s results card in heavy-mods', (look) => {
  const manifest = CARD_MANIFESTS.find((entry) => entry.id === `builtin:results.${look}`)!;
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];

  it('lists no mods running into the grade', () => {
    const found = lookCases((own) => own).find(
      (entry) => entry.pack === manifest.id && entry.where === 'extreme, heavy-mods, settled',
    )!;
    const { request } = found;
    if (request.surface !== 'card') throw new Error(`${manifest.id} is not drawn as a card`);
    const moment = found.moments[0]!;
    // What the preview draws is this state, at the moment it has settled.
    const drawn = previewCases(manifest, theme, {}).find((entry) => entry.state === 'heavy-mods')!;
    expect(drawn.request).toMatchObject({
      theme: request.theme,
      data: request.data,
      times: { 'heavy-mods': request.times[moment] },
    });
    const measurer = fontMeasurer(theme.fonts);
    const frame = found.frame(measurer, moment);
    const report = checkTextBoxes(frame, manifest.box, measurer, theme.fonts);
    const touching = previewFindings(report, false, shrinkFloors(manifest))
      .map((finding) => `${finding.rule}: ${finding.text}`)
      .filter((finding) => /\bgrade/.test(finding) && /\bmods?-/.test(finding));
    expect(touching).toEqual([]);
  });
});

describe.each(LOOK_IDS)('the preview of the %s player and beatmap cards in heavy-mods', (look) => {
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];

  it.each(['playerCard', 'beatmapCard'])(
    'draws the settled play of the checks on the %s',
    (type) => {
      const manifest = CARD_MANIFESTS.find((entry) => entry.id === `builtin:${type}.${look}`)!;
      const found = lookCases((own) => own).find(
        (entry) => entry.pack === manifest.id && entry.where === 'extreme, heavy-mods, settled',
      )!;
      const { request } = found;
      if (request.surface !== 'card') throw new Error(`${manifest.id} is not drawn as a card`);
      const drawn = previewCases(manifest, theme, {}).find(
        (entry) => entry.state === 'heavy-mods',
      )!;
      expect(drawn.moving).toBe(false);
      expect(drawn.request).toMatchObject({
        theme: request.theme,
        data: request.data,
        times: { 'heavy-mods': request.times[found.moments[0]!] },
      });
    },
  );

  it('gives the beatmap card figures the mods changed', () => {
    const manifest = CARD_MANIFESTS.find((entry) => entry.id === `builtin:beatmapCard.${look}`)!;
    const drawn = previewCases(manifest, theme, {}).find((entry) => entry.state === 'heavy-mods')!;
    if (drawn.request.surface !== 'card')
      throw new Error('The beatmap card is not drawn as a card');
    const { data } = drawn.request;
    for (const field of ['bpm', 'length', 'ar'] as const) {
      expect(sceneText(data, `beatmap.${field}`), field).not.toBe(
        sceneText(data, `beatmap.base.${field}`),
      );
    }
  });
});

/** The thumbnail state the preview draws as `name`. */
function pickedState(name: string): ThumbnailState {
  const from = THUMBNAIL_PICKED.find(([, to]) => to === name)![0];
  return thumbnailStates().find((state) => state.name === from)!;
}

describe.each(LOOK_IDS)('the preview of the %s thumbnail', (look) => {
  const manifest = THUMBNAIL_BY_LOOK[look];
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];
  const cases = previewCases(manifest, theme, {});

  it.each(NEW_STATES)('lists no caption running into the grade in %s', (name) => {
    const state = pickedState(name);
    const images = state.images ?? {};
    // What the preview draws is this state.
    const request = cases.find((entry) => entry.state === name)!.request;
    expect((request as { values: unknown }).values).toEqual(thumbnailInputs(state.facts, images));
    const measurer = fontMeasurer(theme.fonts);
    const frame = thumbnailFrame(manifest, {}, state.facts, images, {}, measurer, null, theme);
    const report = checkTextBoxes(frame, manifest.box, measurer, theme.fonts);
    const touching = previewFindings(report, false, shrinkFloors(manifest))
      .map((finding) => `${finding.rule}: ${finding.text}`)
      .filter((finding) => /\bgrade/.test(finding) && /\bcaption-/.test(finding));
    expect(touching).toEqual([]);
  });
});
