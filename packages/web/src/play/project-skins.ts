/**
 * The skins of the project on the player screen that cannot be read. One that is only away (its
 * osu! folder is off or not there, say) changes nothing of the project: the default skin is drawn
 * until it is back, and the user is told once. One that is gone is replaced, as a step of the
 * history.
 */

import type { SkinPresence } from '@ord/core';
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
import { skinsNamedBy, withoutSkins } from '../project/skin-replacement.ts';
import type { StudioState } from '../project/studio-state.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { absentSkin, askForSkins, defaultSkinName, takeAbsentSkins } from '../skin/absent-skins.ts';
import { showToast } from '../ui/toast.ts';

type Found = ReadonlyMap<string, SkinPresence>;

/** How often the skins that are away are looked for again. */
const LOOK_AGAIN_MS = 20_000;

/** The sources whose skins the user was told are away in this run, by project. */
const told = new WeakMap<object, Set<string>>();
const toldFiles = new Map<string, Set<string>>();

/** The playback on screen, as far as the skins need it. */
export interface SkinnedMount {
  /** Mounts the playback again where it is, with the skins that can be read now. */
  reload(): void;
  studioOpen(): boolean;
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

export class ProjectSkins {
  private readonly host: ProjectSkinsHost;
  private mount: SkinnedMount | null = null;
  /** The skins asked about for the project on screen. */
  private readonly asked = new Set<string>();
  /** The skins replaced in each project: one an undo brought back stays until an export. */
  private readonly replaced = new WeakMap<object, Set<string>>();
  private back: NamedSkin[] = [];
  private holds = 0;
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

  private take(found: Found): void {
    for (const id of takeAbsentSkins(found)) {
      windowModIcons().readAgain(id);
      this.back.push({ id, name: found.get(id)!.name });
    }
    this.watch();
  }

  /** The playback is on the screen, drawn with what the last look found; null: it is not. */
  shown(mount: SkinnedMount | null): void {
    this.mount = mount;
    if (mount !== null) this.watch();
  }

  /**
   * As the studio opens: a skin that is gone is replaced, and the user is told of those that are
   * away. `everyGone` replaces also those an undo brought back.
   */
  async settle(everyGone = false): Promise<Found | null> {
    const state = this.host.state();
    if (state === null) return null;
    const found = await askForSkins(this.named());
    if (found === null || (await new LaterEdit(state).ready()) !== 'here' || this.disposed) {
      return null;
    }
    const drawnOtherwise = [...found].some(
      ([id, skin]) => (skin.state === 'here') === (absentSkin(id) !== null),
    );
    if (drawnOtherwise && this.holds === 0 && this.mount !== null) {
      this.mount.reload();
      return found;
    }
    this.take(found);
    this.tellBack();
    const replaced = this.replaced.get(state.lineage);
    const gone = skinsIn(found, 'gone').filter(({ id }) => everyGone || !replaced?.has(id));
    this.replace(state, gone);
    this.tellAway(state, skinsIn(found, 'away'));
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
    const bySource = new Map<string, AwaySkin[]>();
    for (const skin of away) {
      const source = sourceOfSkin(skin.id) ?? '';
      bySource.set(source, [...(bySource.get(source) ?? []), skin]);
    }
    for (const [source, skins] of bySource) {
      if (seen.has(source)) continue;
      seen.add(source);
      const lost = new Set(skins.map(({ id }) => id));
      const replacement = withoutSkins(state.project, lost, currentStyles());
      if (replacement !== null)
        this.say(awayMessage(skins, replacement, defaultSkinName()), 'warning');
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
    const mentioned = back.filter(({ id }) => seen.has(sourceOfSkin(id) ?? ''));
    for (const { id } of mentioned) seen.delete(sourceOfSkin(id) ?? '');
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
    const found = await this.settle(true);
    const state = this.host.state();
    if (found === null || state === null) return new Set();
    const away = skinsIn(found, 'away');
    const lost = new Set(away.map(({ id }) => id));
    const replacement = withoutSkins(state.committed, lost, currentStyles());
    if (replacement === null) return new Set();
    return (await askToExportWithout(away, replacement, defaultSkinName())) ? lost : null;
  }

  /** Until the function returned is called the playback is not mounted again for a skin. */
  hold(): () => void {
    this.holds++;
    return () => {
      this.holds--;
      void this.lookAgain();
    };
  }

  /** Follows the skins that are away until none is. */
  private watch(): void {
    const away = this.awayNow();
    if (away.length === 0 || this.disposed) {
      this.stopWatching?.();
      this.stopWatching = null;
      return;
    }
    if (this.stopWatching !== null || typeof window === 'undefined') return;
    const ord = window.ord;
    const again = (): void => void this.lookAgain();
    const search = (): void => {
      const off = this.awayNow().every((skin) => skin.reason === 'off');
      // Looking into the osu! folders again tells of itself when it finds a change.
      if (!off) call('sources.check', {}).then(again, () => undefined);
      again();
    };
    const timer = window.setInterval(search, LOOK_AGAIN_MS);
    window.addEventListener('focus', search);
    const stops = [onLibraryChanged(ord, again), onEvent(ord, 'sources.changed', again)];
    this.stopWatching = () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', search);
      for (const stop of stops) stop();
    };
  }

  private awayNow(): AwaySkin[] {
    return this.named().flatMap((id) => {
      const skin = absentSkin(id);
      return skin?.state === 'away' ? [{ id, ...skin }] : [];
    });
  }

  /** Mounts the playback again when a skin that was away is back, and settles one that is gone. */
  private async lookAgain(): Promise<void> {
    const state = this.host.state();
    if (this.looking || this.disposed || state === null) return;
    this.looking = true;
    try {
      const found = await askForSkins(this.awayNow().map(({ id }) => id));
      if (found === null || (await new LaterEdit(state).ready()) !== 'here') return;
      const { mount } = this;
      if (mount === null || this.holds > 0 || isTextEntry(document.activeElement)) return;
      if (skinsIn(found, 'here').length > 0) return mount.reload();
      this.take(found);
      if (skinsIn(found, 'gone').length > 0 && mount.studioOpen()) await this.settle();
    } finally {
      this.looking = false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.mount = null;
    this.stopWatching?.();
    this.stopWatching = null;
  }
}
