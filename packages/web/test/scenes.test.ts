/**
 * The scenes' rules that do not need a picture: which elements are drawn for which data, how a
 * scene closes up around the ones left out, and how it moves over its time.
 * The pictures themselves are checked by the end-to-end screenshots (`e2e/scenes.e2e.ts`).
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  resolveSceneLooks,
} from '@ord/core';
import type { SceneData, SceneElement, SceneRect, SceneTemplate } from '@ord/core';
import { arrangeScene } from '../src/scenes/scene-layout.ts';
import {
  countUpText,
  elementShown,
  fillSceneText,
  textHasFields,
  statGridValues,
} from '../src/scenes/scene-rules.ts';
import {
  cardAlpha,
  cardLook,
  motionLook,
  motionProgress,
  settledBackground,
  templateTime,
} from '../src/scenes/scene-timing.ts';
import { scenePalette, styleColour } from '../src/scenes/scene-style.ts';
import { starColor } from '../src/render/star-colors.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { builtinSceneTemplate } from '../../../test-support/scene-templates.ts';

const BOTH = { entrance: true, exit: true } as const;

const ONLINE = sampleSceneData({ online: true, failed: false });
const OFFLINE = sampleSceneData({ online: false, failed: false });
const FAILED = sampleSceneData({ online: true, failed: true });
/** The flat theme of the showcase preset. */
const DIRECTOR_THEME = BUILTIN_LAYOUT_PRESETS.find(
  (preset) => preset.id === 'builtin:showcase',
)!.theme;

/** The ids of a template's elements that are drawn for `data`, after closing up. */
function drawn(template: SceneTemplate, data: SceneData): Map<string, SceneRect> {
  const shown = new Set(template.elements.filter((e) => elementShown(e, data)).map((e) => e.id));
  return arrangeScene(template.elements, shown);
}

function element(overrides: Partial<SceneElement> & Pick<SceneElement, 'id'>): SceneElement {
  return {
    type: 'text',
    rect: { x: 0, y: 0, width: 100, height: 40 },
    text: 'x',
    style: { size: 20, weight: 400, colour: 'text', align: 'left', font: 'body' },
    enter: { delayMs: 0, durationMs: 400, effect: 'fade' },
    requires: [],
    ...overrides,
  };
}

