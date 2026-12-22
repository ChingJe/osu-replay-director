/**
 * The "Style folders" section of the Layouts tab: the look folders the project follows, one row
 * each (see `look-folder-row.ts`), and `New style folder…` and `Open style folder…`. The section
 * is drawn again when the links change; what a click does is asked of the links and the main
 * process, and the project follows the answer.
 */

import { styleIdsByRole } from '@ord/core/style-folders';
import { shapeOfLayoutPreset } from '@ord/core';
import type { LayoutPresetParts, StyleFolderState } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { openImportDialog } from '../../layout-presets-ui/import-dialog.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import { putLookIn } from '../../layout-presets/look-put-in.ts';
import { installedLook } from '../../layout-presets/look-steps.ts';
import { describeError } from '../../messages.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { LaterEdit, mayApply } from '../../project/later-edit.ts';
import { holdsLink, lookMisfit } from '../../project/look-plan.ts';
import { refreshStylePacks } from '../../project/pack-list.ts';
import { linksOf } from '../../project/style-links.ts';
import type { ProjectMark, StyleLinks } from '../../project/style-links.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { bin } from '../library/bin.ts';
import type { BinState } from '../library/bin.ts';
import { focusAfterRemoval } from '../style/style-folder-attention.ts';
import { tellFolderShrunk } from './layouts-apply.ts';
import { lookRow } from './look-folder-row.ts';
import { showRefusal } from '../style/style-folder-commands.ts';
import { openNewLookDialog } from './new-look-dialog.ts';

/** What the section is made from. */
export interface LookFoldersConfig {
  readonly state: StudioState;
  readonly layoutPresets: LayoutPresetLibrary;
  readonly bins: BinState;
  readonly prefs: () => Prefs;
  /** The look as the project has it now. */
  readonly parts: () => Promise<LayoutPresetParts>;
  readonly appVersion: () => string;
  readonly saveAsNew: () => Promise<void>;
  /** The section is stale. */
  readonly changed: () => void;
}

export class LookFolders {
  private readonly config: LookFoldersConfig;
  private watching: { links: StyleLinks; stop: () => void } | null = null;

  constructor(config: LookFoldersConfig) {
    this.config = config;
  }

  dispose(): void {
    this.watching?.stop();
    this.watching = null;
  }

  /** The links of the project; the section is drawn again when they change. */
  private links(): StyleLinks | null {
    const links = linksOf(this.config.state);
    if (links === null || this.watching?.links === links) return links;
    this.watching?.stop();
    this.watching = links === null ? null : { links, stop: links.onChange(this.config.changed) };
    return links;
  }

  /** `Stop watching`: the keyboard goes to the next row, or to `New style folder…`, once this row is gone. */
  private async stop(links: StyleLinks, folder: StyleFolderState): Promise<void> {
    const rows = links.states().filter((known) => known.kind === 'look');
    const next = rows[rows.findIndex((known) => known.link === folder.link) + 1];
    await links.stop(folder.link);
    focusAfterRemoval(folder.link, next?.link ?? null, 'folder-stop', 'new-style-folder');
  }

  /** `Install…`: installs the styles of the version shown (the layout preset file the main process makes of it), then the project draws them. */
  private async install(links: StyleLinks, folder: StyleFolderState): Promise<void> {
    const { state, layoutPresets } = this.config;
    const work = new LaterEdit(state);
    const token = await call('styleFolders.offer', { link: folder.link });
    const preview = await call('layoutPresets.previewImport', { token });
    const run: Parameters<typeof openImportDialog>[1] = async (choice) => {
      const { layoutPreset } = await call('layoutPresets.import', {
        token,
        sha256: preview.sha256,
        parts: choice.parts,
        name: choice.name,
        stylePacks: choice.stylePacks,
      });
      await refreshStylePacks().catch((error: unknown) => console.error(error));
      await layoutPresets.refresh();
      if (!(await mayApply(work, layoutPreset.manifest.name, showToast, 'installed'))) return;
      const made = await installedLook(links, state, folder, styleIdsByRole(layoutPreset));
      if (!made) showToast('No style of the folder was installed.', 'error');
    };
    openImportDialog(preview, run, null, (name) =>
      layoutPresets.nameRefusal(name, shapeOfLayoutPreset(preview.layoutPreset)),
    );
  }

