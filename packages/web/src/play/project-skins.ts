/** What happens to a project on the player screen while its skins cannot be read, or are gone. */

import { LOCAL_SOURCES } from '@ord/core';
import type { ExportQueueState, SkinPresence } from '@ord/core';
import { askToExportWithout } from '../export-ui/away-skins-question.ts';
import { call, onEvent, onLibraryChanged } from '../ipc.ts';
import { isTextEntry } from '../keys/control-keys.ts';
import type { ToastKind } from '../messages.ts';
import { LaterEdit } from '../project/later-edit.ts';
import {
  awayMessage,
  backMessage,
  goneMessage,
  replacementLabel,
  sourceOfSkin,
} from '../project/skin-messages.ts';
import type { AwaySkin, NamedSkin } from '../project/skin-messages.ts';
import {
  skinUsesOf,
  skinsNamedBy,
  skinsOfVideo,
  withoutSkins,
} from '../project/skin-replacement.ts';
import type { StudioState } from '../project/studio-state.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import {
  absentSkin,
  absentSkinIds,
  askForSkins,
  defaultSkinName,
  takeAbsentSkins,
} from '../skin/absent-skins.ts';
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

const isExporting = ({ items }: ExportQueueState): boolean =>
  items.some(({ state }) => state === 'running' || state === 'cancelling');

export class ProjectSkins {
  private readonly host: ProjectSkinsHost;
  private mount: SkinnedMount | null = null;
  /** The skins asked about for the project on screen. */
  private readonly asked = new Set<string>();
  /** The skins replaced in each project: one an undo brought back stays until an export. */
  private readonly replaced = new WeakMap<object, Set<string>>();
  private back: NamedSkin[] = [];
  private holds = 0;
  /** What is drawn is not what was found since: to be mounted again once no export is set up. */
  private reloadOwed = false;
  /** The skins looked for again. */
  private followed: ReadonlySet<string> = new Set();
  private stopFollowing: (() => void) | null = null;
  private exporting = false;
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

  /** Whether the project names a skin it has not been asked where it stands. */
  get unasked(): boolean {
    return this.named().some((id) => !this.asked.has(id));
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
    const ids = this.named().filter((id) => !this.asked.has(id));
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
    this.stopFollowing =
      this.host.state()?.subscribe((change) => {
        if (change === 'project') queueMicrotask(() => this.follow());
      }) ?? null;
    this.tellBack();
    this.watch();
  }

  /**
   * As the studio opens: a skin that is gone is replaced, and the user is told of those that are
   * away. `forExport` replaces also those an undo brought back, and leaves the telling to the
   * question.
   */
  async settle(forExport = false): Promise<Found | null> {
    const state = this.host.state();
    if (state === null) return null;
    const found = await askForSkins(this.named());
    if (found === null || (await new LaterEdit(state).ready()) !== 'here' || this.disposed) {
      return null;
    }
    const drawnOtherwise = [...found].some(
      ([id, skin]) => (skin.state === 'here') === (absentSkin(id) !== null),
    );
    if (drawnOtherwise && this.mount !== null) {
      if (this.holds === 0) {
        this.mount.reload();
        return found;
      }
      this.reloadOwed = true;
      this.watch();
    } else this.take(found);
    const replaced = this.replaced.get(state.lineage);
    const gone = skinsIn(found, 'gone').filter(({ id }) => forExport || !replaced?.has(id));
    this.replace(state, gone);
    if (!forExport) this.tellAway(state, skinsIn(found, 'away'));
    return found;
  }

  private replace(state: StudioState, gone: readonly NamedSkin[]): void {
    const lost = new Set(gone.map(({ id }) => id));
    const replacement = withoutSkins(state.project, lost, currentStyles());
    if (replacement === null) return;
    const name = defaultSkinName();
    if (!state.commit(replacement.changes, replacementLabel(replacement, name)).ok) return;
    this.replaced.set(
      state.lineage,
      new Set([...(this.replaced.get(state.lineage) ?? []), ...lost]),
    );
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
  async beforeExport(): Promise<ReadonlySet<string> | null> {
    const state = this.host.state();
    if (state === null) return new Set();
    const asked = new LaterEdit(state);
    const found = await this.settle(true);
    if (this.disposed || asked.status !== 'here') return null;
    // Without an answer, what was found last counts.
    const away: readonly NamedSkin[] = found === null ? this.absentNow() : skinsIn(found, 'away');
    const lost = new Set(away.map(({ id }) => id));
    const inVideo = skinsOfVideo(state.committed.timeline, currentStyles());
    const missed = away.filter(({ id }) => inVideo.has(id));
    if (missed.length === 0) return lost;
    const { video } = skinUsesOf(state.committed, lost, currentStyles());
    return (await askToExportWithout(missed, video, defaultSkinName())) ? lost : null;
  }

  /** Until the function returned is called the playback is not mounted again for a skin. */
  hold(): () => void {
    this.holds++;
    return () => {
      this.holds--;
      void this.lookAgain();
    };
  }

  /** After a change of the project: an undo can bring back a skin that is away. */
  private follow(): void {
    const { followed } = this;
    this.watch();
    if ([...this.followed].some((id) => !followed.has(id))) void this.lookAgain();
  }

  /** Follows the skins that are away until none is. */
  private watch(): void {
    this.followed = new Set(this.awayNow().map(({ id }) => id));
    if ((this.followed.size === 0 && !this.reloadOwed) || this.disposed) {
      this.stopWatching?.();
      this.stopWatching = null;
      return;
    }
    if (this.stopWatching !== null || typeof window === 'undefined') return;
    const ord = window.ord;
    const again = (): void => void this.lookAgain();
    const search = (): void => {
      if (this.mount?.playing() !== false || this.holds > 0 || this.exporting) return;
      const away = this.awayNow().filter(({ reason }) => reason !== 'off');
      const sources = LOCAL_SOURCES.filter((source) =>
        away.some(({ id }) => sourceOfSkin(id) === source),
      );
      // Looking into the osu! folders again tells of itself when it finds a change.
      if (sources.length > 0) call('sources.check', { sources }).then(again, () => undefined);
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
    // Most projects name no such skin: this is asked for on every change of the project.
    if ([...absentSkinIds()].length === 0) return [];
    return this.named().flatMap((id) => {
      const skin = absentSkin(id);
      return skin === null ? [] : [{ id, ...skin }];
    });
  }

  private awayNow(): AwaySkin[] {
    return this.absentNow().flatMap((skin) => (skin.state === 'away' ? [skin] : []));
  }

  /** Mounts the playback again when a skin that was away is back, and settles one that is gone. */
  private async lookAgain(): Promise<void> {
    const state = this.host.state();
    if (this.looking || this.disposed || state === null) return;
    const away = this.awayNow().map(({ id }) => id);
    if (away.length === 0 && !this.reloadOwed) return;
    this.looking = true;
    try {
      const found = await askForSkins(away);
      if (found === null || (await new LaterEdit(state).ready()) !== 'here') return;
      const { mount } = this;
      if (mount === null || mount.playing() || this.holds > 0) return;
      if (isTextEntry(document.activeElement)) return;
      if (this.reloadOwed || skinsIn(found, 'here').length > 0) return mount.reload();
      this.take(found);
      const told = this.toldOf(state);
      const news =
        skinsIn(found, 'gone').length > 0 ||
        skinsIn(found, 'away').some((s) => s.reason === 'elsewhere' && !told.has(placeOf(s)));
      if (news && mount.studioOpen()) await this.settle();
    } finally {
      this.looking = false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.shown(null);
    this.stopWatching?.();
    this.stopWatching = null;
  }
}