describe('scene text and data', () => {
  it('fills in fields, and has no text when a field has no value', () => {
    expect(fillSceneText('{beatmap.title} [{beatmap.version}]', ONLINE)).toBe(
      'Velvet Horizon [Crimson Insane]',
    );
    expect(fillSceneText('Level {player.level}', OFFLINE)).toBeNull();
    expect(fillSceneText('{not.a.field} and {}', OFFLINE)).toBe('{not.a.field} and {}');
  });

  it('keeps short tokens and escaped braces as written', () => {
    // Scenes have values only for fields; a short token stays as the text says.
    expect(fillSceneText('{player} played {beatmap.title}', ONLINE)).toBe(
      '{player} played Velvet Horizon',
    );
    expect(fillSceneText('{{beatmap.title}}', ONLINE)).toBe('{beatmap.title}');
    expect(textHasFields('{beatmap.title}')).toBe(true);
    expect(textHasFields('{{beatmap.title}}')).toBe(false);
    expect(textHasFields('{player} {nothing.here} {}')).toBe(false);
  });

  it('lists the statistics that have values', () => {
    const fields = [
      { label: 'Plays', field: 'beatmap.playCount' as const },
      { label: 'Length', field: 'beatmap.length' as const },
    ];
    expect(statGridValues({ fields }, ONLINE)).toEqual([
      { label: 'Plays', value: '1,204,331' },
      { label: 'Length', value: '2:08' },
    ]);
    expect(statGridValues({ fields }, OFFLINE)).toEqual([{ label: 'Length', value: '2:08' }]);
  });

  it('counts numbers up the way they are written', () => {
    expect(countUpText('#1,284', 0.5)).toBe('#642');
    expect(countUpText('98.71%', 0.25)).toBe('24.68%');
    expect(countUpText('9,872 → 9,901pp', 0)).toBe('0 → 0pp');
    expect(countUpText('52,418,270', 0.1)).toBe('5,241,827');
    expect(countUpText('52,418,270', 1)).toBe('52,418,270');
    expect(countUpText('no digits', 0.3)).toBe('no digits');
  });

  it('hides elements whose requirements or data are missing', () => {
    const requires = (r: SceneElement['requires']) => element({ id: 'e', requires: r });
    expect(elementShown(requires(['online']), ONLINE)).toBe(true);
    expect(elementShown(requires(['online']), OFFLINE)).toBe(false);
    expect(elementShown(requires(['offline']), OFFLINE)).toBe(true);
    expect(elementShown(requires(['offline']), ONLINE)).toBe(false);
    expect(elementShown(requires(['pp']), FAILED)).toBe(false);
    expect(elementShown(requires(['failed']), FAILED)).toBe(true);
    expect(elementShown(requires(['failed']), ONLINE)).toBe(false);
    expect(elementShown(requires(['passed']), FAILED)).toBe(false);
    // The beatmap's strain: `strains` needs a curve, `noStrains` is for the beatmap without one.
    const noStrains = structuredClone(FAILED);
    noStrains.beatmap.strains = null;
    expect(elementShown(requires(['strains']), FAILED)).toBe(true);
    expect(elementShown(requires(['strains']), noStrains)).toBe(false);
    expect(elementShown(requires(['noStrains']), FAILED)).toBe(false);
    expect(elementShown(requires(['noStrains']), noStrains)).toBe(true);
    const oneSection = structuredClone(FAILED);
    oneSection.beatmap.strains = { sectionMs: 400, startTime: 0, skills: { aim: [3] } };
    expect(elementShown(requires(['strains']), oneSection)).toBe(false);
    expect(elementShown(requires(['noStrains']), oneSection)).toBe(true);
    // Only the skills the curve adds up count: `aimNoSliders` alone has no curve to draw.
    const unused = structuredClone(FAILED);
    unused.beatmap.strains = {
      sectionMs: 400,
      startTime: 0,
      skills: { aimNoSliders: [1, 2, 3, 4] },
    };
    expect(elementShown(requires(['strains']), unused)).toBe(false);
    expect(elementShown(requires(['noStrains']), unused)).toBe(true);
    expect(elementShown(element({ id: 's', type: 'strainGraph' }), unused)).toBe(false);
    // Elements that draw online data need it, whatever they say.
    for (const type of ['country', 'playCountGraph', 'topPlays', 'leaderboardPlace'] as const) {
      expect(elementShown(element({ id: type, type }), ONLINE), type).toBe(true);
      expect(elementShown(element({ id: type, type }), OFFLINE), type).toBe(false);
    }
    expect(elementShown(element({ id: 'p', type: 'progressBar' }), ONLINE)).toBe(false);
    expect(elementShown(element({ id: 'p', type: 'progressBar' }), FAILED)).toBe(true);
    const noGraph = structuredClone(ONLINE);
    noGraph.beatmap.strains = null;
    expect(elementShown(element({ id: 's', type: 'strainGraph' }), ONLINE)).toBe(true);
    expect(elementShown(element({ id: 's', type: 'strainGraph' }), noGraph)).toBe(false);
    expect(elementShown(element({ id: 't', text: '{play.pp}' }), FAILED)).toBe(false);
    expect(elementShown(element({ id: 'g', type: 'statGrid', fields: [] }), ONLINE)).toBe(false);
  });

  it("hides an element while its style's switch is off, and closes up around it", () => {
    const stats = element({
      id: 'stats',
      option: 'stats',
      rect: { x: 40, y: 140, width: 400, height: 40 },
    });
    expect(elementShown(stats, ONLINE)).toBe(true);
    expect(elementShown(stats, ONLINE, { stats: true })).toBe(true);
    expect(elementShown(stats, ONLINE, { stats: false })).toBe(false);
    // Only a switch that is off hides it: other options and values do not.
    expect(elementShown(stats, ONLINE, { other: false, stats: 'yes' })).toBe(true);
    const card = element({
      id: 'card',
      type: 'panel',
      rect: { x: 0, y: 0, width: 480, height: 220 },
    });
    const title = element({
      id: 'title',
      text: '{beatmap.title}',
      rect: { x: 40, y: 40, width: 400, height: 60 },
    });
    const elements = [card, title, stats];
    const shown = (options: Record<string, boolean>) =>
      new Set(elements.filter((e) => elementShown(e, ONLINE, options)).map((e) => e.id));
    expect(arrangeScene(elements, shown({ stats: true })).get('card')?.height).toBe(220);
    // The card shrinks to its title, keeping its margins.
    expect(arrangeScene(elements, shown({ stats: false })).get('card')?.height).toBe(140);
    expect(arrangeScene(elements, shown({ stats: false })).has('stats')).toBe(false);
  });

  it('closes the flat scenes up without the API, for a failed play and with switches off', () => {
    const showcase = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
    const looks = resolveSceneLooks(showcase.scenes, BUILTIN_STYLES).scenes;
    const ids = (kind: keyof typeof looks, data: SceneData, options = looks[kind].options) => {
      const { template } = looks[kind];
      const shown = new Set(
        template.elements.filter((e) => elementShown(e, data, options)).map((e) => e.id),
      );
      return arrangeScene(template.elements, shown);
    };
    // The player card: the statistics need the API; the card shrinks and centres again.
    const online = ids('playerCard', ONLINE);
    const offline = ids('playerCard', OFFLINE);
    expect(online.has('statistics')).toBe(true);
    expect(online.has('play-count')).toBe(false);
    expect(offline.has('statistics')).toBe(false);
    expect(offline.has('played')).toBe(true);
    const card = offline.get('card')!;
    expect(card.height).toBeLessThan(online.get('card')!.height);
    expect(card.y + card.height / 2).toBeCloseTo(540, 5);
    // The results: the ranking needs the API; a failed play shows where it failed, not pp.
    expect(ids('results', ONLINE).has('leaderboard')).toBe(true);
    expect(ids('results', OFFLINE).has('leaderboard')).toBe(false);
    expect(ids('results', OFFLINE).has('strain')).toBe(true);
    const failed = ids('results', FAILED);
    expect(failed.has('pp')).toBe(false);
    // One strain curve only, in the left column, which marks the failure point; where the pp
    // was, the line and the bar of how far it got.
    expect(failed.has('strain')).toBe(true);
    expect([...failed.keys()].filter((id) => id.includes('curve'))).toEqual([]);
    expect(failed.has('failed')).toBe(true);
    expect(failed.has('failed-progress')).toBe(true);
    expect(looks.results.template.elements.find((e) => e.id === 'strain')?.failPoint).toBe(true);
    const noStrains = structuredClone(FAILED);
    noStrains.beatmap.strains = null;
    const bar = ids('results', noStrains);
    expect(bar.has('strain')).toBe(false);
    expect(bar.has('failed')).toBe(true);
    expect(bar.has('failed-progress')).toBe(true);
    // With the left column off, the grade and the figures centre themselves.
    const alone = ids('results', OFFLINE, { ...looks.results.options, strain: false });
    const frame = alone.get('corners')!;
    const judgements = alone.get('judgements')!;
    expect((frame.x + judgements.x + judgements.width) / 2).toBeCloseTo(960, 0);
    expect(frame.x).toBeLessThan(ids('results', OFFLINE).get('corners')!.x);
  });

  it('colours a text by the star rating, or as text while it is not known', () => {
    const context = {
      palette: scenePalette({ ...CLASSIC_THEME, accent: '#123456' }),
      data: ONLINE,
    };
    expect(styleColour('stars', context)).toBe(Number.parseInt(starColor(7.214).slice(1), 16));
    const noStars = structuredClone(ONLINE);
    noStars.beatmap.stars = null;
    expect(styleColour('stars', { ...context, data: noStars })).toBe(0xf3f5f9);
    expect(styleColour('accent', context)).toBe(0x123456);
  });

  it('takes the colours, plate and fonts of the classic theme the scenes always had', () => {
    const palette = scenePalette(CLASSIC_THEME);
    expect(palette).toMatchObject({
      accent: 0x7cc4ff,
      text: 0xf3f5f9,
      muted: 0xa9b1c2,
      soft: 0xd5dae4,
      faint: 0x8e96a7,
      failed: 0xff6b78,
      surface: 0x14171f,
      surfaceAlpha: 0.62,
      border: 0xffffff,
      borderAlpha: 0.1,
      cardPlate: 'solid',
      radius: 32,
      textShadow: 0.35,
      letterSpacing: 0,
      uppercaseLabels: false,
    });
    expect(palette.fonts).toEqual({
      display: ['Outfit', 'Inter', 'sans-serif'],
      body: ['Inter', 'sans-serif'],
      numbers: ['Inter', 'sans-serif'],
    });
    const context = { palette, data: FAILED };
    expect(styleColour('text', context)).toBe(0xf3f5f9);
    expect(styleColour('muted', context)).toBe(0xa9b1c2);
    expect(styleColour('judgement', context)).toBe(0xff6b78);
  });

  it("follows another theme's colours, plate, fonts and labels", () => {
    const palette = scenePalette(DIRECTOR_THEME);
    expect(palette).toMatchObject({
      accent: 0x8e9aff,
      text: 0xededf0,
      muted: 0x93939d,
      surface: 0x141416,
      surfaceAlpha: 0.86,
      border: 0x2f2f35,
      borderAlpha: 1,
      radius: 4,
      textShadow: 0,
      letterSpacing: 0.08,
      uppercaseLabels: true,
    });
    expect(palette.fonts.numbers[0]).toBe('Saira Semi Condensed');
    expect(palette.fonts.display[0]).toBe('Saira Semi Condensed');
    expect(palette.fonts.body[0]).toBe('Saira Semi Condensed');
    // The secondary tones lie between the text and the muted colour, and below it.
    expect(palette.soft).not.toBe(palette.text);
    expect(palette.faint).not.toBe(palette.muted);
    const miss = { ...DIRECTOR_THEME.colours.judgement, miss: '#ff0000' };
    expect(
      scenePalette({ ...DIRECTOR_THEME, colours: { ...DIRECTOR_THEME.colours, judgement: miss } })
        .failed,
    ).toBe(0xff0000);
  });

  it('draws every element of every template with all the data', () => {
    for (const kind of ['playerCard', 'beatmapCard'] as const) {
      const template = builtinSceneTemplate(kind, { align: 'center' });
      const rects = drawn(template, ONLINE);
      // All but what stands in for the API's data.
      const withApi = template.elements.filter((e) => !e.requires.includes('offline'));
      expect([...rects.keys()].sort()).toEqual(withApi.map((e) => e.id).sort());
      // Exactly where the template says.
      for (const e of withApi) expect(rects.get(e.id)).toEqual(e.rect);
    }
    const results = builtinSceneTemplate('results', { align: 'center' });
    const passed = drawn(results, ONLINE);
    const failedOnly = results.elements.filter((e) => e.requires.includes('failed'));
    expect(passed.size).toBe(results.elements.length - failedOnly.length);
  });
});

