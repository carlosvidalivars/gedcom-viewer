import assert from 'node:assert/strict';
import test from 'node:test';
import { sectorAt, sectorBounds } from '../src/lib/fan-geometry.ts';
import { routeUnions } from '../src/lib/tree-routing.ts';
import { zoomLevel, zoomLevelWithHysteresis } from '../src/lib/zoom.ts';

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

test('fan picking leaves angular gaps between siblings empty and respects ring limits', () => {
  const left = { ...sector(-Math.PI, -2.2), id: 'left' };
  const right = { ...sector(-1.8, 0), id: 'right' };
  const outer = { ...sector(-2.1, -1.9, 144, 248), id: 'outer' };
  const rings = [[left, right], [outer]];
  assert.equal(sectorAt(rings, 100, -2.0), undefined);
  assert.equal(sectorAt(rings, 100, -1.9), undefined);
  assert.equal(sectorAt(rings, 100, -2.2), left);
  assert.equal(sectorAt(rings, 100, -1.8), right);
  assert.equal(sectorAt(rings, 200, -2.0), outer);
  assert.equal(sectorAt(rings, 143.9, -2.0), undefined);
  assert.equal(sectorAt(rings, 248.1, -2.0), undefined);
});

test('zoom hysteresis keeps a 4% band around thresholds and still snaps presets', () => {
  // names <-> years at 0.25
  assert.equal(zoomLevelWithHysteresis(0.255, 'names'), 'names');
  assert.equal(zoomLevelWithHysteresis(0.259, 'names'), 'names');
  assert.equal(zoomLevelWithHysteresis(0.262, 'names'), 'years');
  assert.equal(zoomLevelWithHysteresis(0.245, 'years'), 'years');
  assert.equal(zoomLevelWithHysteresis(0.239, 'years'), 'names');
  assert.equal(zoomLevelWithHysteresis(0.25, 'names'), 'years');
  // years <-> details at 0.50
  assert.equal(zoomLevelWithHysteresis(0.51, 'years'), 'years');
  assert.equal(zoomLevelWithHysteresis(0.521, 'years'), 'details');
  assert.equal(zoomLevelWithHysteresis(0.49, 'details'), 'details');
  assert.equal(zoomLevelWithHysteresis(0.479, 'details'), 'years');
  assert.equal(zoomLevelWithHysteresis(0.50, 'years'), 'details');
  // details <-> story at 0.95
  assert.equal(zoomLevelWithHysteresis(0.97, 'details'), 'details');
  assert.equal(zoomLevelWithHysteresis(0.989, 'details'), 'story');
  assert.equal(zoomLevelWithHysteresis(0.93, 'story'), 'story');
  assert.equal(zoomLevelWithHysteresis(0.912, 'story'), 'details');
  assert.equal(zoomLevelWithHysteresis(0.95, 'details'), 'story');
  // No previous level or the same raw level resolves immediately.
  assert.equal(zoomLevelWithHysteresis(0.72), zoomLevel(0.72));
  assert.equal(zoomLevelWithHysteresis(0.255, 'years'), 'years');
  for (const [scale, level] of [[0.25, 'years'], [0.5, 'details'], [0.95, 'story']]) {
    for (const previous of ['names', 'years', 'details', 'story']) {
      assert.equal(zoomLevelWithHysteresis(scale, previous), level);
    }
  }
});

function routeNode(key, x, generation) {
  return { key, x, generation, y: 232 * generation };
}

test('dense skip-generation risers avoid blocked rows across repeated occupancy lookups', () => {
  const nodes = [];
  const cardW = 258;
  const cardH = 146;
  for (let i = 0; i < 12; i++) nodes.push(routeNode(`block-${i}`, i * 320, 1));
  const parentXs = [160, 480, 800, 1120, 1440];
  parentXs.forEach((x, i) => nodes.push(routeNode(`parent-${i}`, x, 0)));
  parentXs.forEach((x, i) => nodes.push(routeNode(`child-${i}`, x, 2)));
  const unions = parentXs.map((_, i) => ({ adults: [12 + i], children: [17 + i], married: false }));
  const { nodes: routed, connectors } = routeUnions({ nodes, unions }, cardW, cardH);
  assert.equal(connectors.length, parentXs.length);
  const blockers = routed.filter(node => node.key.startsWith('block-'));
  const blockerY = blockers[0].y;
  const blockerSpans = blockers.map(node => [node.x - cardW / 2, node.x + cardW / 2]);
  for (const connector of connectors) {
    const points = [...connector.paths, ...connector.dashedPaths].flat();
    assert.ok(points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)));
    for (const path of [...connector.paths, ...connector.dashedPaths]) {
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]];
        if (a.x !== b.x) continue;
        const top = Math.min(a.y, b.y);
        const bottom = Math.max(a.y, b.y);
        if (top >= blockerY || bottom <= blockerY) continue;
        assert.ok(blockerSpans.every(([left, right]) => a.x < left - 6 || a.x > right + 6),
          `riser at x=${a.x} crosses a row-1 card`);
      }
    }
  }
});
