/** What the files take along is chosen once for all of them; Cancel while writing keeps those written. */

import { planPacking } from '@ord/core';
import type { ProjectExportPlan, ProjectPack, ProjectSummary } from '@ord/core';
import {
  WEBSITE_NOTE,
  beatmapSetBlock,
  notPackedText,
  replayBlock,
  websiteBlock,
  websiteLeftText,
} from '../../assets/pack-model.ts';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { settleSaves } from '../../project/save-guard.ts';
import { whyNotSaved } from '../../save-problems.ts';
import { formatBytes, plural } from '../../text-format.ts';
import { openDialog } from '../../ui/dialog.ts';
import { showToast } from '../../ui/toast.ts';
import { nameOfProject, problemList, projectNames, unreadLines } from './project-names.ts';
import type { ProjectProblem } from './project-names.ts';

interface Taken {
  readonly media: boolean;
  readonly replays: boolean;
  readonly beatmapSets: boolean;
  readonly website: boolean;
}

function readableReplays({ replays }: ProjectExportPlan): { hash: string; bytes: number }[] {
  return replays.flatMap(({ hash, bytes }) => (bytes === null ? [] : [{ hash, bytes }]));
}

function packOf(plan: ProjectExportPlan, taken: Taken): ProjectPack {
  return {
    assets: taken.media ? [...planPacking(plan.assets).packed] : [],
    replays: taken.replays
      ? readableReplays(plan).flatMap(({ hash, bytes }) =>
          replayBlock(bytes) === null ? [hash] : [],
        )
      : [],
    beatmapSet:
      taken.beatmapSets &&
      plan.beatmapSet !== null &&
      beatmapSetBlock(plan.beatmapSet.bytes) === null,
    website: taken.website && plan.website !== null && websiteBlock(plan.website) === null,
  };
}

function bytesOf(plan: ProjectExportPlan, taken: Taken): number {
  const pack = packOf(plan, taken);
  const packed = new Set(pack.assets);
  return (
    plan.assets.reduce((sum, asset) => sum + (packed.has(asset.sha256) ? asset.bytes : 0), 0) +
    readableReplays(plan).reduce(
      (sum, { hash, bytes }) => sum + (pack.replays.includes(hash) ? bytes : 0),
      0,
    ) +
    (pack.beatmapSet ? plan.beatmapSet!.bytes : 0) +
    (pack.website ? plan.website!.bytes : 0)
  );
}

/** Exports `projects` after what is waiting has been written, as one project alone is. */
export async function exportProjects(projects: readonly ProjectSummary[]): Promise<void> {
  if (!(await settleSaves())) {
    showToast(
      whyNotSaved(
        'The files would hold older versions of the projects, so they were not exported.',
      ),
      'error',
    );
    return;
  }
  openExportProjectsDialog(projects);
}

