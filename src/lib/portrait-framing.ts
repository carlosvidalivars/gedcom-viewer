import type { PortraitCrop } from './types';

export type PortraitFrameSource = 'manual' | 'gedcom' | 'face' | 'saliency' | 'upper-portrait';

export type PortraitFrame = {
  sx: number;
  sy: number;
  sSize: number;
  naturalWidth: number;
  naturalHeight: number;
  focalX: number;
  focalY: number;
  source: PortraitFrameSource;
};

export type ManualPortraitFocus = {
  /** Normalized focal point X in [0, 1]. */
  x: number;
  /** Normalized focal point Y in [0, 1]. */
  y: number;
  /** Zoom factor in [1, 4] relative to the largest fitting square. */
  zoom: number;
};

export type FaceBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const STORAGE_KEY = 'linaje-portrait-focus-v1';
const MAX_STORED_OVERRIDES = 400;
const ANALYSIS_MAX_DIM = 72;

type NativeFaceDetector = {
  detect(image: HTMLImageElement): Promise<{ boundingBox?: DOMRectReadOnly }[]>;
};

let nativeDetector: NativeFaceDetector | null | undefined;
let cachedManualStore: Record<string, ManualPortraitFocus> | undefined;
const focusListeners = new Set<() => void>();

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function makeFrame(
  naturalWidth: number,
  naturalHeight: number,
  sx: number,
  sy: number,
  sSize: number,
  source: PortraitFrameSource,
): PortraitFrame {
  const minSide = Math.min(naturalWidth, naturalHeight);
  const size = clamp(sSize, Math.min(1, minSide), minSide);
  const clampedX = clamp(sx, 0, Math.max(0, naturalWidth - size));
  const clampedY = clamp(sy, 0, Math.max(0, naturalHeight - size));
  return {
    sx: clampedX,
    sy: clampedY,
    sSize: size,
    naturalWidth,
    naturalHeight,
    focalX: naturalWidth > 0 ? clamp((clampedX + size / 2) / naturalWidth, 0, 1) : 0.5,
    focalY: naturalHeight > 0 ? clamp((clampedY + size / 2) / naturalHeight, 0, 1) : 0.5,
    source,
  };
}

/**
 * Geometric upper-portrait fallback (used when pixel access is blocked by CORS
 * or the image has no salient features). Places vertical portraits in the upper
 * third so heads stay visible instead of cropping at dead center.
 */
export function frameUpperPortrait(width: number, height: number): PortraitFrame {
  const side = Math.min(width, height);
  const sx = (width - side) / 2;
  const sy = height > width ? (height - side) * 0.2 : (height - side) / 2;
  return makeFrame(width, height, sx, sy, side, 'upper-portrait');
}

/**
 * Convert a user-adjusted manual focal point + zoom into an exact square crop.
 */
export function frameFromManual(
  width: number,
  height: number,
  manual: ManualPortraitFocus,
): PortraitFrame {
  const minSide = Math.min(width, height);
  const zoom = clamp(Number.isFinite(manual.zoom) ? manual.zoom : 1, 1, 4);
  const size = minSide / zoom;
  const cx = clamp(Number.isFinite(manual.x) ? manual.x : 0.5, 0, 1) * width;
  const cy = clamp(Number.isFinite(manual.y) ? manual.y : 0.3, 0, 1) * height;
  return makeFrame(width, height, cx - size / 2, cy - size / 2, size, 'manual');
}

/**
 * Convert a GEDCOM 7 CROP or legacy _POSITION rectangle into a square portrait
 * frame with light breathing room around the tagged region.
 */
