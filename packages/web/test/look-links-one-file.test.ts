// One file of a watched look folder changes, twice, while the studio runs or while it is closed:
// what nobody touched is as in a project the version is put in new, what the person set stays, and
// nothing else is told as modified.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cardClipsOf, playfieldClipsOf } from '@ord/core/edit';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { LayoutSpec, Place, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { holdsLink } from '../src/project/look-plan.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import {
  LOOK_LINK,
  LookFolder,
  comboOf,
  editClip,
  lookPort,
  ppOf,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';
import { settle } from './style-folder-fixtures.ts';

const BOX = { x: 40, y: 60, width: 400, height: 200 };
const LAYOUTS: Record<string, Partial<LayoutSpec>> = {
  'a layout.json that says every size and box': {
    boxes: { combo: BOX, pp: BOX },
    sizes: Object.fromEntries(PLACES.map((place) => [place, 10])),
  },
  'a layout.json that leaves sizes and boxes to the styles': {},
  'a vertical layout.json': {
    shape: 'vertical',
    playfield: { x: 80, y: 446, width: 920, height: 690 },
    boxes: { combo: BOX, pp: BOX },
    scales: { combo: 0.5, pp: 0.5 },
  },
};
const baseOf = (layout: Partial<LayoutSpec>): VersionSpec => ({
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: {}, accents: {}, ...layout },
});

/** What the `step`-th save (1 or 2) changes, all of it in one file. */
type Change = (spec: VersionSpec, step: number) => void;
const LAYOUT_CHANGES: Record<string, Change> = {
  'layout.json: a box': ({ layout }, step) => {
    layout.boxes = { ...layout.boxes, combo: { ...BOX, x: 40 + step * 10 } };
  },
  'layout.json: the theme': ({ layout }, step) => {
    layout.accent = `#44556${step}`;
  },
  'layout.json: an option of an element, the card and the thumbnail': ({ layout }, step) => {
    layout.sizes = Object.fromEntries(PLACES.map((place) => [place, 20 + step]));
  },
};
const VERTICAL_CHANGES: Record<string, Change> = {
  'layout.json: the scale': ({ layout }, step) => {
    layout.scales = { combo: 0.5 + step / 10, pp: 0.5 + step / 10 };
  },
  'layout.json: the playfield': ({ layout }, step) => {
    layout.playfield = { x: 200 + step, y: 800, width: 640, height: 480 };
  },
};
const styleChanges = (place: Place): Record<string, Change> => ({
  [`${place}/style.json: a default`]: ({ places }, step) => {
    places[place].sizeDefault = 20 + step;
  },
  [`${place}/style.json: an option taken away`]: ({ places }, step) => {
    places[place].hasGlow = step === 2;
  },
  [`${place}/style.json: nothing a project holds`]: () => {},
});
const STYLE_CHANGES: Record<string, Change> = {
  'styles/combo/style.json: the size of its box': ({ places }, step) => {
    places['styles/combo'].box = 200 + step * 50;
  },
  ...styleChanges('styles/combo'),
  ...styleChanges('cards/results'),
  ...styleChanges('thumbnail'),
};

const withoutReserved = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), function (this: unknown, key: string, entry: unknown) {
    return key.startsWith('zKept') ? undefined : entry;
  }) as T;

/** What the project holds of the folder. */
function held(project: StudioProject) {
  const looks = [comboOf(project), ppOf(project)].map((clip) => ({
    styleId: clip.styleId,
    options: clip.options,
    theme: clip.theme,
    anchor: clip.anchor,
    transform: clip.transform,
  }));
  const card = cardClipsOf(project.timeline).find((clip) => clip.scene === 'results')!;
  return withoutReserved({
    combo: looks[0]!,
    pp: looks[1]!,
    card: { styleId: card.styleId, options: card.options, theme: card.theme },
    newCard: project.scenes.results[0]!,
    thumbnail: project.thumbnail,
    play: playfieldClipsOf(project.timeline).map(({ transform }) => transform.rect),
  });
}

const inShape = (project: StudioProject, { shape }: LayoutSpec): StudioProject =>
  shape === undefined ? project : { ...project, timeline: { shape, ...project.timeline } };

const MOVED = { x: 100, y: 100, width: 200, height: 100 };
const MOVED_PLAY = { x: 0, y: 0, width: 400, height: 300 };
const MINE = '#abcdef';

