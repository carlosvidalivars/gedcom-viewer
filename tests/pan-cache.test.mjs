import assert from 'node:assert/strict';
import test from 'node:test';
import { canPan, panMargin } from '../src/lib/pan-cache.ts';

const camera = { x: -120, y: 180, scale: 0.72 };
const frame = { camera, width: 960, height: 640, margin: 32 };

test('reuse covers diagonal movement up to the last cached pixel in each direction', () => {
  for (const sign of [-1, 1]) {
    const x = camera.x + sign * frame.margin;
    const y = camera.y - sign * frame.margin;
    assert.ok(canPan(frame, { ...camera, x, y }, 960, 640));
    assert.ok(!canPan(frame, { ...camera, x: x + sign * 0.01 }, 960, 640));
    assert.ok(!canPan(frame, { ...camera, y: y - sign * 0.01 }, 960, 640));
  }
});

test('missing frames, zoom and resize require a fresh visible area', () => {
  assert.ok(!canPan(undefined, camera, 960, 640));
  assert.ok(!canPan(frame, { ...camera, scale: 0.721 }, 960, 640));
  assert.ok(!canPan(frame, camera, 961, 640));
  assert.ok(!canPan(frame, camera, 960, 639));
});

test('overscan is limited on mobile and capped separately for bitmaps and cards', () => {
  assert.equal(panMargin(360, 800, true), 45);
  assert.equal(panMargin(800, 360, true), 45);
  assert.equal(panMargin(1920, 1080, true), 96);
  assert.equal(panMargin(1920, 1080, false), 32);
});