describe('arrangeScene', () => {
  it('shrinks the player card to what is left without the API and centres it again', () => {
    const template = builtinSceneTemplate('playerCard', { align: 'center' });
    const rects = drawn(template, OFFLINE);
    expect([...rects.keys()].sort()).toEqual(['avatar', 'card', 'name', 'played']);
    const card = rects.get('card')!;
    // The left column (420 wide) with the card's margins of 60.
    expect(card.width).toBe(540);
    expect(card.x + card.width / 2).toBe(960);
    expect(card.y + card.height / 2).toBe(540);
    // The content moved with its card.
    const name = rects.get('name')!;
    expect(name.x - card.x).toBe(60);
    expect(name.width).toBe(420);
  });

  it('keeps a left-aligned card at the left', () => {
    const template = builtinSceneTemplate('playerCard', { align: 'left' });
    const card = drawn(template, OFFLINE).get('card')!;
    expect(card.x).toBe(template.elements[0]!.rect.x);
    expect(card.width).toBe(480);
  });

  it('centres the results without the API, and leaves the header and footnote alone', () => {
    const template = builtinSceneTemplate('results', { align: 'center' });
    const rects = drawn(template, OFFLINE);
    for (const id of ['top-plays-panel', 'top-plays', 'leaderboard-panel'])
      expect(rects.has(id), id).toBe(false);
    const main = rects.get('main')!;
    expect(main.x + main.width / 2).toBe(960);
    expect(rects.get('header')).toEqual(template.elements.find((e) => e.id === 'header')!.rect);
    expect(rects.get('pp-source')).toEqual(
      template.elements.find((e) => e.id === 'pp-source')!.rect,
    );
    // A failed play: the pp box goes, the strain curve with where it failed shows in its place.
    const failedData = sampleSceneData({ online: false, failed: true });
    const failed = drawn(template, failedData);
    expect(failed.has('pp-box')).toBe(false);
    expect(failed.has('failed-curve')).toBe(true);
    expect(failed.has('failed-at')).toBe(true);
    expect(failed.has('failed-fraction')).toBe(true);
    expect(failed.has('failed')).toBe(false);
    expect(failed.has('pp-source')).toBe(false);
    // Without the beatmap's strain, the line and the bar of how far it got take its place.
    failedData.beatmap.strains = null;
    const bar = drawn(template, failedData);
    expect(bar.has('failed')).toBe(true);
    expect(bar.has('failed-progress')).toBe(true);
    expect(bar.has('failed-curve')).toBe(false);
  });

  it('leaves out a panel when nothing in it is drawn', () => {
    const panel = element({
      id: 'panel',
      type: 'panel',
      rect: { x: 0, y: 0, width: 400, height: 400 },
    });
    const inside = element({ id: 'inside', rect: { x: 50, y: 50, width: 100, height: 40 } });
    expect(arrangeScene([panel, inside], new Set(['panel'])).size).toBe(0);
    expect([...arrangeScene([panel], new Set(['panel'])).keys()]).toEqual(['panel']);
  });

  it('does not keep a panel for its heading or avatar alone', () => {
    const panel = element({
      id: 'panel',
      type: 'panel',
      rect: { x: 0, y: 0, width: 400, height: 400 },
    });
    const heading = element({ id: 'heading', text: 'Player rank' });
    const avatar = element({
      id: 'avatar',
      type: 'avatar',
      rect: { x: 0, y: 50, width: 80, height: 80 },
    });
    const value = element({
      id: 'value',
      text: '{online.totalPp}',
      rect: { x: 100, y: 50, width: 200, height: 40 },
    });
    const all = [panel, heading, avatar, value];
    expect(arrangeScene(all, new Set(['panel', 'heading', 'avatar'])).size).toBe(0);
    const kept = arrangeScene(all, new Set(['panel', 'heading', 'avatar', 'value']));
    expect([...kept.keys()].sort()).toEqual(['avatar', 'heading', 'panel', 'value']);
    // A panel of nothing but a heading is shown with it.
    const alone = arrangeScene([panel, heading], new Set(['panel', 'heading']));
    expect([...alone.keys()].sort()).toEqual(['heading', 'panel']);
  });

  it('leaves out the results panels whose data is missing, headings and all', () => {
    const template = builtinSceneTemplate('results', { align: 'center' });
    const right = ['top-plays-panel', 'leaderboard-panel'];
    const panels = (data: SceneData): string[] => {
      const rects = drawn(template, data);
      const kept = right.filter((id) => rects.has(id));
      // Nothing of a panel that is left out is drawn.
      for (const e of template.elements) {
        const holder = right.find((id) => e.id.startsWith(id.replace('-panel', '')));
        if (holder && !kept.includes(holder)) expect(rects.has(e.id), e.id).toBe(false);
      }
      return kept;
    };
    expect(panels(ONLINE)).toEqual(right);
    // A failed play places nowhere and adds no pp; its best scores are still shown.
    expect(panels(FAILED)).toEqual(['top-plays-panel']);
    const unranked = structuredClone(ONLINE);
    unranked.online!.leaderboardRank = null;
    unranked.online!.previousFirst = null;
    expect(panels(unranked)).toEqual(['top-plays-panel']);
    const notImproving = structuredClone(ONLINE);
    notImproving.online!.topPlayIndex = null;
    notImproving.online!.totalPpAfter = null;
    expect(panels(notImproving)).toEqual(['top-plays-panel', 'leaderboard-panel']);
    const noTopPlays = structuredClone(notImproving);
    noTopPlays.online!.topPlays = [];
    expect(panels(noTopPlays)).toEqual(['leaderboard-panel']);
  });
});

