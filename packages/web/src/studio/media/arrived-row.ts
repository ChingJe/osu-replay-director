/** Makes the row of a file that has just arrived stand out for a moment (`media.css`). */

const STANDS_OUT_MS = 1600;

export class ArrivedRow {
  private arrived: { readonly sha256: string; drawnAt: number | null } | null = null;

  mark(sha256: string): void {
    this.arrived = { sha256, drawnAt: null };
  }

  /** The list is drawn again at any time: the row goes on from where the one before it was. */
  show(row: HTMLElement, sha256: string): void {
    const { arrived } = this;
    if (arrived?.sha256 !== sha256) return;
    const now = performance.now();
    if (arrived.drawnAt === null) {
      arrived.drawnAt = now;
      requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }));
    }
    const shownMs = now - arrived.drawnAt;
    if (shownMs >= STANDS_OUT_MS) {
      this.arrived = null;
      return;
    }
    row.classList.add('is-new');
    row.style.animationDelay = `-${Math.round(shownMs)}ms`;
  }
}
