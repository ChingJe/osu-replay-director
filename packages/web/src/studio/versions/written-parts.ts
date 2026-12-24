import { isGrownFrom } from '../../playback/kept-website.ts';
import type { StudioProject } from '../../project/project.ts';

type ProjectPart = 'edited' | 'measured';

const PART_OF = {
  scenes: 'edited',
  skipIntro: 'edited',
  auto: 'edited',
  timeline: 'edited',
  inOut: 'edited',
  loudness: 'measured',
  media: 'edited',
  layoutPresetId: 'edited',
  madeChanges: 'edited',
  thumbnail: 'edited',
  youtube: 'edited',
  website: 'edited',
} satisfies Record<keyof StudioProject, ProjectPart>;

const FIELDS = Object.keys(PART_OF) as (keyof StudioProject)[];

function samePart(part: ProjectPart, a: StudioProject, b: StudioProject): boolean {
  // The kept website data only grows by itself, which is stored as a measure is.
  if (part === 'measured' && a.website !== b.website) return false;
  return FIELDS.every((field) => {
    if (PART_OF[field] !== part) return true;
    if (field === 'website') return isGrownFrom(a.website, b.website);
    return Object.is(a[field], b[field]);
  });
}

export class WrittenParts {
  private readonly last: Record<ProjectPart, StudioProject>;

  constructor(opened: StudioProject) {
    this.last = { edited: opened, measured: opened };
  }

  wrote(project: StudioProject): void {
    this.last.edited = project;
    this.last.measured = project;
  }

  fitted(from: StudioProject, to: StudioProject): void {
    for (const part of ['edited', 'measured'] as const) {
      // A part that was not written yet must stay so, or a change made during a drag is lost.
      if (samePart(part, this.last[part], from)) this.last[part] = to;
    }
  }

  /** Null: both are written. `edited` comes first, since a write takes the whole project. */
  unwritten(project: StudioProject): ProjectPart | null {
    if (!samePart('edited', this.last.edited, project)) return 'edited';
    return samePart('measured', this.last.measured, project) ? null : 'measured';
  }
}