describe('scene timing', () => {
  it('runs a short scene faster so that everything appears', () => {
    expect(templateTime(1000, 9000, 6500)).toBe(1000);
    expect(templateTime(1000, 3250, 6500)).toBe(2000);
    expect(templateTime(3250, 3250, 6500)).toBe(6500);
    const motion = { delayMs: 1000, durationMs: 500, effect: 'rise' as const };
    expect(motionProgress(motion, templateTime(400, 3250, 6500))).toBe(0);
    expect(motionProgress(motion, templateTime(625, 3250, 6500))).toBe(0.5);
    expect(motionProgress(motion, templateTime(750, 3250, 6500))).toBe(1);
  });

  it('moves elements in by their effect', () => {
    expect(motionLook('fade', 0, false)).toEqual({ alpha: 0, dx: 0, dy: 0, scale: 1 });
    expect(motionLook('rise', 0, false).dy).toBe(34);
    expect(motionLook('slide', 0, false).dx).toBe(-50);
    expect(motionLook('slide', 0, true).dx).toBe(50);
    expect(motionLook('scale', 0, false).scale).toBeCloseTo(0.94);
    for (const effect of ['fade', 'rise', 'slide', 'scale'] as const)
      expect(motionLook(effect, 1, true)).toEqual({ alpha: 1, dx: 0, dy: 0, scale: 1 });
  });

  it('fades the card in and out with the scene', () => {
    const template = { inMs: 500, outMs: 400 };
    expect(cardLook(template, 0, 5000, BOTH)).toEqual({ alpha: 0, scale: 0.96 });
    expect(cardLook(template, 2000, 5000, BOTH)).toEqual({ alpha: 1, scale: 1 });
    expect(cardLook(template, 4800, 5000, BOTH).alpha).toBeCloseTo(0.5);
    expect(cardLook(template, 5000, 5000, BOTH).alpha).toBe(0);
  });

  it('fades the layout’s elements over the scene with the card', () => {
    const template = { inMs: 500, outMs: 400 };
    // In: from nothing, eased; in the middle: whole; out: linear to nothing at the end.
    expect(cardAlpha(template, 0, 5000, BOTH)).toBe(0);
    expect(cardAlpha(template, 250, 5000, BOTH)).toBeCloseTo(1 - 0.5 ** 3, 9);
    expect(cardAlpha(template, 500, 5000, BOTH)).toBe(1);
    expect(cardAlpha(template, 2500, 5000, BOTH)).toBe(1);
    expect(cardAlpha(template, 4800, 5000, BOTH)).toBeCloseTo(0.5, 9);
    expect(cardAlpha(template, 5000, 5000, BOTH)).toBe(0);
    // A card without an entrance or an exit shows whole throughout.
    expect(cardAlpha({ inMs: 0, outMs: 0 }, 0, 5000, BOTH)).toBe(1);
  });

  it('settles the background of a card into the play’s', () => {
    const background = { blur: 40, dim: 0.5 };
    // Not settling: the template's own look, whatever the play's dim is.
    expect(settledBackground(background, null, 0.9)).toEqual(background);
    expect(settledBackground(background, 0, 0.9)).toEqual(background);
    // Settled: no blur, the play's dimming.
    expect(settledBackground(background, 1, 0.9)).toEqual({ blur: 0, dim: 0.9 });
    // Between: linear in both; the dim can go darker or lighter.
    expect(settledBackground(background, 0.25, 0.9)).toEqual({ blur: 30, dim: 0.6 });
    expect(settledBackground(background, 0.5, 0.1)).toEqual({ blur: 20, dim: 0.3 });
    // Out of range is held.
    expect(settledBackground(background, 1.5, 0.9)).toEqual({ blur: 0, dim: 0.9 });
    expect(settledBackground(background, -1, 0.9)).toEqual(background);
  });

  it('leaves a side of the card to the transition that takes it over', () => {
    const template = { inMs: 500, outMs: 400 };
    // No entrance: whole from the first instant, and at its full size.
    expect(cardLook(template, 0, 5000, { entrance: false, exit: true })).toEqual({
      alpha: 1,
      scale: 1,
    });
    // No exit: whole to the last instant.
    expect(cardAlpha(template, 5000, 5000, { entrance: true, exit: false })).toBe(1);
    expect(cardLook(template, 5000, 5000, { entrance: true, exit: false })).toEqual({
      alpha: 1,
      scale: 1,
    });
    // The side that stays plays as before.
    expect(cardAlpha(template, 0, 5000, { entrance: true, exit: false })).toBe(0);
    expect(cardAlpha(template, 5000, 5000, { entrance: false, exit: true })).toBe(0);
  });
});
