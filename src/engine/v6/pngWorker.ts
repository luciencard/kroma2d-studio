/** Encode en PNG hors du fil principal. */
self.onmessage = async ({ data: { id, bmp } }: MessageEvent<{ id: number; bmp: ImageBitmap }>) => {
  const c = new OffscreenCanvas(bmp.width, bmp.height); c.getContext('bitmaprenderer')!.transferFromImageBitmap(bmp);
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  (self as unknown as Worker).postMessage({ id, bytes }, [bytes.buffer]);
};
export {};
