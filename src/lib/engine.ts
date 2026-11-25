import type { Operations, Reply } from './types';

export function connectEngine() {
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  let next = 0;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let workerError: Error | undefined;

  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const task = pending.get(data.seq);
    pending.delete(data.seq);
    if (!task) return;
    if ('error' in data) task.reject(new Error(data.error));
    else task.resolve(data.value);
  };

  function fail(error: Error) {
    workerError = error;
    for (const task of pending.values()) task.reject(error);
    pending.clear();
  }

  worker.onerror = (event) => fail(new Error(event.message || 'No se pudo ejecutar el motor genealógico.'));

  return {
    request<K extends keyof Operations>(type: K, input: Operations[K]['input'], transfer: Transferable[] = []) {
      return new Promise<Operations[K]['output']>((resolve, reject) => {
        if (workerError) return reject(workerError);
        const seq = ++next;
        pending.set(seq, { resolve: (value) => resolve(value as Operations[K]['output']), reject });
        try { worker.postMessage({ seq, type, ...input }, transfer); }
        catch (error) { pending.delete(seq); reject(error); }
      });
    },
    destroy() {
      worker.terminate();
      fail(new Error('Se ha cerrado el motor.'));
    },
  };
}