export function frameFromGedcomCrop(
  width: number,
  height: number,
  crop: PortraitCrop,
): PortraitFrame | null {
  if (!Number.isFinite(crop.x) || !Number.isFinite(crop.y) ||
      !Number.isFinite(crop.width) || !Number.isFinite(crop.height)) {
    return null;
  }
  const normalized = Boolean(crop.normalized) || (
    crop.x >= 0 && crop.y >= 0 && crop.width > 0 && crop.height > 0 &&
    crop.x + crop.width <= 1.001 && crop.y + crop.height <= 1.001 &&
    crop.width <= 1 && crop.height <= 1
  );
  const rx = normalized ? crop.x * width : crop.x;
  const ry = normalized ? crop.y * height : crop.y;
  const rw = normalized ? crop.width * width : crop.width;
  const rh = normalized ? crop.height * height : crop.height;
  if (rw <= 1 || rh <= 1 || rx >= width || ry >= height || rx + rw <= 0 || ry + rh <= 0) {
    return null;
  }
  const minSide = Math.min(width, height);
  const base = Math.max(rw, rh);
  // Add gentle headroom if the GEDCOM box tightly wraps a face, without shrinking
  // beyond the declared region.
  const padded = clamp(base * 1.16, base, minSide);
  const cx = rx + rw / 2;
  const cy = ry + rh * 0.47;
  return makeFrame(width, height, cx - padded / 2, cy - padded / 2, padded, 'gedcom');
}

/**
 * Choose the dominant portrait face from detected bounding boxes and frame it
 * with natural headroom (eyes around ~38–42% from the top of the square).
 */
export function frameFromFaceBoxes(
  width: number,
  height: number,
  faces: readonly FaceBox[],
): PortraitFrame | null {
  const minSide = Math.min(width, height);
  if (!minSide || !faces.length) return null;

  let best: FaceBox | undefined;
  let bestScore = -1;
  for (const face of faces) {
    if (!Number.isFinite(face.width) || !Number.isFinite(face.height)) continue;
    if (face.width < minSide * 0.04 || face.height < minSide * 0.04) continue;
    const area = face.width * face.height;
    const cx = (face.x + face.width / 2) / width;
    const cy = (face.y + face.height / 2) / height;
    const centerPenalty = Math.hypot(cx - 0.5, cy - 0.34);
    const upperBonus = cy <= 0.6 ? 1.2 : 0.85;
    const score = area * Math.max(0.35, 1 - 0.4 * centerPenalty) * upperBonus;
    if (score > bestScore) {
      bestScore = score;
      best = face;
    }
  }
  if (!best) return null;

  const faceSize = Math.max(best.width, best.height);
  const cropSide = clamp(faceSize * 2.15, faceSize * 1.35, minSide);
  const cx = best.x + best.width / 2;
  // Slightly above geometric center of the face box keeps hair/headroom intact.
  const cy = best.y + best.height * 0.44;
  return makeFrame(width, height, cx - cropSide / 2, cy - cropSide / 2, cropSide, 'face');
}

/**
 * Sub-millisecond local portrait saliency analyzer using a downsampled RGBA
 * buffer (typically <= 72 px on its longest side).
 *
 * Combines:
 * - Luminance gradient detail (faces have strong eye/nose/mouth contrast vs.
 *   smooth studio backdrops, skies, or coats), suppressing decorative outer
 *   borders.
 * - Color-aware skin-tone bonus (automatically disabled for B&W / sepia
 *   archival photographs so vintage portraits stay unbiased).
 * - Smooth portrait compositional prior centered in the upper third for
 *   vertical photos.
 */
