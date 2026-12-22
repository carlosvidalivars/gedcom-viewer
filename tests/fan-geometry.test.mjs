import assert from 'node:assert/strict';
import test from 'node:test';
import { sectorAt, sectorBounds } from '../src/lib/fan-geometry.ts';

const sector = (startAngle, endAngle, rInner = 40, rOuter = 144) => ({ startAngle, endAngle, rInner, rOuter });

test('batch bounds include the top of the arc, both radii and translated endpoints', () => {
  const cx = 120, cy = -95;
  for (const [start, end] of [[-Math.PI, 0], [-3, -2.5], [-2.5, -0.5], [-1, -0.2], [-0.01, 0]]) {
    const wedge = sector(start, end);
    const box = sectorBounds(cx, cy, wedge);
    for (let i = 0; i <= 100; i++) {
      const angle = start + (end - start) * i / 100;
      for (const radius of [40, 100, 144]) {
        const x = cx + radius * Math.cos(angle);
        const y = cy + radius * Math.sin(angle);
        assert.ok(x >= box.left - 1e-8 && x <= box.right + 1e-8);
        assert.ok(y >= box.top - 1e-8 && y <= box.bottom + 1e-8);
      }
    }
  }
  assert.equal(sectorBounds(cx, cy, sector(-2, -1)).top, cy - 144);
});

test('indexed selection respects gaps, shared edges and the inner and outer boundaries', () => {
  const left = sector(-Math.PI, -2);
  const right = sector(-2, 0);
  const outer = sector(-1.5, -0.2, 144, 248);
  const rings = [[left, right], [outer]];
  assert.equal(sectorAt(rings, 40, -Math.PI), left);
  assert.equal(sectorAt(rings, 100, -2), left);
  assert.equal(sectorAt(rings, 144, -1), right);
  assert.equal(sectorAt(rings, 120, 0), right);
  assert.equal(sectorAt(rings, 248, -1), outer);
  for (const [r, angle] of [[39, -1], [249, -1], [220, -2], [220, -0.1]]) {
    assert.equal(sectorAt(rings, r, angle), undefined);
  }
});

test('picking a person near the end of a dense ring uses logarithmic angular lookup', () => {
  const step = Math.PI / 8192;
  let reads = 0;
  const ring = Array.from({ length: 8192 }, (_, i) => ({
    rInner: 1400, rOuter: 1536, startAngle: -Math.PI + i * step,
    get endAngle() { reads++; return -Math.PI + (i + 1) * step; },
  }));
  assert.equal(sectorAt([ring], 1500, -step / 2), ring.at(-1));
  assert.ok(reads <= 14);
});
