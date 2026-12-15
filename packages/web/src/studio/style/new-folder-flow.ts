/**
 * What the dialogs that make a new style folder (`new-style-folder-dialog.ts`,
 * `layout-presets/new-look-dialog.ts`) do alike after the main process has made the folder: the
 * dialog's own close, an answer that comes too late, taking the start shown back before the step,
 * and putting the start shown again when the step fails. Each dialog says what its step is and
 * how its start is shown.
 */

import type { StyleFolderState } from '@ord/core';
import type { ProjectMark, StyleLinks } from '../../project/style-links.ts';

/** How a step that puts a new folder in the project ended: `left` when the page was left before it was made. */
export type FolderStep = 'done' | 'left';

/** How a dialog shows its start. */
export interface NewFolderFlowHost {
  /** Shows the start chosen as an edit in progress. */
  show(): void;
  /** Takes the edit in progress back; may be called when none is shown. */
  takeBack(): void;
}

export class NewFolderFlow {
  private isClosed = false;
  private previewing = true;
  private readonly links: StyleLinks;
  private readonly host: NewFolderFlowHost;

  constructor(links: StyleLinks, host: NewFolderFlowHost) {
    this.links = links;
    this.host = host;
  }

  /** Whether the dialog was closed; an answer that comes after is not used. */
  get closed(): boolean {
    return this.isClosed;
  }

  /** The project the dialog was opened in, taken when the person asks for the folder. */
  here(): ProjectMark {
    return this.links.here();
  }

  /** The dialog was closed: whatever is shown of a start that was not made into a folder is taken back. */
  close(): void {
    this.isClosed = true;
    if (this.previewing) this.host.takeBack();
  }

  /**
   * Follows the answer `state` of the main process that made a folder, for the project `mark`:
   * its link is stopped when the dialog was closed or the page left the project meanwhile; else
   * the start shown is taken back, the link is followed and `step` puts the folder in the project.
   * When `step` throws, the link is stopped and the start is shown again (when the dialog is
   * still open), and the error goes on. Resolves true when `step` ended `done`: the dialog is to
   * close.
   */
  async finish(
    state: StyleFolderState,
    mark: ProjectMark,
    step: (state: StyleFolderState) => Promise<FolderStep>,
  ): Promise<boolean> {
    if (this.isClosed || !this.links.isHere(mark)) {
      await this.links.discard(state.link);
      return false;
    }
    this.previewing = false;
    this.host.takeBack();
    this.links.adopt(state);
    try {
      return (await step(state)) === 'done';
    } catch (error) {
      await this.links.discard(state.link);
      if (!this.isClosed) {
        this.previewing = true;
        this.host.show();
      }
      throw error;
    }
  }
}