function openExportProjectsDialog(projects: readonly ProjectSummary[]): void {
  const plans = new Map<string, ProjectExportPlan>();
  const leftOut = new Map<string, string>();
  for (const project of projects)
    if (project.damaged || project.meta === null) leftOut.set(project.id, 'Unreadable');
  const taken = { media: true, replays: true, beatmapSets: false, website: true };
  let state: 'reading' | 'ready' | 'writing' | 'closed' = 'reading';
  let stopping = false;

  const { body, footer, close } = openDialog({
    title: `Export ${plural(projects.length - leftOut.size, 'project')}`,
    name: 'export-projects',
    canClose: () => {
      if (state !== 'writing') return true;
      stopping = true;
      cancel.disabled = true;
      progress.textContent = 'Stopping after this file…';
      return false;
    },
    onClose: () => {
      state = 'closed';
    },
  });
  const sizes = new Map<string, HTMLElement>();
  const names = projectNames(projects, (project) => {
    const size = el('span', { class: 'project-names__size', text: '…' });
    sizes.set(project.id, size);
    return size;
  });
  const total = el('b', { attrs: { 'data-pack-total': '' } });
  const notPacked = el('p', { class: 'faint', attrs: { 'data-pack-not-packed': '' } });
  const progress = el('p', { attrs: { 'data-field': 'progress', role: 'status', hidden: '' } });

  const boxes: { draw(): void; box: HTMLInputElement }[] = [];
  const takeRow = (
    key: keyof Taken,
    label: string,
    say: (count: number) => string,
    countOf: (plan: ProjectExportPlan) => number,
  ): HTMLElement => {
    const box = el('input', { attrs: { type: 'checkbox', 'data-take': key } });
    const what = el('small', { class: 'faint' });
    const size = el('span', { class: 'pack-row__size' });
    box.addEventListener('change', () => {
      taken[key] = box.checked;
      draw();
    });
    const alone: Taken = {
      media: false,
      replays: false,
      beatmapSets: false,
      website: false,
      [key]: true,
    };
    boxes.push({
      box,
      draw() {
        const all = [...plans.values()];
        const count = all.reduce((sum, plan) => sum + countOf(plan), 0);
        what.textContent = say(count);
        size.textContent = formatBytes(all.reduce((sum, plan) => sum + bytesOf(plan, alone), 0));
        box.disabled = state === 'writing' || (state === 'ready' && count === 0);
        box.checked = taken[key] && !(state === 'ready' && count === 0);
      },
    });
    return el('label', { class: 'pack-row' }, [
      box,
      el('span', { class: 'pack-row__what' }, [el('b', { text: label }), what]),
      size,
    ]);
  };
  const counted = (noun: string) => (count: number) => plural(count, noun);
  const takeAlong = el('div', { class: 'pack-section' }, [
    el('b', { text: 'Take along, in each file' }),
    takeRow('media', 'Media files', counted('file'), (plan) => plan.assets.length),
    takeRow('replays', 'Replays', counted('replay'), (plan) => readableReplays(plan).length),
    takeRow('beatmapSets', 'Beatmap sets', counted('set'), (plan) =>
      plan.beatmapSet === null ? 0 : 1,
    ),
  ]);
  /** In the list once a chosen project turns out to keep website data. */
  const websiteRow = takeRow(
    'website',
    'Website data',
    () => WEBSITE_NOTE,
    (plan) => (plan.website === null ? 0 : 1),
  );
  const websiteLeft = el('p', { class: 'faint', attrs: { 'data-pack-website-left': '' } });
  body.append(names, takeAlong, notPacked, websiteLeft, progress);
  const cancel = el('button', {
    class: 'btn',
    text: 'Cancel',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });
  cancel.addEventListener('click', close);
  const choose = el('button', {
    class: 'btn btn--primary',
    text: 'Choose folder…',
    attrs: { type: 'button', 'data-action': 'export' },
  });
  footer.append(total, el('span', { class: 'toolbar__spacer' }), cancel, choose);

  function draw(): void {
    for (const [id, size] of sizes) {
      const plan = plans.get(id);
      const why = leftOut.get(id);
      size.textContent =
        why !== undefined
          ? 'Left out'
          : plan === undefined
            ? '…'
            : formatBytes(bytesOf(plan, taken));
      if (why !== undefined) size.dataset.tip = why;
      size.parentElement!.classList.toggle('is-out', why !== undefined);
    }
    if ([...plans.values()].some((plan) => plan.website !== null)) {
      if (websiteRow.parentElement === null) takeAlong.append(websiteRow);
    }
    for (const box of boxes) box.draw();
    const chosen = taken.website
      ? projects.flatMap((project) => {
          const website = plans.get(project.id)?.website;
          return website == null ? [] : [{ ...website, name: nameOfProject(project) }];
        })
      : [];
    const left = websiteLeftText(chosen);
    websiteLeft.textContent = left ?? '';
    websiteLeft.hidden = left === null;
    const bytes = [...plans.values()].reduce((sum, plan) => sum + bytesOf(plan, taken), 0);
    const out = leftOut.size === 0 ? '' : ` · ${leftOut.size} left out`;
    total.textContent =
      state === 'reading'
        ? 'Reading the projects…'
        : `Total: ${formatBytes(bytes)} (and the projects) in ${plural(plans.size, 'file')}${out}`;
    const tooLarge = taken.media
      ? [...plans.values()].flatMap((plan) => {
          const packed = planPacking(plan.assets).packed;
          return plan.assets.filter((asset) => !packed.has(asset.sha256));
        })
      : [];
    const text = notPackedText([...new Set(tooLarge.map((asset) => asset.name))]);
    notPacked.textContent = text ?? '';
    notPacked.hidden = text === null;
    choose.disabled = state !== 'ready' || plans.size === 0;
  }

  async function readPlans(): Promise<void> {
    for (const { id } of projects) {
      if (leftOut.has(id)) continue;
      try {
        plans.set(id, await call('projects.exportPlan', { id }));
      } catch (error) {
        leftOut.set(id, describeError(error));
      }
      if (state === 'closed') return;
      draw();
    }
    state = 'ready';
    draw();
    choose.focus();
  }

  async function write(): Promise<void> {
    choose.disabled = true;
    const folder = await call('projects.pickExportFolder', {}).catch((error: unknown) => {
      showToast(describeError(error), 'error');
      return null;
    });
    if (state === 'closed') return;
    if (folder === null) {
      draw();
      return;
    }
    state = 'writing';
    progress.hidden = false;
    draw();
    const going = projects.filter((project) => plans.has(project.id));
    const failed: ProjectProblem[] = [];
    const noticed: ProjectProblem[] = [];
    let written = 0;
    for (const [at, project] of going.entries()) {
      if (stopping) break;
      progress.textContent = `Exporting ${at + 1} of ${going.length}: ${nameOfProject(project)}`;
      try {
        const plan = plans.get(project.id)!;
        const { unread, notices } = await call('projects.exportInto', {
          id: project.id,
          pack: packOf(plan, taken),
          folder: folder.token,
        });
        written++;
        const told = [...unreadLines(plan.replays, unread), ...notices];
        if (told.length > 0) noticed.push({ project, why: told.join(' ') });
      } catch (error) {
        failed.push({ project, why: describeError(error) });
      }
    }
    const notTried = going.slice(written + failed.length);
    state = 'ready';
    close();
    tellExported(
      { written, asked: going.length, folder: folder.path },
      [...failed, ...notTried.map((project) => ({ project, why: 'Cancelled before it' }))],
      noticed,
    );
  }

  choose.addEventListener('click', () => void write());
  draw();
  cancel.focus();
  void readPlans();
}

function tellExported(
  { written, asked, folder }: { written: number; asked: number; folder: string },
  missing: readonly ProjectProblem[],
  noticed: readonly ProjectProblem[],
): void {
  if (missing.length === 0 && noticed.length === 0) {
    showToast(`Exported ${plural(written, 'project')} to ${folder}.`, 'success');
    return;
  }
  const { body, footer, close } = openDialog({
    title: `Exported ${written} of ${plural(asked, 'project')}`,
    name: 'projects-exported',
  });
  if (written > 0) body.append(el('p', { text: `The files written are in ${folder}.` }));
  if (missing.length > 0) body.append(el('p', { text: 'Not exported:' }), problemList(missing));
  if (noticed.length > 0)
    body.append(el('p', { text: 'Exported without everything asked for:' }), problemList(noticed));
  const done = el('button', { class: 'btn', text: 'Close', attrs: { type: 'button' } });
  done.addEventListener('click', close);
  footer.append(done);
  done.focus();
}
