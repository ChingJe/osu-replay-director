/** What happens to a project on the player screen while its skins cannot be read, or are gone. */

import type { ExportQueueState, SkinPresence, ThumbnailDesign } from '@ord/core';
import { askToExportWithout } from '../export-ui/away-skins-question.ts';
import { call, onEvent, onLibraryChanged } from '../ipc.ts';
import { isTextEntry } from '../keys/control-keys.ts';
import type { ToastKind } from '../messages.ts';
import { LaterEdit } from '../project/later-edit.ts';
import { settleProject } from '../project/save-guard.ts';
import {
  awayMessage,
  backMessage,
  goneMessage,
  replacementLabel,
  sourceOfSkin,
} from '../project/skin-messages.ts';
import type { AwaySkin, MadeWithSkins, NamedSkin } from '../project/skin-messages.ts';
import {
  skinUsesOf,
  skinsNamedBy,
  skinsOfVideo,
  withoutSkins,
  withoutThumbnailSkin,
} from '../project/skin-replacement.ts';
import type { StudioState } from '../project/studio-state.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { whyNotSaved } from '../save-problems.ts';
import { absentSkin, askForSkins, defaultSkinName, takeAbsentSkins } from '../skin/absent-skins.ts';
import type { AbsentSkin } from '../skin/absent-skins.ts';
import { showToast } from '../ui/toast.ts';

type Found = ReadonlyMap<string, SkinPresence>;

/** How often the skins that are away are looked for again. */
const LOOK_AGAIN_MS = 20_000;

/** What the user was told is away in this run (see `placeOf`), by project. */
const told = new WeakMap<object, Set<string>>();
const toldFiles = new Map<string, Set<string>>();

/** The playback on screen, as far as the skins need it. */
export interface SkinnedMount {
  /** Mounts the playback again where it is, with the skins that can be read now. */
  reload(): void;
  /** Mounts it again only when the project's look is another than the one it was mounted with. */
  follow(): void;
  studioOpen(): boolean;
  playing(): boolean;
}

export interface ProjectSkinsHost {
  /** The project's state; null before the playback has loaded. */
  state(): StudioState | null;
  /** The project's id; null for a draft with no file. */
  projectId(): string | null;
}

function skinsIn<S extends SkinPresence['state']>(found: Found, state: S) {
  return [...found].flatMap(([id, skin]) =>
    skin.state === state ? [{ id, ...(skin as Extract<SkinPresence, { state: S }>) }] : [],
  );
}

/** The place a skin that is away is in: those of one place are told of together, once. */
function placeOf({ id, reason, folder }: AwaySkin): string {
  return `${sourceOfSkin(id) ?? ''}|${reason === 'elsewhere' ? (folder ?? '?') : ''}`;
}

/** Whether a skin of `found` is drawn as itself though it cannot be read, or the other way round. */
const drawnOtherwise = (found: Found): boolean =>
  [...found].some(([id, skin]) => (skin.state === 'here') === (absentSkin(id) !== null));

const isExporting = ({ items }: ExportQueueState): boolean =>
  items.some(({ state }) => state === 'running' || state === 'cancelling');

export class ProjectSkins {
  private readonly host: ProjectSkinsHost;
  private mount: SkinnedMount | null = null;
  /** The skins asked about for the project `askedFor`. */
  private readonly asked = new Set<string>();
  /** Null until the first playback has loaded, whose skins are asked about before. */
  private askedFor: object | null = null;
  /** The skins replaced in each project: one an undo brought back stays until an export. */
  private readonly replaced = new WeakMap<object, Set<string>>();
  private back: NamedSkin[] = [];
  private holds = 0;
  /** What is drawn is not what was found since: to be mounted again once no export is set up. */
  private reloadOwed = false;
  /** The skins the project named when it was last looked at. */
  private followed: ReadonlySet<string> = new Set();
  /** The skins to look at once more, after the look under way. */
  private readonly next = new Set<string>();
  private stopFollowing: (() => void) | null = null;
  private exporting = false;
  /** See {@link followLater}. */
  private followOwed = false;
  /** The skins the user exports without, as long as the playback is held. */
  private readonly agreed = new Set<string>();
  /** The projects with skins replaced that were not seen to be saved since, and what had them. */
  private readonly unkept = new WeakMap<object, ReadonlySet<MadeWithSkins>>();
  /** Why the project did not take the last replacement; null when it did, or none was due. */
  private refused: string | null = null;
  private looking = false;
  private stopWatching: (() => void) | null = null;
  private disposed = false;

  constructor(host: ProjectSkinsHost) {
    this.host = host;
  }

  private named(): string[] {
    const state = this.host.state();
    return state === null ? [] : skinsNamedBy(state.project, currentStyles());
  }

