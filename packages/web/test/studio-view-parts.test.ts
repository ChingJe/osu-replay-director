/** A part of the studio the user has used keeps what they did; the others are put back. */
import { describe, expect, it } from 'vitest';
import { restoreUntouched, withTouched } from '../src/studio/control/studio-view.ts';
import type { StudioView, TouchedParts } from '../src/studio/control/studio-view.ts';

const view = (name: string): StudioView =>
  ({
    timeline: `${name}-timeline`,
    inspector: `${name}-inspector`,
    library: `${name}-library`,
    workspace: `${name}-workspace`,
  }) as unknown as StudioView;

const none: TouchedParts = { timeline: false, library: false, inspector: false, workspaces: false };

function parts(laidOut = true) {
  const calls: string[] = [];
  return {
    calls,
    parts: {
      timeline: (part: unknown) => {
        if (laidOut) calls.push(`timeline ${part}`);
        return laidOut;
      },
      library: (part: unknown) => void calls.push(`library ${part}`),
      inspector: (part: unknown) => void calls.push(`inspector ${part}`),
      workspace: (part: unknown) => void calls.push(`workspace ${part}`),
    },
  };
}

describe('putting back a view the user has partly used', () => {
  it('puts back every part when none was used', () => {
    const { calls, parts: host } = parts();
    expect(restoreUntouched(view('old'), none, host)).toBe(true);
    expect(calls).toHaveLength(4);
  });

  it('leaves a used part alone and puts back the others', () => {
    const { calls, parts: host } = parts();
    restoreUntouched(view('old'), { ...none, library: true, timeline: true }, host);
    expect(calls).toEqual(['inspector old-inspector', 'workspace old-workspace']);
  });

  it('changes nothing else while the lanes have no width', () => {
    const { calls, parts: host } = parts(false);
    expect(restoreUntouched(view('old'), none, host)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('hands over the pending view with the used parts as they are now', () => {
    const carried = withTouched(view('old'), view('now'), { ...none, inspector: true });
    expect(carried).toEqual({ ...view('old'), inspector: 'now-inspector' });
  });
});
