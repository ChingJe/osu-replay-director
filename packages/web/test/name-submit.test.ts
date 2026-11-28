/** What a dialog that asks for a name does with it. */
import { describe, expect, it } from 'vitest';
import { NameSubmit } from '../src/ui/name-submit.ts';
import type { NameSubmitOptions } from '../src/ui/name-submit.ts';
import { nextTurn } from '../../../test-support/timing.ts';

function submitter(over: Partial<NameSubmitOptions> = {}) {
  const sent: string[] = [];
  const done: string[] = [];
  const late: string[] = [];
  let changes = 0;
  const gates: { resolve(): void; reject(error: Error): void }[] = [];
  const subject = new NameSubmit({
    problem: (name) => (name.trim() === '' ? 'The name is empty.' : null),
    submit: (name) => {
      sent.push(name);
      return new Promise<void>((resolve, reject) => gates.push({ resolve, reject }));
    },
    changed: () => changes++,
    done: (name) => done.push(name),
    lateFailure: (message) => late.push(message),
    ...over,
  });
  return { subject, sent, done, late, gates, changes: () => changes };
}

const flush = () => nextTurn();

describe('a dialog that asks for a name', () => {
  it('sends a name once however often it is asked, and trimmed', async () => {
    const { subject, sent, gates, done } = submitter();
    subject.send('  Final cut ');
    subject.send('  Final cut ');
    subject.send('Other');
    expect(sent).toEqual(['Final cut']);
    gates[0]!.resolve();
    await flush();
    expect(done).toEqual(['Final cut']);
    expect(subject.busy).toBe(false);
  });

  it('sends nothing for a name that is not fine', () => {
    const { subject, sent } = submitter();
    expect(subject.canSend('  ')).toBe(false);
    subject.send('  ');
    expect(sent).toEqual([]);
    expect(subject.message('  ')).toBe('The name is empty.');
  });

  it('cannot be closed while the name is being sent', async () => {
    const { subject, gates } = submitter();
    expect(subject.canClose()).toBe(true);
    subject.send('A');
    expect(subject.canClose()).toBe(false);
    gates[0]!.resolve();
    await flush();
    expect(subject.canClose()).toBe(true);
  });

  it('keeps a refusal until the name is edited, and may send again after it', async () => {
    const { subject, sent, gates, changes } = submitter();
    subject.send('A');
    gates[0]!.reject(new Error('That name is taken.'));
    await flush();
    expect(subject.message('A')).toBe('That name is taken.');
    expect(subject.canSend('A')).toBe(true);
    const before = changes();
    subject.edited();
    expect(changes()).toBe(before + 1);
    expect(subject.message('A')).toBeNull();
    subject.send('B');
    expect(sent).toEqual(['A', 'B']);
  });

  it('tells a refusal that comes after the dialog was closed anyway, and still reports an accepted name', async () => {
    const closedFirst = submitter();
    closedFirst.subject.send('A');
    closedFirst.subject.hasClosed();
    closedFirst.gates[0]!.reject(new Error('It could not be written.'));
    await flush();
    expect(closedFirst.late).toEqual(['It could not be written.']);
    expect(closedFirst.subject.message('A')).toBeNull();
    const accepted = submitter();
    accepted.subject.send('A');
    accepted.subject.hasClosed();
    accepted.gates[0]!.resolve();
    await flush();
    expect(accepted.done).toEqual(['A']);
    expect(accepted.late).toEqual([]);
  });
});