  private notAsked(): string[] {
    const whose = this.host.state()?.lineage ?? null;
    if (whose !== this.askedFor) {
      if (this.askedFor !== null) this.asked.clear();
      this.askedFor = whose;
    }
    return this.named().filter((id) => !this.asked.has(id));
  }

  /** Whether the project names a skin it has not been asked where it stands. */
  get unasked(): boolean {
    return this.notAsked().length > 0;
  }

  /** Before `more` and the skins of the project are loaded: finds out which cannot be read. */
  async look(more: readonly string[] = []): Promise<void> {
    const ids = [...new Set([...more, ...this.named()])];
    const found = await askForSkins(ids);
    for (const id of ids) this.asked.add(id);
    if (found !== null && !this.disposed) this.take(found);
  }

  /** Finds out where the skins the project came to name stand (see `unasked`). */
  async lookAtNew(): Promise<void> {
    const ids = this.notAsked();
    const found = await askForSkins(ids);
    for (const id of ids) this.asked.add(id);
    if (found !== null && !this.disposed) this.take(found);
  }

  private take(found: Found): void {
    for (const id of takeAbsentSkins(found)) {
      windowModIcons().readAgain(id);
      this.back.push({ id, name: found.get(id)!.name });
    }
    this.watch();
  }

  /** The playback is on the screen, drawn with what the last look found; null: it is not. */
  shown(mount: SkinnedMount | null): void {
    this.stopFollowing?.();
    this.stopFollowing = null;
    this.mount = mount;
    if (mount === null) return;
    this.reloadOwed = false;
    this.followOwed = false;
    this.stopFollowing =
      this.host.state()?.subscribe((change) => {
        if (change === 'project') queueMicrotask(() => this.follow());
      }) ?? null;
    this.tellBack();
    this.watch();
  }

  /**
   * As the studio opens: a skin that is gone is replaced, and the user is told of those that are
   * away. Before `made` is exported those an undo brought back are replaced too (for a thumbnail
   * only its own), and the telling is left to the question.
   */
  async settle(made: MadeWithSkins | null = null): Promise<Found | null> {
    const state = this.host.state();
    if (state === null) return null;
    this.refused = null;
    const { skinId } = state.committed.thumbnail;
    const ids = made !== 'thumbnail' ? this.named() : skinId === undefined ? [] : [skinId];
    const found = await askForSkins(ids);
    if (found === null || (await new LaterEdit(state).ready()) !== 'here' || this.disposed) {
      return null;
    }
    if (drawnOtherwise(found) && this.mount !== null) {
      if (this.holds === 0) {
        this.mount.reload();
        return found;
      }
      this.reloadOwed = true;
      this.watch();
    } else this.take(found);
    const replaced = this.replaced.get(state.lineage);
    const gone = skinsIn(found, 'gone').filter(({ id }) => made !== null || !replaced?.has(id));
    this.replace(state, gone, made);
    if (made === null) this.tellAway(state, skinsIn(found, 'away'));
    return found;
  }

  private replace(
    state: StudioState,
    gone: readonly NamedSkin[],
    made: MadeWithSkins | null,
  ): void {
    const lost = new Set(gone.map(({ id }) => id));
    const replacement =
      made === 'thumbnail'
        ? withoutThumbnailSkin(state.project, lost)
        : withoutSkins(state.project, lost, currentStyles());
    if (replacement === null) return;
    const name = defaultSkinName();
    const outcome = state.commit(replacement.changes, replacementLabel(replacement, name));
    if (!outcome.ok) {
      this.refused = outcome.reason;
      return;
    }
    const { lineage } = state;
    this.unkept.set(
      lineage,
      new Set<MadeWithSkins>([
        ...(this.unkept.get(lineage) ?? []),
        'video',
        ...(replacement.icons.thumbnail ? (['thumbnail'] as const) : []),
      ]),
    );
    const named = new Set(this.named());
    const replaced = [...lost].filter((id) => !named.has(id));
    this.replaced.set(lineage, new Set([...(this.replaced.get(lineage) ?? []), ...replaced]));
    this.say(goneMessage(gone, replacement, name), 'warning');
  }

  private tellAway(state: StudioState, away: readonly AwaySkin[]): void {
    const seen = this.toldOf(state);
    const byPlace = new Map<string, AwaySkin[]>();
    for (const skin of away) {
      const place = placeOf(skin);
      byPlace.set(place, [...(byPlace.get(place) ?? []), skin]);
    }
    for (const [place, skins] of byPlace) {
      if (seen.has(place)) continue;
      seen.add(place);
      const uses = skinUsesOf(state.project, new Set(skins.map(({ id }) => id)), currentStyles());
      this.say(awayMessage(skins, uses, defaultSkinName()), 'warning');
    }
  }

