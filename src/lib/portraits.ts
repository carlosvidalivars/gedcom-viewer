import { Texture } from 'pixi.js';
import type { PortraitSource } from './photo-source';

const thumbnailSize = 96;
const maxEntries = 128;
const maxRequests = 3;
const timeoutMs = 15_000;

function decode(url: string, remote: boolean, signal: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    if (remote) image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    const clean = () => {
      image.onload = image.onerror = null;
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      clean();
      image.removeAttribute('src');
      reject(signal.reason);
    };
    image.onload = () => { clean(); resolve(image); };
    image.onerror = () => { clean(); reject(new Error('No se pudo abrir el retrato.')); };
    signal.addEventListener('abort', abort, { once: true });
    image.src = url;
  });
}

async function thumbnail(source: PortraitSource, path: string, signal: AbortSignal) {
  const input = await source(path, signal);
  if (!input) return null;
  const remote = typeof input === 'string';
  const url = remote ? input : URL.createObjectURL(input);
  try {
    const image = await decode(url, remote, signal);
    signal.throwIfAborted();
    const { naturalWidth: width, naturalHeight: height } = image;
    const side = Math.min(width, height);
    if (!side) return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = thumbnailSize;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, (width - side) / 2, (height - side) / 2, side, side,
      0, 0, thumbnailSize, thumbnailSize);
    return Texture.from(canvas, true);
  } finally {
    if (!remote) URL.revokeObjectURL(url);
  }
}

const offscreenAbort = 'offscreen';

export function createPortraitCache(changed: () => void) {
  const entries = new Map<string, Texture>();
  const failed = new Set<string>();
  const pending = new Map<string, AbortController>();
  let controller = new AbortController();
  let source: PortraitSource | undefined;
  let wanted = new Set<string>();

  function pump() {
    const loader = source;
    if (!loader) return;
    const { signal } = controller;
    for (const path of wanted) {
      if (pending.size >= maxRequests) break;
      if (entries.has(path) || pending.has(path) || failed.has(path)) continue;
      const request = new AbortController();
      pending.set(path, request);
      const cancel = () => request.abort(offscreenAbort);
      const timer = setTimeout(() => request.abort(), timeoutMs);
      signal.addEventListener('abort', cancel, { once: true });
      void thumbnail(loader, path, request.signal).catch(() => null).then(texture => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        if (pending.get(path) === request) pending.delete(path);
        if (request.signal.aborted && (request.signal.reason === offscreenAbort || signal.aborted)) {
          texture?.destroy(true);
          return;
        }
        if (signal.aborted) {
          texture?.destroy(true);
          return;
        }
        if (texture) entries.set(path, texture);
        else failed.add(path);
        changed();
        pump();
      });
    }
  }

  return {
    setSource(next?: PortraitSource) {
      controller.abort();
      controller = new AbortController();
      pending.clear();
      wanted = new Set();
      failed.clear();
      for (const texture of entries.values()) texture.destroy(true);
      entries.clear();
      source = next;
    },
    pick(paths: string[], visible: Set<string>) {
      if (!source) return;
      for (const path of paths) {
        if (failed.has(path)) continue;
        visible.add(path);
        return entries.get(path);
      }
    },
    update(visible: Set<string>) {
      const loader = source;
      if (!loader) return;
      wanted = new Set(visible);
      for (const [path, entry] of entries) {
        if (entries.size <= maxEntries) break;
        if (!visible.has(path)) {
          entries.delete(path);
          entry.destroy(true);
        }
      }
      // Abort offscreen downloads immediately so freed slots go to portraits
      // currently on screen instead of stale ones from before a fast pan.
      for (const [path, request] of [...pending]) {
        if (visible.has(path)) continue;
        if (pending.get(path) === request) pending.delete(path);
        request.abort(offscreenAbort);
      }
      pump();
    },
  };
}
