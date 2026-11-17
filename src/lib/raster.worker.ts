export interface RasterEncodeRequest {
  id: number;
  bitmap: ImageBitmap;
  mimeType: 'image/png' | 'image/jpeg';
  quality?: number;
}

export type RasterEncodeResponse =
  | { id: number; blob: Blob }
  | { id: number; error: string };

interface WorkerSelf {
  postMessage(message: RasterEncodeResponse): void;
}

const workerScope = globalThis as unknown as WorkerSelf;

globalThis.addEventListener('message', (event: MessageEvent<RasterEncodeRequest>) => {
  void handleEncode(event.data);
});

async function handleEncode(msg: RasterEncodeRequest): Promise<void> {
  const { id, bitmap, mimeType, quality } = msg;
  try {
    if (typeof OffscreenCanvas === 'undefined') {
      throw new Error('OffscreenCanvas unavailable in worker');
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize offscreen 2D context');
    }
    ctx.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: mimeType, quality });
    canvas.width = 0;
    canvas.height = 0;
    workerScope.postMessage({ id, blob });
  } catch (err) {
    workerScope.postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    bitmap.close();
  }
}