  private toldOf(state: StudioState): Set<string> {
    const id = this.host.projectId();
    const seen = told.get(state.lineage) ?? (id === null ? undefined : toldFiles.get(id));
    const kept = seen ?? new Set<string>();
    told.set(state.lineage, kept);
    if (id !== null) toldFiles.set(id, kept);
    return kept;
  }

  private tellBack(): void {
    const state = this.host.state();
    const back = this.back.splice(0);
    if (state === null || back.length === 0) return;
    const seen = this.toldOf(state);
    const toldOfSource = ({ id }: NamedSkin): string[] =>
      [...seen].filter((place) => place.startsWith(`${sourceOfSkin(id) ?? ''}|`));
    const mentioned = back.filter((skin) => toldOfSource(skin).length > 0);
    for (const place of mentioned.flatMap(toldOfSource)) seen.delete(place);
    if (mentioned.length > 0) this.say(backMessage(mentioned), 'info');
  }

  private say(message: string, kind: ToastKind): void {
    showToast(message, kind, { inPage: true, durationMs: 8000 });
  }

  /**
   * Before an export: the skins the job is made without; null when the user does not export
   * after all. Skins that are gone are replaced in the project first.
   */
  beforeExport(): Promise<ReadonlySet<string> | null> {
    return this.before('video');
  }

  /**
   * Has `save` write a thumbnail as a picture of the design it is given, after the same steps as an
   * export: the project's, or `exported`, which the studio may have changed since. Null when it is
   * not saved after all.
   */
  async saveThumbnail<T>(
    save: (design: Readonly<ThumbnailDesign>) => Promise<T>,
    exported?: Readonly<ThumbnailDesign>,
  ): Promise<T | null> {
    const release = this.hold();
    try {
      const state = this.host.state();
      if (state === null) return null;
      const { skinId } = exported ?? state.committed.thumbnail;
      const isStudios = skinId === state.committed.thumbnail.skinId;
      const without =
        skinId === undefined && !(isStudios && this.waitsToBeKept(state, 'thumbnail'))
          ? new Set<string>()
          : await (isStudios ? this.before('thumbnail') : this.beforeOther(skinId!));
      if (without === null) return null;
      const { thumbnail } = state.committed;
      const lost = new Set(without);
      if (isStudios && skinId !== undefined && thumbnail.skinId !== skinId) {
        // Gone, and replaced in the project: `exported` still names it, now and when made again.
        lost.add(skinId);
        this.agreed.add(skinId);
      }
      const design = exported ?? thumbnail;
      const drawn = withoutThumbnailSkin({ thumbnail: design }, lost)?.changes.thumbnail;
      return await save(drawn ?? design);
    } finally {
      release();
    }
  }

  /** As {@link before} a thumbnail whose skin `id` is not that of the studio's: the project stays as it is. */
  private async beforeOther(id: string): Promise<ReadonlySet<string> | null> {
    const found = (await askForSkins([id]))?.get(id) ?? absentSkin(id);
    if (found === null || found.state === 'here') return new Set();
    const lost = new Set([id]);
    if (this.agreed.has(id)) return lost;
    const uses = { skin: false, icons: true };
    const missed = [{ id, name: found.name }];
    if (!(await askToExportWithout(missed, uses, defaultSkinName(), 'thumbnail'))) return null;
    if (this.holds > 0) this.agreed.add(id);
    return lost;
  }

  private async before(made: MadeWithSkins): Promise<ReadonlySet<string> | null> {
    const state = this.host.state();
    if (state === null) return new Set();
    const asked = new LaterEdit(state);
    const gone = (): boolean => this.disposed || asked.status !== 'here';
    const found = await this.settle(made);
    if (gone() || !(await this.keptReplacement(state, made)) || gone()) return null;
    // Without an answer, what was found last counts.
    const away: readonly NamedSkin[] = found === null ? this.absentNow() : skinsIn(found, 'away');
    const lost = new Set(away.map(({ id }) => id));
    const { committed } = state;
    const used =
      made === 'video'
        ? skinsOfVideo(committed.timeline, currentStyles())
        : new Set([committed.thumbnail.skinId]);
    const missed = away.filter(({ id }) => used.has(id) && !this.agreed.has(id));
    if (missed.length === 0) return lost;
    const uses = skinUsesOf(committed, new Set(missed.map(({ id }) => id)), currentStyles());
    const without = made === 'video' ? uses.video : { skin: false, icons: true };
    if (!(await askToExportWithout(missed, without, defaultSkinName(), made))) return null;
    if (this.holds > 0) for (const { id } of missed) this.agreed.add(id);
    return lost;
  }

  private waitsToBeKept({ lineage }: StudioState, made: MadeWithSkins): boolean {
    return this.unkept.get(lineage)?.has(made) === true;
  }

