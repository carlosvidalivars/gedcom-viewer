import type { Camera } from './pan-cache';
import type { Bounds, Point } from './tree-routing';

// Keep an edge of the tree within reach even after a long swipe. Small trees
// can still move freely, including to either side of the viewport.
export function limitPan(camera: Camera, box: Bounds | undefined, width: number, height: number): Camera {
  if (!box) return camera;
  const { scale } = camera;
  function limit(value: number, start: number, end: number, size: number) {
    const visible = Math.min(96, size / 3);
    return Math.max(visible - end * scale, Math.min(size - visible - start * scale, value));
  }
  return {
    x: limit(camera.x, box.left, box.right, width),
    y: limit(camera.y, box.top, box.bottom, height),
    scale,
  };
}

const wheelZoomSensitivity = 0.008;
const wheelZoomLimit = 0.5;

type GestureEventLike = Event & {
  scale?: number;
  clientX?: number;
  clientY?: number;
};

type Navigation = {
  point: (event: { clientX: number; clientY: number }) => Point;
  stop: () => boolean;
  pan: (dx: number, dy: number, duration?: number) => void;
  zoom: (factor: number, x: number, y: number) => void;
  hover: (point?: Point, mouse?: boolean) => void;
  tap: (point: Point, touch: boolean) => void;
  doubleTap?: (point: Point) => boolean;
};

