/**
 * The picture of the studio's preview: the frames of the video, drawn as the export draws them
 * (`PlanRenderer`: the time line's `framePlanAt` through the compositor), on a canvas of its own at
 * the video's size, which the monitor shows. It is made once for a playback and follows the
 * project: an edit that changes only what the plan says (the clips) or the cards goes into the
 * renderer in place, one that changes the parts (the looks of the elements, the files) makes them
 * again. The playbacks it draws from are kept across that, so an edit while the video plays does
 * not start the plays over.
 *
 * It draws only when asked (`draw`), and the project it is given is taken before the next
 * draw, never in the middle of one.
 */

import { currentStyles, installedPacks } from '../../render/pack/installed-packs.ts';
import type { UndrawnLog } from '../../render/pack/undrawn.ts';
import { boardQueryOf, sceneDataForCard } from '@ord/core';
import type {
  BoardQuery,
  AssetRef,
  LayoutRect,
  MotionBlurSettings,
  PictureRef,
  CardChanges,
  SceneData,
  SceneChoice,
  SceneKind,
} from '@ord/core';
import {
  cardLookKey,
  clipLayers,
  clipsOfPlay,
  ownValuesOf,
  skinEnvironmentKey,
  skinEnvironmentsOf,
} from '@ord/core/edit';
import type {
  EditTimeline,
  OwnValues,
  PerPlay,
  PlayFacts,
  PlayNumber,
  SceneClip,
} from '@ord/core/edit';
import { createGamesOfPlays, disposeGames } from '../../export/games-of-plays.ts';
import { PlanRenderer, createShot, partsOf } from '../../export/plan-renderer.ts';
import type { PlanGameInput, PlanProject } from '../../export/plan-renderer.ts';
import type { PlayGames } from '../../export/play-games.ts';
import type { Shot } from '../../export/compose/shot-pool.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';
import type { GameRenderer } from '../../render/renderer.ts';
import { SkinLoans } from '../../render/skin-loans.ts';
import type { HudState } from '../../render/types.ts';
import { createSceneView, scenePackOf } from '../../scenes/create-scene-view.ts';
import { withOwnCovers } from '../../scenes/own-covers.ts';
import { cardLooks } from './card-looks.ts';
import type { Making } from './make-once.ts';
import { windowAssetMedia } from '../../render/media/asset-media.ts';
import { mediaMemory } from '../../render/media/media-memory.ts';
import { JsonTexts } from './json-texts.ts';
import { makeOnce } from './make-once.ts';
import { planChange } from './plan-change.ts';
import type { MadeFrom } from './plan-change.ts';
import type { HeldScenes, SceneView } from '../../scenes/scene-view.ts';
import type { DrawHow } from './preview-transport.ts';

/** The frames a quick draw of a moved-to frame goes through before it, in seconds of video. */
const QUICK_WARM_SECONDS = 1.5;
/** The number the next renderer's owner name for the memory it reserves gets. */
let nextOwner = 0;

/** What of the project the picture is drawn from. */
export interface PreviewProject {
  readonly timeline: EditTimeline;
  readonly assets: readonly AssetRef[];
  /** The hashes of the files the library lacks. */
  readonly absent: ReadonlySet<string>;
  /** Missing files by hash, with the names the placeholder shows. */
  readonly offline: ReadonlyMap<string, string>;
  /** What the elements of each play show on a card and where there is no play (the play's result). */
  readonly results: PerPlay<Readonly<HudState>>;
  /** Another object for another project (`StudioState.lineage`). */
  readonly lineage: object;
}

/** What a card clip shows: a view and the own values it shows with it. */
interface CardShown {
  readonly view: string;
  readonly own: OwnValues | undefined;
}

/** What the cards are drawn from, once it is made. */
export interface PreviewScenes {
  readonly data: SceneData;
  /** The scene data of a card that ranks the play among the board `query` names (each card's own Data). */
  readonly dataFor: (query: Readonly<BoardQuery>) => SceneData;
  /** Where the player's avatar is (`ord://picture/…`); null without one. */
  readonly avatarUrl: string | null;
  /** Downloads the pictures at `urls` (see `PlayScenes.covers`). */
  readonly covers: (urls: readonly string[]) => Promise<PictureRef[]>;
}