  /** `Open style folder…`: a folder that holds a whole look; one the project has not applied before is put in it as one step. */
  private async open(links: StyleLinks): Promise<void> {
    const mark = links.here();
    try {
      const answer = await call('styleFolders.open', { type: 'look' });
      if (answer.status === 'cancelled') return;
      if (answer.status === 'refused') {
        showRefusal(answer.name, answer.problems, answer.omitted);
        return;
      }
      if (answer.status === 'wrongType') {
        showRefusal(answer.name, ['The folder holds one style, not a whole look.'], 0);
        return;
      }
      if (!links.isHere(mark)) {
        await links.discard(answer.state.link);
        return;
      }
      await this.use(links, answer.state, mark);
    } catch (error) {
      showToast(describeError(error), 'error');
    }
  }

  /** Follows `folder` in the project, putting the whole look in first unless what the project holds of it follows by itself. */
  private async use(links: StyleLinks, folder: StyleFolderState, mark: ProjectMark): Promise<void> {
    // A link the project had already is not one to give up when this goes wrong.
    const known = links.states().some(({ link }) => link === folder.link);
    const linked = known ? null : folder.link;
    try {
      const { state } = this.config;
      const misfit = lookMisfit(folder, state.committed.timeline);
      if (misfit !== null) {
        if (linked !== null) await links.discard(linked);
        showToast(misfit, 'error');
        return;
      }
      // Asked before the link is adopted: what the project holds of the folder now.
      const follows =
        folder.applied !== null && holdsLink(state.committed, folder) && links.follows(folder);
      links.adopt(folder);
      // A folder the project took a version of before, and still holds something of, is followed
      // by the usual merge; any other (new to the project, another look put in meanwhile, or one
      // that changed its shape) is put in whole.
      if (follows) return;
      await putLookIn({
        links,
        state,
        folder,
        label: 'Open style folder',
        mark,
        followed: known,
        prefs: this.config.prefs(),
        shrunk: (notes) => tellFolderShrunk(state, folder.name, notes),
      });
    } catch (error) {
      // As it was before: no link.
      if (linked !== null) await links.discard(linked);
      showToast(describeError(error), 'error');
    }
  }

  render(): HTMLElement[] {
    const links = this.links();
    if (links === null) return [];
    const { config } = this;
    const folders = links.states().filter((folder) => folder.kind === 'look');
    const row = (folder: StyleFolderState): HTMLElement =>
      lookRow(
        {
          links,
          state: config.state,
          parts: config.parts,
          appVersion: config.appVersion,
          saveAsNew: config.saveAsNew,
          refreshLayoutPresets: () => config.layoutPresets.refresh(),
          openAgain: (shown) => this.use(links, shown, links.here()),
          install: (shown) => this.install(links, shown),
          stop: (shown) => this.stop(links, shown),
        },
        folder,
      );
    const add = (label: string, name: string, run: () => void): HTMLElement => {
      const node = el('button', {
        class: 'btn btn--ghost btn--sm studio-add',
        text: label,
        attrs: { type: 'button', 'data-studio': name },
      });
      node.prepend(icon(name === 'new-style-folder' ? 'plus' : 'upload', 'sm'));
      node.addEventListener('click', run);
      return node;
    };
    return bin(
      config.bins,
      { id: 'layouts-folders', title: 'Style folders', count: folders.length },
      [
        ...folders.map(row),
        add(
          'New style folder…',
          'new-style-folder',
          () =>
            void openNewLookDialog({
              links,
              state: config.state,
              prefs: config.prefs,
              parts: config.parts,
              appVersion: config.appVersion,
              saved: config.layoutPresets.layoutPresets,
            }),
        ),
        add('Open style folder…', 'open-style-folder', () => void this.open(links)),
      ],
    );
  }
}