  /** Whether the project is kept without the skins that are gone; says so when it is not. */
  private async keptReplacement(state: StudioState, made: MadeWithSkins): Promise<boolean> {
    if (this.refused !== null) {
      this.say(
        `The skins could not be changed, so the ${made} was not exported: ${this.refused}`,
        'error',
      );
      return false;
    }
    if (!this.waitsToBeKept(state, made)) return true;
    if (!(await settleProject(() => this.host.projectId()))) {
      this.say(
        whyNotSaved(`The change of the skins is not kept, so the ${made} was not exported.`),
        'error',
      );
      return false;
    }
    this.unkept.delete(state.lineage);
    return true;
  }

  /** Until the function returned is called the playback is not mounted again for a skin. */
  hold(): () => void {
    this.holds++;
    return () => {
      this.holds--;
      if (this.holds === 0) {
        this.agreed.clear();
        if (this.followOwed) {
          this.followOwed = false;
          this.mount?.follow();
        }
      }
      void this.lookAgain();
    };
  }

  get held(): boolean {
    return this.holds > 0;
  }

  /** The playback held is of another skin than the project: it follows when the last hold ends. */
  followLater(): void {
    this.followOwed = true;
  }

  /** After a change of the project: an undo can bring back a skin that has come or gone since. */
  private follow(): void {
    const { followed } = this;
    this.watch();
    // What was never asked about is looked at as it is loaded (see `unasked`).
    const back = [...this.followed].filter((id) => !followed.has(id) && this.asked.has(id));
    if (back.length > 0) void this.lookAgain(back);
  }

  /** Follows the skins that cannot be read until none is left. */
  private watch(): void {
    this.followed = new Set(this.named());
    if ((this.absentNow().length === 0 && !this.reloadOwed) || this.disposed) {
      this.stopWatching?.();
      this.stopWatching = null;
      return;
    }
    if (this.stopWatching !== null || typeof window === 'undefined') return;
    const ord = window.ord;
    const again = (): void => void this.lookAgain();
    const search = (): void => {
      if (this.mount?.playing() !== false || this.holds > 0 || this.exporting) return;
      const ids = this.absentNow().flatMap((skin) =>
        skin.state === 'away' && skin.reason !== 'off' ? [skin.id] : [],
      );
      // An osu! folder found again is read, which tells of itself.
      if (ids.length > 0) call('sources.findSkins', { ids }).then(again, () => undefined);
      again();
    };
    const timer = window.setInterval(search, LOOK_AGAIN_MS);
    window.addEventListener('focus', search);
    const stops = [
      onLibraryChanged(ord, again),
      onEvent(ord, 'sources.changed', again),
      onEvent(ord, 'export.changed', (queue) => (this.exporting = isExporting(queue))),
    ];
    call('export.queue', {}).then(
      (queue) => (this.exporting = isExporting(queue)),
      () => undefined,
    );
    this.stopWatching = () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', search);
      for (const stop of stops) stop();
    };
  }

  private absentNow(): ({ id: string } & AbsentSkin)[] {
    return this.named().flatMap((id) => {
      const skin = absentSkin(id);
      return skin === null ? [] : [{ id, ...skin }];
    });
  }

  /**
   * Looks at the skins that cannot be read and at `more`: mounts the playback again when one of
   * them is not drawn as it stands now, and settles one that turns out to be gone.
   */
  private async lookAgain(more: readonly string[] = []): Promise<void> {
    const state = this.host.state();
    if (this.disposed || state === null) return;
    if (this.looking) {
      for (const id of more) this.next.add(id);
      return;
    }
    const absent = this.absentNow();
    if (absent.length === 0 && more.length === 0 && !this.reloadOwed) return;
    this.looking = true;
    try {
      const found = await askForSkins([...absent.map(({ id }) => id), ...more]);
      if (found === null || (await new LaterEdit(state).ready()) !== 'here') return;
      const { mount } = this;
      if (mount === null || mount.playing() || this.holds > 0) return;
      if (isTextEntry(document.activeElement)) return;
      if (this.reloadOwed || drawnOtherwise(found)) return mount.reload();
      const lost = skinsIn(found, 'gone').some(({ id }) => absentSkin(id)?.state === 'away');
      this.take(found);
      const told = this.toldOf(state);
      const news =
        lost ||
        skinsIn(found, 'away').some((s) => s.reason === 'elsewhere' && !told.has(placeOf(s)));
      if (news && mount.studioOpen()) await this.settle();
    } finally {
      this.looking = false;
      const next = [...this.next];
      this.next.clear();
      if (next.length > 0) void this.lookAgain(next);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.shown(null);
    this.stopWatching?.();
    this.stopWatching = null;
  }
}