function touch(state: StudioState): void {
  const { committed } = state;
  editClip(state, comboOf(committed).id, (clip) => ({
    ...clip,
    transform: { ...clip.transform, rect: MOVED },
  }));
  editClip(state, ppOf(committed).id, (clip) => ({
    ...clip,
    options: { ...clip.options, size: 44 },
  }));
  const card = cardClipsOf(committed.timeline).find((clip) => clip.scene === 'results')!;
  editClip(state, card.id, (clip) => ({ ...clip, theme: { ...clip.theme, accent: MINE } }));
  const { thumbnail } = committed;
  state.commit(
    { thumbnail: { ...thumbnail, options: { ...thumbnail.options, size: 44 } } },
    'Thumbnail',
  );
  if (committed.timeline.shape !== 'vertical') return;
  for (const { id } of playfieldClipsOf(committed.timeline)) {
    editClip(state, id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: MOVED_PLAY },
    }));
  }
}

/** `given` with what `touch` set over it; a box the person sized goes with the size of its style. */
function touched(given: ReturnType<typeof held>, spec: VersionSpec): ReturnType<typeof held> {
  const made = structuredClone(given);
  // The box is near the top left of the frame, so that corner stays.
  const rect = { ...MOVED, width: spec.places['styles/combo'].box };
  // Only the box is the person's: the merge takes a place whole, so the scale is the first version's.
  made.combo.transform = { ...made.combo.transform, rect };
  if (spec.layout.scales !== undefined) made.combo.transform.scale.value = 0.5;
  made.pp.options = { ...made.pp.options, size: 44 };
  made.card.theme.accent = MINE;
  made.thumbnail.options = { ...made.thumbnail.options, size: 44 };
  if (spec.layout.shape === 'vertical') made.play = made.play.map(() => MOVED_PLAY);
  return made;
}

/** The page over `project`, with the link it had, or with the folder opened again. */
async function follow(folder: LookFolder, project: StudioProject, openedAgain: boolean) {
  const link = lookPort(folder);
  link.control.known = !openedAgain;
  const state = studioState(project);
  const links = new StyleLinks(() => 'p1', link.port);
  links.attach(state);
  links.sync(false);
  if (openedAgain) {
    await settle();
    expect(holdsLink(state.committed, folder.state), 'the project is drawn in the folder').toBe(
      true,
    );
    links.adopt(folder.state);
  }
  await until(() => links.states().length === 1, { what: 'the link known' });
  await settle();
  return { link, state, links };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe.each(Object.entries(LAYOUTS))('with %s', (_name, layout) => {
  const changes = {
    ...LAYOUT_CHANGES,
    ...(layout.shape === 'vertical' ? VERTICAL_CHANGES : {}),
    ...STYLE_CHANGES,
  };
  const runs = Object.entries(changes).flatMap(([name, change]) =>
    ['open', 'closed'].flatMap((studio) =>
      ['nobody', 'the person'].map((who) => ({ name, change, studio, who })),
    ),
  );

  it.each(runs)('$name, the studio $studio, touched by $who', async (run) => {
    const isClosed = run.studio === 'closed';
    const isTouched = run.who === 'the person';
    let folder = new LookFolder();
    const first = folder.save(baseOf(layout));
    folder.applied = folder.appliedAs(1);
    let page = await follow(folder, inShape(studioProjectIn(first), first.spec.layout), false);
    if (isTouched) touch(page.state);
    for (const step of [1, 2]) {
      const spec = baseOf(structuredClone(layout));
      run.change(spec, step);
      if (isClosed) {
        page.links.dispose();
        const saved = withoutReserved(page.state.committed);
        folder = folder.restarted(spec);
        setInstalledPacks([]);
        page = await follow(folder, saved, true);
      } else {
        folder.save(spec);
        page.link.emit(folder.state);
      }
      const { state, links } = page;
      const undo = state.undoLabel;
      const draft = folder.draft('styles/combo', folder.shown);
      await until(() => comboOf(state.committed).styleId === draft, { what: `save ${step} drawn` });
      await settle();
      const given = held(inShape(studioProjectIn(folder.version(folder.shown)), spec.layout));
      expect(held(state.committed), `save ${step}`).toEqual(
        isTouched ? touched(given, spec) : given,
      );
      expect(state.undoLabel).toBe(undo);
      expect([...links.modified(LOOK_LINK).items].sort(), `save ${step}`).toEqual(
        isTouched ? ['options.size', 'place', 'theme.accent'] : [],
      );
    }
    page.links.dispose();
  });
});
