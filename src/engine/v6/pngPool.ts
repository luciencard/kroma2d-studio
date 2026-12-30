/** Encodeurs PNG parallèles pour les exports : au plus `size` images en mémoire à la fois. */
export class PngPool {
  private workers: Worker[]; private free: Worker[]; private wait: (() => void)[] = []; private pending = new Set<Promise<void>>(); private error: Error | null = null;
  private constructor(workers: Worker[]) { this.workers = workers; this.free = [...workers]; }
  static async create(size = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2))): Promise<PngPool> {
    const { default: PngWorker } = await import('./pngWorker?worker&inline');
    return new PngPool(Array.from({ length: size }, () => new PngWorker()));
  }
  /** Photographie le canvas, puis rend la main dès qu'un encodeur est libre. */
  async push(canvas: HTMLCanvasElement, done: (png: Uint8Array) => Promise<void>): Promise<void> {
    if (this.error) throw this.error;
    while (!this.free.length) await new Promise<void>((r) => this.wait.push(r));
    const w = this.free.pop()!, bmp = await createImageBitmap(canvas);
    const p = new Promise<Uint8Array>((ok, no) => { w.onmessage = (e) => ok(e.data.bytes); w.onerror = (e) => no(new Error(e.message || 'Encodage PNG impossible')); w.postMessage({ id: 0, bmp }, [bmp]); })
      .then(done).catch((e) => { this.error ??= e as Error; }).finally(() => { this.free.push(w); this.wait.shift()?.(); this.pending.delete(p); });
    this.pending.add(p);
  }
  async flush(): Promise<void> { await Promise.all(this.pending); if (this.error) throw this.error; }
  dispose() { this.workers.forEach((w) => w.terminate()); }
}
