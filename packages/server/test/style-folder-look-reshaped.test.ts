/** Which versions of a look a link keeps for an undo in the page, once they are not listed any more. */
import { describe, expect, it } from 'vitest';
import type { AppliedLook } from '../src/style-folders/applied-store.ts';
import { LinkModel, MAX_RESHAPED, MAX_VERSIONS } from '../src/style-folders/link-state.ts';
import { LinkRunner } from '../src/style-folders/link-watch.ts';
import type { LinkEnvironment } from '../src/style-folders/link-watch.ts';

type Shape = 'horizontal' | 'vertical' | 'picture';
const KEYS = {
  horizontal: {},
  vertical: { shape: 'vertical' },
  picture: { shape: 'vertical', horizontalPicture: true },
};

function look() {
  let saves = 0;
  const content = (shape: Shape) => {
    const text = JSON.stringify({ ...KEYS[shape], name: `save ${++saves}` });
    const styles = { 'styles/combo': 'draft-0123456789abcdef:combo.a' };
    return { styles, layout: { sha256: `sha of ${text}`, text } };
  };
  const first = content('horizontal');
  const model = new LinkModel(null, first.layout.sha256, first);
  const problems = { kind: 'problems' as const, lines: [], omitted: 0 };
  const disk: LinkEnvironment<null, null> = {
    list: async () => ({ kind: 'found', print: '' }),
    read: async () => ({ outcome: problems, payload: null }),
    reread: async () => ({ outcome: problems, payload: null, proof: null }),
    keep: async () => ({ ok: true }),
    writeBack: async () => ({ ok: true }),
    retain: () => {},
  };
  const runner = new LinkRunner(
    model,
    disk,
    () => 0,
    () => {},
  );
  /** The page applies the newest version. */
  const apply = (): AppliedLook => runner.markApplied(model.latest.number, [])!;
  const save = async (shape: Shape): Promise<AppliedLook> => {
    const next = content(shape);
    const saved = runner.saveVersion(next.layout.sha256, next, true);
    // The folder is read afresh, then written.
    await runner.step();
    await runner.step();
    expect(await saved).toEqual({ status: 'done' });
    return apply();
  };
  const again = ({ number, sha256 }: AppliedLook) => runner.markApplied(number, [], sha256);
  return { model, first: apply(), save, again };
}

describe('the versions kept of a look that changes its shape', () => {
  it('are none for saves in one shape', async () => {
    const { first, save, again } = look();
    const saved = [first];
    for (let i = 0; i < 5 * MAX_VERSIONS; i++) saved.push(await save('horizontal'));
    const known = saved.filter((version) => again(version) !== null);
    expect(known).toEqual(saved.slice(-MAX_VERSIONS));
  });

  it.each(['vertical', 'picture'] as const)(
    'hold the one before a change to %s after many saves, for an undo and a redo',
    async (shape) => {
      const { model, first, save, again } = look();
      let last = first;
      for (let i = 0; i < 5 * MAX_VERSIONS; i++) last = await save(shape);
      expect(again(first)).toEqual(first);
      expect(model.snapshot().applied).toEqual(first);
      expect(again(last)).toEqual(last);
      expect(again(first)).toEqual(first);
    },
  );

  it('are few, the oldest going first, which is then refused and changes nothing', async () => {
    const { model, first, save, again } = look();
    const replaced = [first];
    for (let i = 0; i < 3 * MAX_RESHAPED; i++) {
      const shape = i % 2 === 0 ? 'vertical' : 'horizontal';
      let last = await save(shape);
      for (let more = 0; more < MAX_VERSIONS; more++) last = await save(shape);
      replaced.push(last);
    }
    // The last one is applied now: no change of shape has replaced it.
    const now = replaced.pop()!;
    for (const version of replaced.slice(0, -MAX_RESHAPED)) {
      expect(again(version)).toBeNull();
      expect(model.snapshot().applied).toEqual(now);
    }
    // The undos go back from the newest, and the redos come back to where they began.
    const kept = replaced.slice(-MAX_RESHAPED);
    for (const version of [...kept.toReversed(), ...kept.slice(1), now]) {
      expect(again(version)).toEqual(version);
    }
  });
});