export function frameFromPixels(
  rgba: Uint8ClampedArray,
  sampleW: number,
  sampleH: number,
  naturalWidth: number,
  naturalHeight: number,
): PortraitFrame {
  if (sampleW < 4 || sampleH < 4 || rgba.length < sampleW * sampleH * 4) {
    return frameUpperPortrait(naturalWidth, naturalHeight);
  }

  const total = sampleW * sampleH;
  const lum = new Float32Array(total);
  let chromaSum = 0;
  let chromaCount = 0;

  const marginX = Math.max(1, Math.floor(sampleW * 0.06));
  const marginY = Math.max(1, Math.floor(sampleH * 0.06));

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const i = y * sampleW + x;
      const p = i * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      if (x >= marginX && x < sampleW - marginX && y >= marginY && y < sampleH - marginY) {
        // Measure chromatic variation excluding uniform sepia tint (where R-G and G-B stay correlated).
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        chromaSum += maxC - minC;
        chromaCount++;
      }
    }
  }

  // Distinguish genuinely color photos from B&W and lightly toned sepia prints.
  const meanChroma = chromaCount ? chromaSum / chromaCount : 0;
  let hueVariance = 0;
  if (meanChroma > 16) {
    // Check if there is real color diversity (sepia has chroma but uniform warm hue).
    let rgSum = 0;
    let gbSum = 0;
    let count = 0;
    for (let y = marginY; y < sampleH - marginY; y += 2) {
      for (let x = marginX; x < sampleW - marginX; x += 2) {
        const p = (y * sampleW + x) * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        const span = Math.max(1, Math.max(r, g, b) - Math.min(r, g, b));
        rgSum += (r - g) / span;
        gbSum += (g - b) / span;
        count++;
      }
    }
    const meanRG = count ? rgSum / count : 0;
    const meanGB = count ? gbSum / count : 0;
    for (let y = marginY; y < sampleH - marginY; y += 2) {
      for (let x = marginX; x < sampleW - marginX; x += 2) {
        const p = (y * sampleW + x) * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        const span = Math.max(1, Math.max(r, g, b) - Math.min(r, g, b));
        const dRG = (r - g) / span - meanRG;
        const dGB = (g - b) / span - meanGB;
        hueVariance += dRG * dRG + dGB * dGB;
      }
    }
    if (count) hueVariance /= count;
  }
  const useSkinTone = meanChroma > 18 && hueVariance > 0.04;

  const isVertical = naturalHeight > naturalWidth * 1.05;
  const priorY = isVertical ? 0.24 : 0.33;
  const sigmaX = isVertical ? 0.38 : 0.42;
  const sigmaY = isVertical ? 0.28 : 0.34;

  // Build 2D integral image (prefix sum) with 1-cell zero padding.
  const stride = sampleW + 1;
  const integral = new Float64Array((sampleH + 1) * stride);
  let totalDetail = 0;

  for (let y = 0; y < sampleH; y++) {
    const ny = (y + 0.5) / sampleH;
    const dyPrior = (ny - priorY) / sigmaY;
    let rowSum = 0;

    for (let x = 0; x < sampleW; x++) {
      const i = y * sampleW + x;
      const interior = x >= marginX && x < sampleW - marginX && y >= marginY && y < sampleH - marginY;
      let score = 0;

      if (interior) {
        const gx = Math.abs(lum[i + 1] - lum[i - 1]);
        const gy = Math.abs(lum[i + sampleW] - lum[i - sampleW]);
        // Normalize gradient to [0, 1] and compress extreme spikes (e.g. text/scratches).
        const grad = Math.min(1, Math.hypot(gx, gy) / 140);
        const detail = Math.sqrt(grad);
        totalDetail += detail;

        let skin = 0;
        if (useSkinTone) {
          const p = i * 4;
          const r = rgba[p];
          const g = rgba[p + 1];
          const b = rgba[p + 2];
          if (r > 75 && g > 35 && b > 20 && r > g && r > b && Math.abs(r - g) > 10) {
            const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
            if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
              skin = 1;
            }
          }
        }

        const nx = (x + 0.5) / sampleW;
        const dxPrior = (nx - 0.5) / sigmaX;
        const prior = Math.exp(-0.5 * (dxPrior * dxPrior + dyPrior * dyPrior));

        // Combine local detail, optional skin signal, and smooth portrait prior.
        score = (detail * 0.72 + skin * 0.55) * (0.45 + 0.85 * prior) + 0.12 * prior;
      }

      rowSum += score;
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }

  // Flat / uniform images fall back cleanly to upper-portrait geometry.
  if (totalDetail < (sampleW * sampleH) * 0.01) {
    return frameUpperPortrait(naturalWidth, naturalHeight);
  }

  const rectSum = (x0: number, y0: number, w: number, h: number) => {
    const x1 = x0 + w;
    const y1 = y0 + h;
    return integral[y1 * stride + x1]
      - integral[y0 * stride + x1]
      - integral[y1 * stride + x0]
      + integral[y0 * stride + x0];
  };

  const fullSide = Math.min(sampleW, sampleH);
  let bestX = Math.floor((sampleW - fullSide) / 2);
  let bestY = isVertical ? Math.floor((sampleH - fullSide) * 0.2) : Math.floor((sampleH - fullSide) / 2);
  let bestMean = -1;

  for (let oy = 0; oy <= sampleH - fullSide; oy++) {
    for (let ox = 0; ox <= sampleW - fullSide; ox++) {
      const mean = rectSum(ox, oy, fullSide, fullSide) / (fullSide * fullSide);
      if (mean > bestMean) {
        bestMean = mean;
        bestX = ox;
        bestY = oy;
      }
    }
  }

  let chosenX = bestX;
  let chosenY = bestY;
  let chosenSide = fullSide;

  // If the subject's head is compact inside a wide or tall full-body photo, gently
  // tighten the crop when a smaller window shows a clearly stronger focal peak.
  const aspect = Math.max(naturalWidth / naturalHeight, naturalHeight / naturalWidth);
  if (aspect >= 1.15 && fullSide >= 24) {
    const tightSide = Math.max(16, Math.round(fullSide * 0.76));
    let tightX = bestX;
    let tightY = bestY;
    let tightMean = -1;
    const maxY = Math.min(sampleH - tightSide, Math.round(sampleH * 0.55));
    for (let oy = 0; oy <= maxY; oy++) {
      for (let ox = 0; ox <= sampleW - tightSide; ox++) {
        const mean = rectSum(ox, oy, tightSide, tightSide) / (tightSide * tightSide);
        if (mean > tightMean) {
          tightMean = mean;
          tightX = ox;
          tightY = oy;
        }
      }
    }
    if (tightMean > bestMean * 1.24) {
      chosenX = tightX;
      chosenY = tightY;
      chosenSide = tightSide;
    }
  }

  const scaleX = naturalWidth / sampleW;
  const scaleY = naturalHeight / sampleH;
  const sSize = Math.min(naturalWidth, naturalHeight, chosenSide * Math.min(scaleX, scaleY));
  const sx = chosenX * scaleX;
  const sy = chosenY * scaleY;
  return makeFrame(naturalWidth, naturalHeight, sx, sy, sSize, 'saliency');
}

