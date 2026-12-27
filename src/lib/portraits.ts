import { Texture } from 'pixi.js';
import {
  detectPortraitFrame,
  getManualPortraitFocus,
  type ManualPortraitFocus,
} from './portrait-framing';
import type { PortraitSource } from './photo-source';
import type { PortraitCrop } from './types';

const thumbnailSize = 128;
const maxEntries = 128;
const maxRequests = 3;
const timeoutMs = 15_000;

type PortraitRequestSpec = {
  path: string;
  manual?: ManualPortraitFocus;
  gedcomCrop?: PortraitCrop;
};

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

async function thumbnail(source: PortraitSource, spec: PortraitRequestSpec, signal: AbortSignal) {
  const input = await source(spec.path, signal);
  if (!input) return null;
  const remote = typeof input === 'string';
  const url = remote ? input : URL.createObjectURL(input);
  try {
    const image = await decode(url, remote, signal);
    signal.throwIfAborted();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!Math.min(width, height)) return null;
    const frame = await detectPortraitFrame(image, {
      manual: spec.manual,
      gedcomCrop: spec.gedcomCrop,
    });
    signal.throwIfAborted();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = thumbnailSize;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      frame.sx,
      frame.sy,
      frame.sSize,
      frame.sSize,
      0,
      0,
      thumbnailSize,
      thumbnailSize,
    );
    return Texture.from(canvas, true);
  } finally {
    if (!remote) URL.revokeObjectURL(url);
  }
}

function cacheKey(spec: PortraitRequestSpec) {
  if (spec.manual) {
    return `${spec.path}#m:${spec.manual.x.toFixed(4)},${spec.manual.y.toFixed(4)},${spec.manual.zoom.toFixed(3)}`;
  }
  if (spec.gedcomCrop) {
    const c = spec.gedcomCrop;
    return `${spec.path}#g:${c.x},${c.y},${c.width},${c.height},${c.normalized ? 1 : 0}`;
  }
  return spec.path;
}

const offscreenAbort = 'offscreen';

export function createPortraitCache(changed: () => void) {
  const entries = new Map<string, Texture>();
  const failed = new Set<string>();
  const pending = new Map<string, AbortController>();
  const specs = new Map<string, PortraitRequestSpec>();
  let controller = new AbortController();
  let source: PortraitSource | undefined;
  let wanted = new Set<string>();

  function pump() {
    const loader = source;
    if (!loader) return;
    const { signal } = controller;
    for (const key of wanted) {
      if (pending.size >= maxRequests) break;
      if (entries.has(key) || pending.has(key)) continue;
      const spec = specs.get(key);
      if (!spec || failed.has(spec.path)) continue;
      const request = new AbortController();
      pending.set(key, request);
      const cancel = () => request.abort(offscreenAbort);
      const timer = setTimeout(() => request.abort(), timeoutMs);
      signal.addEventListener('abort', cancel, { once: true });
      void thumbnail(loader, spec, request.signal).catch(() => null).then(texture => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        if (pending.get(key) === request) pending.delete(key);
        if (request.signal.aborted && (request.signal.reason === offscreenAbort || signal.aborted)) {
          texture?.destroy(true);
          return;
        }
        if (signal.aborted) {
          texture?.destroy(true);
          return;
        }
        if (texture) entries.set(key, texture);
        else failed.add(spec.path);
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
      specs.clear();
      wanted = new Set();
      failed.clear();
      for (const texture of entries.values()) texture.destroy(true);
      entries.clear();
      source = next;
    },
    pick(
      paths: string[],
      visible: Set<string>,
      options?: { personId?: string; crops?: Record<string, PortraitCrop> },
    ) {
      if (!source) return;
      for (const path of paths) {
        if (failed.has(path)) continue;
        const manual = options?.personId ? getManualPortraitFocus(options.personId, path) : undefined;
        const gedcomCrop = options?.crops?.[path];
        const spec: PortraitRequestSpec = { path, manual, gedcomCrop };
        const key = cacheKey(spec);
        specs.set(key, spec);
        visible.add(key);
        return entries.get(key);
      }
    },
    update(visible: Set<string>) {
      const loader = source;
      if (!loader) return;
      wanted = new Set(visible);
      for (const [key, entry] of entries) {
        if (entries.size <= maxEntries) break;
        if (!visible.has(key)) {
          entries.delete(key);
          specs.delete(key);
          entry.destroy(true);
        }
      }
      // Abort offscreen downloads immediately so freed slots go to portraits
      // currently on screen instead of stale ones from before a fast pan.
      for (const [key, request] of [...pending]) {
        if (visible.has(key)) continue;
        if (pending.get(key) === request) pending.delete(key);
        request.abort(offscreenAbort);
      }
      pump();
    },
  };
}