/** What a play is drawn from. */
export interface DrawnPlay {
  readonly play: PlayParts;
  readonly widgets: Readonly<Pick<WidgetFeed, 'sources'>>;
  readonly facts: PlayFacts;
  /** The look the play was loaded with. */
  readonly look: PlanGameInput['look'];
}

export interface PreviewRendererInput {
  /** The element the canvas goes into. */
  readonly container: HTMLElement;
  readonly plays: PerPlay<DrawnPlay>;
  readonly size: { readonly width: number; readonly height: number };
  readonly fps: number;
  /** The motion blur its frames are drawn with (the export's when they are to be its frames). */
  readonly motionBlur: MotionBlurSettings;
  readonly project: PreviewProject;
  /** Where what a style could not draw is kept; absent: each renderer of the project its own. */
  readonly undrawn?: UndrawnLog | undefined;
  /** Told when a skin of the video could not be loaded (its plays are drawn in another skin). */
  readonly onProblem?: ((message: string) => void) | undefined;
}

export class PreviewRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly input: PreviewRendererInput;
  /** The renderer of the first play's own look: it owns the WebGL context. */
  private readonly game: GameRenderer;
  /** The renderers of each play, one for each skin environment its clips draw. */
  private readonly games: PerPlay<PlayGames>;
  /** The skin environments the renderers were last asked to have, to tell when they must change. */
  private environmentsKey = '';
  private skins: Promise<void> = Promise.resolve();
  private readonly loans: SkinLoans;
  /** What the skins' memory is counted under (one owner for each renderer). */
  private readonly memoryOwner = `preview-skins-${nextOwner++}`;
  /** The playbacks, by their play and the renderer's shot index: they outlive the renderer of a project. */
  private readonly shots = new Map<string, Shot>();
  private plan: PlanRenderer | null = null;
  private current: PreviewProject;
  private currentScenes: PreviewScenes | null = null;
  private sceneViews = new Map<string, SceneView>();
  /**
   * The key of the view the plan draws each card look with, by the look's key: a card whose data
   * was made again shows that view until its new one is made (or when that cannot be).
   */
  private shownViews = new Map<string, string>();
  /**
   * What each card clip shows, by the clip's id: a card given another look goes on showing it
   * until the view of its new look is made.
   */
  private shownClips = new Map<string, CardShown>();
  /** The cards whose look has no view yet: a frame says nothing of whether their style can draw. */
  private readonly viewless = new Set<string>();
  /** Lets go of the pictures of the parts made before, once a frame is drawn by the new ones. */
  private letGo: () => void = () => {};
  /** The scene data as text, by the object made: data made again with the same content is the same. */
  private readonly dataTexts = new JsonTexts<SceneData>();
  /** The views being made, by key: asked for once. */
  private readonly making: Making = new Map();
  private pending: { project: PreviewProject; scenes: PreviewScenes | null } | null = null;
  /** What the parts were last made from, to tell when they must be made again. */
  private made: MadeFrom<PreviewScenes, SceneView> | null = null;
  private disposed = false;
  private waitingForScenes = false;
  /** Draws under way, and whether views were made that the plan has not taken yet. */
  private drawing = 0;
  private viewsReady = false;
  /** Whether the frame drawn last shows a card. */
  private showsScene = false;
  private shownCards: readonly string[] = [];
  /** Called when a scene's view has been made, so that the frame is drawn again with it. */
  onViews: () => void = () => {};
  /** Called when a frame to draw shows a card and the scene data is not there yet. */
  onNeedScenes: () => void = () => {};
  /** Called when the renderer of a skin was made or let go of, so that the frame is drawn again with it. */
  onSkins: () => void = () => {};

  private constructor(input: PreviewRendererInput, games: PerPlay<PlayGames>, loans: SkinLoans) {
    this.input = input;
    this.loans = loans;
    this.games = games;
    this.game = games.first.host;
    this.canvas = this.game.canvas;
    this.current = input.project;
  }

  static async create(input: PreviewRendererInput): Promise<PreviewRenderer> {
    const loans = new SkinLoans();
    const onProblem = (_play: PlayNumber, message: string): void =>
      (input.onProblem ?? console.warn)(message);
    const games = await createGamesOfPlays({ ...input, onProblem }, loans);
    return new PreviewRenderer(input, games, loans);
  }

  /** The boxes of the clips that have none of their own (`PlanInput.resolvedRects`); empty before the first draw. */
  get resolvedRects(): ReadonlyMap<string, LayoutRect> {
    return this.plan?.resolvedRects ?? new Map();
  }

  /** The lines of the text element `id` as drawn, in its own coordinates; null for none (it is not a text, or not drawn yet). */
  textLines(id: string): LayoutRect[] | null {
    return this.plan?.textLines(id) ?? null;
  }

  /** Whether the frame drawn last shows a card whose data or views are still on their way. */
  get waiting(): boolean {
    return this.waitingForScenes;
  }

  /** Whether the scene data is taken and every view made from it is made and taken by the plan. */
  get scenesPrepared(): boolean {
    return this.currentScenes !== null && this.making.size === 0 && !this.viewsReady;
  }

  /** Settles once the skins and the card views the project is drawn with are made (or cannot be). */
  async prepare(): Promise<void> {
    this.apply();
    await this.skins;
    await Promise.all(this.making.values());
  }

  /** Whether the frame drawn last shows every card it has. */
  get complete(): boolean {
    if (!this.showsScene) return true;
    return !this.waiting && this.shownCards.every((look) => this.shownViews.has(look));
  }

  async png(): Promise<Uint8Array> {
    const blob = await new Promise<Blob | null>((resolve) =>
      this.canvas.toBlob(resolve, 'image/png'),
    );
    if (blob === null) throw new Error('The picture could not be made.');
    return new Uint8Array(await blob.arrayBuffer());
  }

  /** Whether the WebGL context was lost: nothing can be drawn with this renderer any more. */
  get lost(): boolean {
    return this.game.contextLost;
  }

  /** See `PlanRenderer.undrawnClips`; none before the first draw. */
  undrawnClips(): ReturnType<PlanRenderer['undrawnClips']> {
    return this.plan?.undrawnClips() ?? [];
  }

  /** The renderer's own count of playbacks made (the bound of what a preview holds). */
  get sessions(): number {
    return this.shots.size;
  }

  /**
   * The project (and the scene data, once it is made) to draw from the next draw on. Scene views
   * the clips need that are not made yet are made now, and `onViews` tells when they are.
   */
  sync(project: PreviewProject, scenes: PreviewScenes | null): void {
    this.pending = { project, scenes };
    if (scenes !== null) this.makeViews(project, scenes);
  }

  /** Whether the default board's data of `a` and `b` is the same JSON text. */
  private sameDefaultBoardJson(a: PreviewScenes, b: PreviewScenes): boolean {
    return a === b || this.dataTexts.of(a.data) === this.dataTexts.of(b.data);
  }

  /** The data a card of `kind` in `look` is drawn from: the play ranked among its own board. */
  private cardData(scenes: PreviewScenes, kind: SceneKind, look: SceneChoice): SceneData {
    return scenes.dataFor(boardQueryOf(currentStyles(), { type: kind, ...look }));
  }

  /**
   * What a view is made from: a pack of another version (the same id) makes another view, and so
   * does the card's own data saying something else (its board answered after the view was made).
   * The data of the other boards is not in it, so a card whose board did not change keeps its view.
   */
  private viewKey(
    kind: SceneKind,
    look: SceneChoice,
    own: CardChanges,
    scenes: PreviewScenes | null,
  ): string {
    return JSON.stringify([
      cardLookKey({ scene: kind, ...look, ...own }),
      scenePackOf(look.styleId)?.sha256 ?? null,
      scenes?.avatarUrl ?? null,
      // The data's text goes after the list, not in it, where it would be escaped a second time.
    ]).concat('\n', scenes === null ? '' : this.dataTexts.of(this.cardData(scenes, kind, look)));
  }

  private makeViews(project: PreviewProject, scenes: PreviewScenes): void {
    for (const { kind, look, own } of cardLooks(project.timeline).values()) {
      const key = this.viewKey(kind, look, own, scenes);
      makeOnce(
        this.making,
        key,
        (made) => this.sceneViews.has(made),
        async () =>
          this.wholeView(
            look,
            // The card shows its place on the board its own Data names, the player as its own
            // values say and the best scores it lists (with the covers of those in view).
            await withOwnCovers(
              sceneDataForCard(this.cardData(scenes, kind, look), own),
              scenes.covers,
            ),
            scenes.avatarUrl,
            cardLookKey({ scene: kind, ...look, ...own }),
          ),
        (view) => {
          if (this.disposed) {
            view.destroy();
            return;
          }
          this.sceneViews.set(key, view);
          // Taken now (or when the draw under way ends): at the next draw, making the cards would
          // take a good part of a second in the middle of an edit. The frame on show is drawn again
          // if it shows a card, or if a line about a clip not drawn waits for a frame to go away.
          this.pending ??= { project: this.current, scenes: this.currentScenes };
          this.viewsReady = true;
          this.takeViews();
          if (this.showsScene || this.input.undrawn?.empty === false) this.onViews();
        },
        (error) => {
          // The card goes on showing the view it had, if any; the next sync tries again.
          console.error('The scene cannot be drawn in the preview:', error);
        },
      );
    }
  }

  /** A view that is ready to be shown in place of another: laid out, with its pictures loaded. */
  private async wholeView(
    look: SceneChoice,
    data: SceneData,
    avatar: string | null,
    siteKey: string,
  ): Promise<SceneView> {
    const view = await createSceneView(look, data, { avatar }, siteKey);
    try {
      view.layout(this.input.size);
      await view.loadPictures();
    } catch (error) {
      view.destroy();
      throw error;
    }
    return view;
  }

  /**
   * Has the renderers of the skin environments the time line plays with, and the pictures of the
   * skins only its skin elements use (and none of the others): made when a clip first uses one,
   * let go of when none does. Never in the middle of a draw (see `apply`).
   */
  private followSkins(timeline: Readonly<EditTimeline>): void {
    const wanted = this.games.map((_, play) =>
      skinEnvironmentsOf(clipsOfPlay(timeline, play), currentStyles()),
    );
    const key = JSON.stringify(
      wanted
        .all()
        .map(({ drawn, elementsOnly }) => [
          drawn.map(skinEnvironmentKey),
          elementsOnly.map(skinEnvironmentKey),
        ]),
    );
    if (key === this.environmentsKey) return;
    this.environmentsKey = key;
    const loads = this.games.map((games, play) => {
      const { drawn, elementsOnly } = wanted.of(play);
      return games.ensure(drawn, elementsOnly);
    });
    this.skins = Promise.all(loads.all()).then((changes) => {
      if (this.disposed) return;
      // The textures of the skins besides the host's count against the studio's memory limit.
      mediaMemory.reserve(this.memoryOwner, this.loans.bytes - this.game.skinBytes);
      if (changes.includes(true)) {
        // The skin elements are made from the skins that are loaded (`partsOf` says which), so the
        // next draw makes the parts again from the project it has.
        this.pending ??= { project: this.current, scenes: this.currentScenes };
        this.onSkins();
      }
    });
  }

  /** Takes the project that was given, making again what it changes. */
  private apply(): void {
    const next = this.pending;
    if (next === null && this.plan !== null) return;
    const { project, scenes } = next ?? { project: this.current, scenes: this.currentScenes };
    this.pending = null;
    this.followSkins(project.timeline);
    const timelineBefore = this.current.timeline;
    if (project.lineage !== this.current.lineage) this.shownClips.clear();
    this.current = project;
    this.input.undrawn?.madeOf(project);
    this.currentScenes = scenes;
    const views = new Map<string, SceneView>();
    const looks = new Map<string, SceneView>();
    const shown = new Map<string, string>();
    this.viewless.clear();
    for (const [lookKey, { kind, look, own, cards }] of cardLooks(project.timeline)) {
      const wanted = this.viewKey(kind, look, own, scenes);
      // Until the view of a card's new data is made, the card shows the one it had (not nothing,
      // which the video playing past it would show as a gap); one that could not be made leaves it
      // on show too, until the next sync tries again.
      const earlier = this.shownViews.get(lookKey);
      const key =
        !this.sceneViews.has(wanted) && earlier !== undefined && this.sceneViews.has(earlier)
          ? earlier
          : wanted;
      const view = this.sceneViews.get(key);
      if (view !== undefined) {
        views.set(key, view);
        looks.set(lookKey, view);
        shown.set(lookKey, key);
      }
      const ids = cards.map(({ id }) => id);
      if (view === undefined) for (const id of ids) this.viewless.add(id);
      else if (earlier !== undefined && earlier !== key) this.input.undrawn?.forget(ids);
    }
    this.shownViews = shown;
    const held = this.holdViews(project, looks, shown);
    for (const { view: key } of this.shownClips.values()) views.set(key, this.sceneViews.get(key)!);
    // Data made again that says the same (another card's board changed) is the data the renderer
    // has: it is not given to it again.
    const kept = this.made?.scenes ?? null;
    const built = {
      parts: partsOf(project, this.games),
      look: planKey(project),
      scenes:
        kept !== null && scenes !== null && this.sameDefaultBoardJson(kept, scenes) ? kept : scenes,
      // What each card is drawn with: a look that is another draws with other keys.
      views: new Map([
        ...looks,
        ...[...held].map(([clip, { view }]) => [`clip ${clip}`, view] as const),
      ]),
      result: project.results,
    };
    const change = this.plan === null ? 'all' : planChange(this.made, built);
    // A time line that is the one it was is no edit: a warm-up under way is not wiped by it.
    if (change !== 'all' && project.timeline !== timelineBefore) {
      this.plan!.setTimeline(project.timeline);
    }
    if (change === 'none') {
      // A view made for a card that is gone, or for data that was made again meanwhile, is let go
      // now, not at the next change.
      this.dropUnusedViews(views);
      return;
    }
    if (change === 'scenes') {
      // Cards are drawn from the new views and data; nothing else changes.
      this.plan!.setScenes(looks, built.scenes?.data ?? null, held);
      this.made = built;
      this.dropUnusedViews(views);
      return;
    }
    const pictures = windowAssetMedia().keepPictures();
    const before = this.letGo;
    this.letGo = () => {
      before();
      pictures();
    };
    this.plan?.dispose();
    // The playfield is where the renderer puts it before the parts' boxes are worked out.
    this.game.setVideo({});
    const planProject: PlanProject = {
      timeline: project.timeline,
      absent: project.absent,
      offline: project.offline,
      scenes: looks,
      heldScenes: held,
      sceneData: built.scenes?.data ?? null,
      undrawn: this.input.undrawn,
      results: project.results,
    };
    this.plan = new PlanRenderer(
      {
        plays: this.input.plays.map(({ play, widgets, facts }, number) => ({
          games: this.games.of(number),
          play,
          widgets,
          facts,
          makeShot: (index: number, games: PlayGames) => this.shotOf(number, index, games),
        })),
        size: this.input.size,
        fps: this.input.fps,
        motionBlur: this.input.motionBlur,
      },
      planProject,
    );
    this.made = built;
    // The cards are drawn once here, off screen, not in the frame that first shows one.
    if (views.size > 0) this.plan.warmScenes();
    this.dropUnusedViews(views);
  }

  /**
   * The views the cards of `project` whose look has none in `looks` go on showing, by clip, with
   * the values each showed it with. A half cut from such a card shows what the card does.
   */
  private holdViews(
    project: PreviewProject,
    looks: ReadonlyMap<string, SceneView>,
    shown: ReadonlyMap<string, string>,
  ): HeldScenes {
    const held = new Map<string, { view: SceneView; own: OwnValues | undefined }>();
    const clips = new Map<string, CardShown>();
    for (const [look, { cards }] of cardLooks(project.timeline)) {
      if (looks.has(look)) {
        for (const card of cards) {
          clips.set(card.id, { view: shown.get(look)!, own: ownValuesOf(card) });
        }
        continue;
      }
      const last = (card: SceneClip): CardShown | undefined => {
        const known = this.shownClips.get(card.id);
        return known !== undefined && this.sceneViews.has(known.view) ? known : undefined;
      };
      const other = cards.map(last).find((known) => known !== undefined);
      for (const card of cards) {
        const known = last(card) ?? other;
        if (known === undefined) continue;
        clips.set(card.id, known);
        held.set(card.id, { view: this.sceneViews.get(known.view)!, own: known.own });
      }
    }
    this.shownClips = clips;
    return held;
  }

  /** Views no clip shows any more are let go. */
  private dropUnusedViews(used: ReadonlyMap<string, SceneView>): void {
    for (const [key, view] of this.sceneViews) {
      if (!used.has(key)) {
        view.destroy();
        this.sceneViews.delete(key);
      }
    }
  }

  private shotOf(number: PlayNumber, index: number, games: PlayGames): Shot {
    const key = `${number} ${index}`;
    let shot = this.shots.get(key);
    if (shot === undefined) {
      const { play, widgets } = this.input.plays.of(number);
      shot = createShot(play, widgets, games, index);
      this.shots.set(key, shot);
    }
    return shot;
  }

  /**
   * Draws frame `index` as `how` says (`PreviewScreen.draw` is the transport's `PreviewPicture`).
   * Resolves to whether the frame is the one the whole video has (see `PlanRenderer.render`), at
   * this renderer's size and blur.
   */
  async draw(index: number, how: DrawHow): Promise<boolean> {
    if (this.disposed) return false;
    this.drawing++;
    try {
      const whole = await this.drawFrame(index, how);
      if (!how.abandon()) this.input.undrawn?.settle(this.viewless);
      return whole;
    } finally {
      this.drawing--;
      this.takeViews();
    }
  }

  /** Gives the plan the scene views that were made, when it is not in the middle of a draw. */
  private takeViews(): void {
    if (!this.viewsReady || this.drawing > 0 || this.disposed || this.plan === null) return;
    this.viewsReady = false;
    this.apply();
  }

  private async drawFrame(index: number, how: DrawHow): Promise<boolean> {
    this.apply();
    const plan = this.plan!;
    // The scene data (the website's answers) is asked for when a frame first shows a scene; until it
    // and the views made from it are there, the frame shows a card as missing: it is not final.
    const shown = clipLayers(plan.planAt((index * 1000) / this.input.fps).layers);
    const showsScene = shown.some((layer) => layer.kind === 'scene');
    this.showsScene = showsScene;
    this.shownCards = shown.flatMap((layer) => (layer.kind === 'scene' ? [layer.look] : []));
    this.waitingForScenes = showsScene && (this.currentScenes === null || this.making.size > 0);
    if (showsScene && this.currentScenes === null) this.onNeedScenes();
    const exact = how.jump === 'restart' && !how.quick;
    const whole = await plan.render(index, {
      jump: how.jump,
      ...(exact ? {} : { warmUpFrames: Math.round(QUICK_WARM_SECONDS * this.input.fps) }),
      waitForMedia: how.wait,
      abandon: how.abandon,
      yielding: true,
      progress: how.progress,
    });
    this.releaseEarlier();
    return whole;
  }

  private releaseEarlier(): void {
    this.letGo();
    this.letGo = () => {};
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.plan?.dispose();
    this.releaseEarlier();
    for (const shot of this.shots.values()) shot.session.stop();
    this.shots.clear();
    for (const view of this.sceneViews.values()) view.destroy();
    this.sceneViews.clear();
    disposeGames(this.games);
    mediaMemory.reserve(this.memoryOwner, 0);
  }
}

/**
 * What the parts and the compositor of a project depend on besides its clips, as a string to
 * compare: the files (which a project made again from the studio's state holds in new objects, so
 * they are compared by what they say).
 */
function planKey(project: PreviewProject): string {
  return JSON.stringify([
    project.assets.map((asset) => asset.sha256),
    [...project.absent],
    [...project.offline],
    installedPacks().map((pack) => pack.sha256),
  ]);
}