function getNativeFaceDetector(): NativeFaceDetector | null {
  if (nativeDetector !== undefined) return nativeDetector;
  const ctor = (globalThis as { FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => NativeFaceDetector }).FaceDetector;
  if (typeof ctor !== 'function') {
    nativeDetector = null;
    return null;
  }
  try {
    nativeDetector = new ctor({ fastMode: true, maxDetectedFaces: 4 });
  } catch {
    nativeDetector = null;
  }
  return nativeDetector;
}

/**
 * Full browser portrait framing pipeline:
 * 1. User manual override (localStorage)
 * 2. GEDCOM CROP / _POSITION metadata
 * 3. Native FaceDetector API (Chrome / Android WebView / Edge)
 * 4. Downsampled RGBA saliency + portrait upper-third analyzer
 * 5. Upper-portrait geometric fallback (CORS-tainted images)
 */
export async function detectPortraitFrame(
  image: HTMLImageElement,
  options?: {
    manual?: ManualPortraitFocus | null;
    gedcomCrop?: PortraitCrop | null;
  },
): Promise<PortraitFrame> {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) {
    return frameUpperPortrait(1, 1);
  }

  if (options?.manual) {
    return frameFromManual(width, height, options.manual);
  }

  if (options?.gedcomCrop) {
    const fromGedcom = frameFromGedcomCrop(width, height, options.gedcomCrop);
    if (fromGedcom) return fromGedcom;
  }

  const detector = getNativeFaceDetector();
  if (detector) {
    try {
      const detected = await detector.detect(image);
      if (detected?.length) {
        const boxes: FaceBox[] = [];
        for (const item of detected) {
          const b = item.boundingBox;
          if (b && b.width > 0 && b.height > 0) {
            boxes.push({ x: b.x, y: b.y, width: b.width, height: b.height });
          }
        }
        const framed = frameFromFaceBoxes(width, height, boxes);
        if (framed) return framed;
      }
    } catch {
      // FaceDetector can fail on some codecs, WebViews, or tainted cross-origin images.
    }
  }

  try {
    const scale = Math.min(1, ANALYSIS_MAX_DIM / Math.max(width, height));
    const sampleW = Math.max(8, Math.round(width * scale));
    const sampleH = Math.max(8, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(image, 0, 0, sampleW, sampleH);
      const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
      return frameFromPixels(data, sampleW, sampleH, width, height);
    }
  } catch {
    // Cross-origin image without CORS headers cannot be read via getImageData.
  }

  return frameUpperPortrait(width, height);
}

