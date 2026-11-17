import init, { VTracerSession } from 'vtracer-wasm';
import wasmUrl from 'vtracer-wasm/vtracer_wasm_bg.wasm?url';

export type WorkerRequest =
  | { type: 'warmup'; id: number }
  | {
      type: 'init-image';
      id: number;
      imageKey: number;
      buffer: ArrayBuffer;
      width: number;
      height: number;
      options: Record<string, unknown>;
    }
  | {
      type: 'render';
      id: number;
      imageKey: number;
      options: Record<string, unknown>;
    };

export type WorkerResponse =
  | { type: 'ready'; id: number }
  | { type: 'progress'; id: number; progress: number }
  | { type: 'done'; id: number; svg: string }
  | { type: 'need-image'; id: number }
  | { type: 'error'; id: number; message: string };

interface WorkerSelf {
  postMessage(message: WorkerResponse): void;
}

const workerScope = globalThis as unknown as WorkerSelf;

let initPromise: Promise<void> | null = null;
let session: VTracerSession | null = null;
let sessionImageKey = -1;

function ensureWasm(): Promise<void> {
  if (!initPromise) {
    initPromise = init(wasmUrl).then(
      () => undefined,
      (err) => {
        initPromise = null;
        throw err;
      },
    );
  }
  return initPromise;
}

function disposeSession(): void {
  if (session) {
    session.free();
    session = null;
  }
  sessionImageKey = -1;
}

globalThis.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  void handleMessage(event.data);
});

async function handleMessage(msg: WorkerRequest): Promise<void> {
  try {
    await ensureWasm();

    if (msg.type === 'warmup') {
      workerScope.postMessage({ type: 'ready', id: msg.id });
      return;
    }

    if (msg.type === 'init-image') {
      disposeSession();
      const rgba = new Uint8Array(msg.buffer);
      session = new VTracerSession(rgba, msg.width, msg.height);
      sessionImageKey = msg.imageKey;
    } else if (msg.type === 'render') {
      if (!session || sessionImageKey !== msg.imageKey) {
        workerScope.postMessage({ type: 'need-image', id: msg.id });
        return;
      }
    }

    if (!session) {
      workerScope.postMessage({ type: 'need-image', id: msg.id });
      return;
    }

    const svg = session.render(msg.options, (progress: number) => {
      workerScope.postMessage({ type: 'progress', id: msg.id, progress });
    });

    workerScope.postMessage({ type: 'done', id: msg.id, svg });
  } catch (err) {
    workerScope.postMessage({
      type: 'error',
      id: msg.id,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}