export function bindTreeNavigation(canvas: HTMLCanvasElement, actions: Navigation, signal: AbortSignal) {
  const pointers = new Map<number, Point>();
  let origin: Point;
  let downAt = 0;
  let dragging = false;
  let suppressTap = false;
  let samples: (Point & { at: number })[] = [];
  let lastTap: (Point & { at: number }) | undefined;
  let doubleTapOrigin: Point | undefined;
  let oneFingerZoom = false;
  let gestureScale = 1;

  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const mode = event.deltaMode;
    const dx = event.deltaX * (mode === 2 ? canvas.clientWidth : mode === 1 ? 16 : 1);
    const dy = event.deltaY * (mode === 2 ? canvas.clientHeight : mode === 1 ? 16 : 1);
    // Keep two-axis trackpad scrolling for panning. Pinch arrives as Ctrl+wheel.
    const modifiedZoom = event.ctrlKey || event.metaKey;
    if (modifiedZoom || (!event.shiftKey && dx === 0 && dy !== 0)) {
      const { x, y } = actions.point(event);
      actions.zoom(Math.exp(Math.max(-wheelZoomLimit, Math.min(wheelZoomLimit, -dy * wheelZoomSensitivity))), x, y);
    } else if (event.shiftKey) {
      // Some platforms already convert Shift+wheel to horizontal deltas.
      actions.pan(Math.abs(dy) > Math.abs(dx) ? -dy : -dx, 0);
    } else {
      actions.pan(-dx, -dy);
    }
  }, { signal, passive: false });

  // Safari macOS dispatches gesture* events for trackpad pinch instead of Ctrl+wheel.
  canvas.addEventListener('gesturestart', raw => {
    const event = raw as GestureEventLike;
    event.preventDefault();
    gestureScale = typeof event.scale === 'number' && event.scale > 0 ? event.scale : 1;
  }, { signal, passive: false });
  canvas.addEventListener('gesturechange', raw => {
    const event = raw as GestureEventLike;
    event.preventDefault();
    if (typeof event.scale !== 'number' || !Number.isFinite(event.scale) || event.scale <= 0) return;
    const ratio = event.scale / gestureScale;
    gestureScale = event.scale;
    if (ratio === 1) return;
    const { x, y } = typeof event.clientX === 'number' && typeof event.clientY === 'number'
      ? actions.point({ clientX: event.clientX, clientY: event.clientY })
      : { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
    actions.zoom(ratio, x, y);
  }, { signal, passive: false });
  canvas.addEventListener('gestureend', raw => {
    raw.preventDefault();
    gestureScale = 1;
  }, { signal, passive: false });

  canvas.tabIndex = 0;
  canvas.setAttribute('aria-description', 'Usa las flechas para desplazarte y las teclas más y menos para cambiar el zoom.');
  canvas.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const dx = Number(event.key === 'ArrowLeft') - Number(event.key === 'ArrowRight');
    const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
    if (!dx && !dy) return;
    event.preventDefault();
    actions.pan(dx * (event.shiftKey ? canvas.clientWidth * 0.75 : 64),
      dy * (event.shiftKey ? canvas.clientHeight * 0.75 : 64));
  }, { signal });

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.button !== 1) return;
    if (event.button === 1) event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    actions.hover();
    const stoppedSwipe = actions.stop();
    origin = actions.point(event);
    downAt = event.timeStamp;
    const isMulti = pointers.size > 0;
    const isTouch = event.pointerType === 'touch';
    // Stopping an active swipe must suppress accidental card selection,
    // without bypassing the drag threshold or re-triggering inertia on release.
    suppressTap = stoppedSwipe || isMulti || event.button === 1;
    dragging = isMulti || event.button === 1;
    oneFingerZoom = false;
    if (isMulti || stoppedSwipe || !isTouch) {
      doubleTapOrigin = undefined;
      if (isMulti || stoppedSwipe) lastTap = undefined;
    } else if (lastTap && event.timeStamp - lastTap.at <= 320 && Math.hypot(origin.x - lastTap.x, origin.y - lastTap.y) <= 32) {
      doubleTapOrigin = origin;
    } else {
      doubleTapOrigin = undefined;
    }
    samples = [];
    pointers.set(event.pointerId, origin);
    canvas.style.cursor = 'grabbing';
  }, { signal });

  function move(event: PointerEvent) {
    const next = actions.point(event);
    const before = pointers.get(event.pointerId);
    if (!before) {
      if (!pointers.size) actions.hover(next, event.pointerType === 'mouse');
      return;
    }
    pointers.set(event.pointerId, next);
    if (pointers.size > 1) {
      dragging = true;
      suppressTap = true;
      doubleTapOrigin = undefined;
      oneFingerZoom = false;
      lastTap = undefined;
      samples = [];
      const [[a, first], [b, second]] = pointers;
      if (event.pointerId !== a && event.pointerId !== b) return;
      const other = event.pointerId === a ? second : first;
      const distance = Math.hypot(before.x - other.x, before.y - other.y);
      const current = Math.hypot(next.x - other.x, next.y - other.y);
      if (distance > 1 && current > 1) {
        actions.zoom(current / distance, (before.x + other.x) / 2, (before.y + other.y) / 2);
      }
      actions.pan((next.x - before.x) / 2, (next.y - before.y) / 2);
      return;
    }

    // One-finger zoom: double-tap and drag vertically (down zooms in, up zooms out).
    // A predominantly horizontal drag cancels one-finger zoom and falls through to normal panning.
    if (doubleTapOrigin && event.pointerType === 'touch') {
      if (!oneFingerZoom) {
        const dx0 = next.x - origin.x;
        const dy0 = next.y - origin.y;
        if (Math.hypot(dx0, dy0) < 8) return;
        if (Math.abs(dy0) >= Math.abs(dx0)) {
          oneFingerZoom = true;
          dragging = true;
          suppressTap = true;
          lastTap = undefined;
          samples = [];
        } else {
          doubleTapOrigin = undefined;
        }
      }
      if (oneFingerZoom && doubleTapOrigin) {
        const dy = next.y - before.y;
        if (dy !== 0) {
          actions.zoom(Math.exp(Math.max(-0.4, Math.min(0.4, dy * 0.008))), doubleTapOrigin.x, doubleTapOrigin.y);
        }
        return;
      }
    }

    // Measure displacement from the press, not cumulative jitter. Apply the
    // entire first movement once a drag has actually started.
    const from = dragging ? before : origin;
    const dx = next.x - from.x;
    const dy = next.y - from.y;
    const threshold = event.pointerType === 'touch' ? 10 : 5;
    if (!dragging && Math.hypot(dx, dy) < threshold) return;
    if (!dragging) {
      dragging = true;
      suppressTap = true;
      lastTap = undefined;
      if (event.pointerType === 'touch') samples = [{ ...origin, at: downAt }];
    }
    if (!dx && !dy) return;
    actions.pan(dx, dy);
    if (event.pointerType === 'touch') {
      while (samples.length && samples[0].at < event.timeStamp - 90) samples.shift();
      samples.push({ ...next, at: event.timeStamp });
    }
  }

  function release(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    canvas.style.cursor = pointers.size ? 'grabbing' : 'grab';
    if (event.type !== 'pointerup' || pointers.size) {
      if (!pointers.size) {
        doubleTapOrigin = undefined;
        oneFingerZoom = false;
        lastTap = undefined;
      }
      return;
    }
    if (oneFingerZoom) {
      oneFingerZoom = false;
      doubleTapOrigin = undefined;
      lastTap = undefined;
      return;
    }
    if (!dragging) {
      const tapPoint = actions.point(event);
      const isTouch = event.pointerType === 'touch';
      const hadDoubleTap = Boolean(doubleTapOrigin);
      doubleTapOrigin = undefined;
      if (suppressTap) {
        lastTap = undefined;
        return;
      }
      if (hadDoubleTap && actions.doubleTap) {
        lastTap = undefined;
        if (actions.doubleTap(tapPoint)) return;
      } else if (isTouch) {
        lastTap = { ...tapPoint, at: event.timeStamp };
      } else {
        lastTap = undefined;
      }
      actions.tap(tapPoint, isTouch);
      return;
    }
    doubleTapOrigin = undefined;
    lastTap = undefined;
    if (samples.length < 2) return;
    const first = samples[0];
    const last = samples.at(-1);
    if (!first || !last || event.timeStamp - last.at > 50) return;
    const elapsed = Math.max(16, event.timeStamp - first.at);
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    if (Math.hypot(dx, dy) < 10) return;
    const speed = Math.hypot(dx, dy) / elapsed;
    if (speed < 0.25) return;
    // Cubic ease-out starts at three times the average speed.
    const duration = 330;
    const distance = Math.min(1, 3 / speed) * duration / (3 * elapsed);
    actions.pan(dx * distance, dy * distance, duration);
  }

  canvas.addEventListener('pointermove', move, { signal });
  canvas.addEventListener('pointerleave', () => actions.hover(), { signal });
  canvas.addEventListener('pointerup', event => {
    if (pointers.size === 1 && pointers.has(event.pointerId)) move(event);
    release(event);
  }, { signal });
  canvas.addEventListener('pointercancel', release, { signal });
  canvas.addEventListener('lostpointercapture', release, { signal });

  return { active: () => pointers.size > 0 };
}
