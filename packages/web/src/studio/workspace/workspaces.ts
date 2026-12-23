/**
 * The studio's two workspaces, chosen in the top bar ("Video | Thumbnail"): the video's (the
 * monitor, the library, the inspector and the timeline) and the thumbnail's, which covers them
 * with its own panels around a still canvas. The thumbnail's workspace is made when it is first
 * shown; the playback is paused while it shows (its keys are then the workspace's, never the
 * player's), and the studio goes back to the video's when it is closed.
 */

import type { AssetRef, BoardQuery, ThumbnailDesign } from '@ord/core';
import { el } from '../../dom.ts';
import { PLAYER_SHORTCUTS, STUDIO_SHORTCUTS, matchShortcut } from '../../keys/shortcuts.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import type { SourceData } from '../../thumbnail/source-data.ts';
import type { ThumbnailStyleRows } from '../../thumbnail/style-input.ts';
import type { WebsiteStatus } from '../../project/website-status.ts';
import { ThumbnailWorkspace } from '../../thumbnail/thumbnail-workspace.ts';
import { Segmented } from '../../ui/segmented.ts';
import type { ToastKind } from '../../messages.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { projectPictures } from '../media/media-rows.ts';

export type StudioWorkspace = 'video' | 'thumbnail';

/** Where the thumbnail's data comes from (the play the studio's playback plays). */
export interface ThumbnailHost {
  /** The data of the project's own play, with the place on the board `query` names. */
  projectData(query: Readonly<BoardQuery>): Promise<SourceData>;
  /** Data that was `partial` is made again when it is next asked for. */
  retry(): void;
  /** Has `draw` save the thumbnail in the design it is given; null when the user does not save it after all. */
  save<T>(draw: (design: Readonly<ThumbnailDesign>) => Promise<T>): Promise<T | null>;
}

export interface StudioWorkspacesConfig {
  /** The playback screen: marked `data-workspace` with the workspace shown. */
  readonly screen: HTMLElement;
  readonly state: StudioState;
  readonly thumbnail: ThumbnailHost;
  readonly layoutPresets: LayoutPresetLibrary;
  /** The thumbnail's style picker and the rows under it (the studio's own style section). */
  readonly styleRows: ThumbnailStyleRows;
  /** The acronyms of the replay's mods ("Same as replay" lists those). */
  replayMods(): readonly string[];
  /** What the panels lack of the osu! website. */
  readonly website: WebsiteStatus;
  pause(): void;
  toast(message: string, kind?: ToastKind): void;
  /** The workspace shown changed (the video's panels are drawn again when it is theirs). */
  changed(workspace: StudioWorkspace): void;
}

export class StudioWorkspaces {
  /** The top bar's part: the switch, and the thumbnail's buttons while it shows. */
  readonly element: HTMLElement;
  private readonly config: StudioWorkspacesConfig;
  private readonly switch: Segmented<StudioWorkspace>;
  private workspace: ThumbnailWorkspace | null = null;
  private shown: StudioWorkspace = 'video';

  constructor(config: StudioWorkspacesConfig) {
    this.config = config;
    this.switch = new Segmented<StudioWorkspace>({
      label: 'Workspace',
      name: 'studio-workspace',
      value: 'video',
      options: [
        { value: 'video', label: 'Video' },
        { value: 'thumbnail', label: 'Thumbnail' },
      ],
      onChange: (value) => this.show(value),
    });
    this.element = el('div', { class: 'studio-workspaces' }, [this.switch.element]);
  }

  /** Whether the thumbnail's workspace shows. */
  get thumbnail(): boolean {
    return this.shown === 'thumbnail';
  }

  /** The workspace shown. */
  get current(): StudioWorkspace {
    return this.shown;
  }

  show(workspace: StudioWorkspace): void {
    if (workspace === this.shown) return;
    this.shown = workspace;
    this.switch.setValue(workspace);
    const { screen } = this.config;
    screen.dataset.workspace = workspace;
    if (workspace === 'thumbnail') {
      this.config.pause();
      const shown = this.made();
      screen.append(shown.element);
      this.element.append(shown.actions);
      shown.show();
    } else if (this.workspace !== null) {
      this.workspace.escape();
      this.workspace.element.remove();
      this.workspace.actions.remove();
    }
    this.config.changed(workspace);
  }

  private made(): ThumbnailWorkspace {
    const { config } = this;
    this.workspace ??= new ThumbnailWorkspace({
      state: config.state,
      styleRows: config.styleRows,
      replayMods: () => config.replayMods(),
      website: config.website,
      projectData: (query) => config.thumbnail.projectData(query),
      save: (draw) => config.thumbnail.save(draw),
      layoutPresets: config.layoutPresets,
      pictures: () => projectPictures(config.state.project),
      toast: (message, kind) => config.toast(message, kind),
    });
    return this.workspace;
  }

  addPicture(picture: AssetRef): void {
    this.show('thumbnail');
    this.made().addPicture(picture);
  }

  /** The project changed: the thumbnail's workspace, while it shows, is drawn again. */
  update(): void {
    if (this.thumbnail) this.workspace?.update();
  }

  /**
   * The keys while the thumbnail's workspace shows: its own, and the player's and the video's
   * taken from them (they would act on the playback hidden under it), but for E (the studio
   * on and off). Returns whether `event` was taken.
   */
  key(event: KeyboardEvent): boolean {
    if (!this.thumbnail || this.workspace === null) return false;
    if (this.workspace.key(event)) return true;
    if (matchShortcut(STUDIO_SHORTCUTS, event)?.action.type === 'toggle') return false;
    return (
      matchShortcut(PLAYER_SHORTCUTS, event) !== null ||
      matchShortcut(STUDIO_SHORTCUTS, event) !== null
    );
  }

  /** Esc while the thumbnail's workspace shows; returns whether it was taken. */
  escape(): boolean {
    return this.thumbnail && this.workspace?.escape() === true;
  }

  destroy(): void {
    this.workspace?.destroy();
    this.element.remove();
    delete this.config.screen.dataset.workspace;
  }
}
