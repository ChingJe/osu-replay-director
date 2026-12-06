/**
 * The renderers of other skins a renderer has drawn plays through. They are made and destroyed by
 * their owner (`PlayGames`), which lets go of a skin when no clip draws with it any more, so the
 * set forgets the destroyed ones: nothing is reset or kept for a renderer that is gone.
 */

/** What the set needs of a renderer. */
export interface Drawer {
  /** Whether the renderer was destroyed. */
  readonly isDestroyed: boolean;
  /** Forgets what accumulated from earlier frames. */
  reset(): void;
}

export class DrawerSet<T extends Drawer> {
  private readonly drawers = new Set<T>();

  /** Notes `drawer` (a destroyed renderer noted earlier is let go of now). */
  add(drawer: T): void {
    if (this.drawers.has(drawer)) return;
    this.prune();
    this.drawers.add(drawer);
  }

  /** Resets every renderer still there. */
  resetAll(): void {
    this.prune();
    for (const drawer of this.drawers) drawer.reset();
  }

  /** How many renderers are held. */
  get size(): number {
    return this.drawers.size;
  }

  private prune(): void {
    for (const drawer of this.drawers) if (drawer.isDestroyed) this.drawers.delete(drawer);
  }
}