/**
 * Convert a PortraitFrame into exact CSS positioning for an <img> inside a
 * square/circular overflow-hidden avatar frame (matches PixiJS crop 1:1 at any zoom).
 */
export function portraitImageCss(frame: PortraitFrame) {
  const widthPct = (frame.naturalWidth / frame.sSize) * 100;
  const heightPct = (frame.naturalHeight / frame.sSize) * 100;
  const leftPct = -(frame.sx / frame.sSize) * 100;
  const topPct = -(frame.sy / frame.sSize) * 100;
  return `width:${widthPct.toFixed(2)}%;height:${heightPct.toFixed(2)}%;left:${leftPct.toFixed(2)}%;top:${topPct.toFixed(2)}%;`;
}

export function manualFocusKey(personId: string, path: string) {
  return `${personId}|${path}`;
}

function readManualStore(): Record<string, ManualPortraitFocus> {
  if (cachedManualStore) return cachedManualStore;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) {
      cachedManualStore = {};
      return cachedManualStore;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, ManualPortraitFocus> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(parsed)) {
        if (!value || typeof value !== 'object') continue;
        const item = value as Partial<ManualPortraitFocus>;
        if (typeof item.x === 'number' && typeof item.y === 'number' && typeof item.zoom === 'number' &&
            Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.zoom)) {
          clean[key] = {
            x: clamp(item.x, 0, 1),
            y: clamp(item.y, 0, 1),
            zoom: clamp(item.zoom, 1, 4),
          };
        }
      }
    }
    cachedManualStore = clean;
    return cachedManualStore;
  } catch {
    cachedManualStore = {};
    return cachedManualStore;
  }
}

function writeManualStore(store: Record<string, ManualPortraitFocus>) {
  cachedManualStore = store;
  try {
    const keys = Object.keys(store);
    if (keys.length > MAX_STORED_OVERRIDES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_STORED_OVERRIDES)) {
        delete store[oldKey];
      }
    }
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota / private browsing errors.
  }
  for (const listener of focusListeners) listener();
}

export function getManualPortraitFocus(personId: string, path: string): ManualPortraitFocus | undefined {
  if (!personId || !path) return undefined;
  return readManualStore()[manualFocusKey(personId, path)];
}

export function setManualPortraitFocus(personId: string, path: string, focus: ManualPortraitFocus) {
  if (!personId || !path) return;
  const store = { ...readManualStore() };
  store[manualFocusKey(personId, path)] = {
    x: clamp(focus.x, 0, 1),
    y: clamp(focus.y, 0, 1),
    zoom: clamp(focus.zoom, 1, 4),
  };
  writeManualStore(store);
}

export function clearManualPortraitFocus(personId: string, path: string) {
  if (!personId || !path) return;
  const key = manualFocusKey(personId, path);
  const store = readManualStore();
  if (!(key in store)) return;
  const next = { ...store };
  delete next[key];
  writeManualStore(next);
}

export function onManualPortraitFocusChange(listener: () => void) {
  focusListeners.add(listener);
  return () => { focusListeners.delete(listener); };
}

export function resetPortraitFocusCacheForTests() {
  cachedManualStore = undefined;
}
