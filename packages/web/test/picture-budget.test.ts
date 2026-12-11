import { describe, expect, it } from 'vitest';
import { PictureBudget } from '../src/library/picture-budget.ts';

/** Pictures that are just their byte size, so a test reads the arithmetic. */
function budget(limitBytes: number) {
  const released: string[] = [];
  const pictures = new PictureBudget<{ name: string; bytes: number }>({
    limitBytes,
    sizeOf: (picture) => picture.bytes,
    release: (picture) => released.push(picture.name),
  });
  return { pictures, released };
}

const pic = (name: string, bytes: number) => ({ name, bytes });

describe('the library picture budget', () => {
  it('lets go of the least recently used pictures until the bytes fit', () => {
    const { pictures, released } = budget(100);
    const scope = pictures.scope();
    scope.set('a', pic('a', 40));
    scope.set('b', pic('b', 40));
    // Reading a makes it the newest, so b goes first.
    expect(scope.get('a')?.name).toBe('a');
    scope.set('c', pic('c', 40));
    expect(released).toEqual(['b']);
    expect(scope.get('b')).toBeUndefined();
    expect(pictures.bytes).toBe(80);
    // One big picture pushes out as many small ones as it needs.
    scope.set('d', pic('d', 90));
    expect(released).toEqual(['b', 'a', 'c']);
    expect(pictures.bytes).toBe(90);
  });

  it('counts by size, not by number: the same bytes hold many small pictures or few large', () => {
    const small = budget(1000);
    const smallScope = small.pictures.scope();
    for (let i = 0; i < 50; i++) smallScope.set(String(i), pic(`s${i}`, 20));
    expect(small.pictures.size).toBe(50);
    const large = budget(1000);
    const largeScope = large.pictures.scope();
    for (let i = 0; i < 50; i++) largeScope.set(String(i), pic(`l${i}`, 400));
    expect(large.pictures.size).toBe(2);
  });

  it('lets go at once of what a lowered limit no longer holds, oldest first', () => {
    const { pictures, released } = budget(300);
    const scope = pictures.scope();
    for (const name of ['a', 'b', 'c']) scope.set(name, pic(name, 100));
    pictures.setLimit(150);
    expect(released).toEqual(['a', 'b']);
    expect(pictures.bytes).toBe(100);
    // A raised limit lets in more again.
    pictures.setLimit(1000);
    scope.set('d', pic('d', 100));
    expect(pictures.size).toBe(2);
  });

  it('shares one budget between scopes, each clearing only its own pictures', () => {
    const { pictures, released } = budget(200);
    const list = pictures.scope();
    const covers = pictures.scope();
    list.set('x', pic('list-x', 100));
    covers.set('x', pic('cover-x', 100));
    // The same key in two scopes is two pictures.
    expect(list.get('x')?.name).toBe('list-x');
    expect(covers.get('x')?.name).toBe('cover-x');
    // The covers' newest picture pushes out the list's oldest.
    covers.set('y', pic('cover-y', 100));
    expect(released).toEqual(['list-x']);
    expect(list.get('x')).toBeUndefined();
    covers.clear();
    expect(released).toEqual(['list-x', 'cover-x', 'cover-y']);
    expect(pictures.bytes).toBe(0);
  });

  it('keeps the newest picture even when it alone is over the limit, and frees a replaced one', () => {
    const { pictures, released } = budget(50);
    const scope = pictures.scope();
    scope.set('a', pic('a', 80));
    expect(scope.get('a')?.name).toBe('a');
    expect(released).toEqual([]);
    scope.set('a', pic('a2', 30));
    expect(released).toEqual(['a']);
    expect(pictures.bytes).toBe(30);
  });
});
