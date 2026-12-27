import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearManualPortraitFocus,
  frameFromFaceBoxes,
  frameFromGedcomCrop,
  frameFromManual,
  frameFromPixels,
  frameUpperPortrait,
  getManualPortraitFocus,
  portraitImageCss,
  resetPortraitFocusCacheForTests,
  setManualPortraitFocus,
} from '../src/lib/portrait-framing.ts';

function makeCanvasBuffer(width, height, bg = [225, 222, 214]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  return data;
}

function paintFaceBlob(data, width, height, cx, cy, rx, ry, skin = [205, 152, 122]) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        const p = (y * width + x) * 4;
        // High-contrast eyes/mouth detail inside the oval face.
        const isEye = Math.abs(dy + 0.18) < 0.18 && (Math.abs(dx - 0.32) < 0.18 || Math.abs(dx + 0.32) < 0.18);
        const isMouth = Math.abs(dy - 0.38) < 0.12 && Math.abs(dx) < 0.34;
        if (isEye || isMouth) {
          data[p] = 35;
          data[p + 1] = 28;
          data[p + 2] = 24;
        } else {
          data[p] = skin[0];
          data[p + 1] = skin[1];
          data[p + 2] = skin[2];
        }
      }
    }
  }
}

test('frameUpperPortrait biases vertical photos toward the upper third instead of dead center', () => {
  const vertical = frameUpperPortrait(600, 1000);
  assert.equal(vertical.sSize, 600);
  assert.equal(vertical.sx, 0);
  assert.equal(vertical.sy, 80); // 20% of 400px slack, not 200px center
  assert.equal(vertical.source, 'upper-portrait');

  const landscape = frameUpperPortrait(1000, 600);
  assert.equal(landscape.sSize, 600);
  assert.equal(landscape.sx, 200);
  assert.equal(landscape.sy, 0);
});

test('frameFromGedcomCrop handles pixel GEDCOM 7 CROP and normalized _POSITION rects', () => {
  const pixel = frameFromGedcomCrop(1000, 800, { x: 200, y: 80, width: 200, height: 220 });
  assert.ok(pixel);
  assert.equal(pixel.source, 'gedcom');
  assert.ok(pixel.sSize >= 220 && pixel.sSize <= 270);
  const centerX = pixel.sx + pixel.sSize / 2;
  const centerY = pixel.sy + pixel.sSize / 2;
  assert.ok(Math.abs(centerX - 300) < 2);
  assert.ok(Math.abs(centerY - (80 + 220 * 0.47)) < 2);

  const normalized = frameFromGedcomCrop(1000, 1000, {
    x: 0.6, y: 0.1, width: 0.25, height: 0.25, normalized: true,
  });
  assert.ok(normalized);
  assert.ok(normalized.focalX > 0.65 && normalized.focalX < 0.8);
  assert.ok(normalized.focalY > 0.15 && normalized.focalY < 0.3);
});

test('frameFromFaceBoxes selects the prominent portrait face with natural headroom', () => {
  const frame = frameFromFaceBoxes(800, 1200, [
    { x: 20, y: 950, width: 35, height: 35 }, // tiny background/bottom noise
    { x: 280, y: 160, width: 220, height: 240 }, // main subject face
  ]);
  assert.ok(frame);
  assert.equal(frame.source, 'face');
  assert.ok(frame.sSize > 450 && frame.sSize < 560);
  // Eyes (~35% from top of face box = y 244) should sit roughly in upper-middle of crop.
  const eyeRelative = (160 + 240 * 0.35 - frame.sy) / frame.sSize;
  assert.ok(eyeRelative > 0.30 && eyeRelative < 0.48, `unexpected eyeRelative=${eyeRelative}`);
});

test('frameFromPixels finds an off-center face in a horizontal group or studio photo', () => {
  const w = 72;
  const h = 48;
  const rgba = makeCanvasBuffer(w, h, [230, 228, 224]);
  // Paint a clear face on the right side of the landscape photo.
  paintFaceBlob(rgba, w, h, 55, 18, 8, 10, [210, 155, 125]);
  const frame = frameFromPixels(rgba, w, h, 1440, 960);
  assert.equal(frame.source, 'saliency');
  assert.ok(frame.focalX > 0.60, `expected crop to shift right toward face, got focalX=${frame.focalX}`);
});

test('frameFromPixels locks onto the head of a vintage B&W full-body portrait', () => {
  const w = 48;
  const h = 72;
  const rgba = makeCanvasBuffer(w, h, [215, 215, 215]);
  // Monochrome face near the top + plain dark torso below.
  paintFaceBlob(rgba, w, h, 24, 15, 7, 9, [165, 165, 165]);
  for (let y = 26; y < 66; y++) {
    for (let x = 14; x < 34; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = rgba[p + 1] = rgba[p + 2] = 65;
    }
  }
  const frame = frameFromPixels(rgba, w, h, 800, 1200);
  assert.equal(frame.source, 'saliency');
  assert.ok(frame.sy < 260, `expected upper head crop, got sy=${frame.sy}`);
  assert.ok(frame.focalY < 0.40, `expected upper focalY, got ${frame.focalY}`);
});

test('frameFromManual and portraitImageCss map exact crop region at arbitrary zoom', () => {
  const frame = frameFromManual(1000, 2000, { x: 0.35, y: 0.225, zoom: 2 });
  assert.equal(frame.sSize, 500);
  assert.equal(frame.sx, 100);
  assert.equal(frame.sy, 200);
  assert.equal(
    portraitImageCss(frame),
    'width:200.00%;height:400.00%;left:-20.00%;top:-40.00%;',
  );
});

test('manual portrait focus persists cleanly via localStorage', () => {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
  };
  try {
    resetPortraitFocusCacheForTests();
    assert.equal(getManualPortraitFocus('@I1@', 'fotos/a.jpg'), undefined);
    setManualPortraitFocus('@I1@', 'fotos/a.jpg', { x: 0.72, y: 0.28, zoom: 2.4 });
    resetPortraitFocusCacheForTests();
    const restored = getManualPortraitFocus('@I1@', 'fotos/a.jpg');
    assert.deepEqual(restored, { x: 0.72, y: 0.28, zoom: 2.4 });
    clearManualPortraitFocus('@I1@', 'fotos/a.jpg');
    assert.equal(getManualPortraitFocus('@I1@', 'fotos/a.jpg'), undefined);
  } finally {
    globalThis.localStorage = prev;
    resetPortraitFocusCacheForTests();
  }
});
