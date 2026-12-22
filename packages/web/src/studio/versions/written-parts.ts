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
  thumbnail: 'edited',
  youtube: 'edited',
} satisfies Record<keyof StudioProject, ProjectPart>;

const FIELDS = Object.keys(PART_OF) as (keyof StudioProject)[];

function samePart(part: ProjectPart, a: StudioProject, b: StudioProject): boolean {
  return FIELDS.every((field) => PART_OF[field] !== part || Object.is(a[field], b[field]));
}

/** What of the open project is written: what a person edits and what the app measures, apart. */
export class WrittenParts {
  private readonly last: Record<ProjectPart, StudioProject>;

  constructor(opened: StudioProject) {
    this.last = { edited: opened, measured: opened };
  }

  wrote(project: StudioProject): void {
    this.last.edited = project;
    this.last.measured = project;
  }

  /** `from` was fitted to the play, which gave `to`. */
  fitted(from: StudioProject, to: StudioProject): void {
    for (const part of ['edited', 'measured'] as const) {
      // A part that was not written yet must stay so, or a change made during a drag is lost.
      if (samePart(part, this.last[part], from)) this.last[part] = to;
    }
  }

  /** `edited` when neither part is written; null when both are. */
  unwritten(project: StudioProject): ProjectPart | null {
    if (!samePart('edited', this.last.edited, project)) return 'edited';
    return samePart('measured', this.last.measured, project) ? null : 'measured';
  }
}
