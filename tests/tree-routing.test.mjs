import assert from 'node:assert/strict';
import test from 'node:test';
import { routeUnions } from '../src/lib/tree-routing.ts';

function node(key, x, generation) {
  return { key, x, generation, y: 232 * generation };
}

function crossingX(link, y) {
  const crossings = [...link.paths, ...link.dashedPaths].filter(([a, b]) =>
    Math.min(a.y, b.y) < y && Math.max(a.y, b.y) > y);
  assert.equal(crossings.length, 1);
  const [[a, b]] = crossings;
  assert.equal(a.x, b.x);
  return a.x;
}

test('compact partners keep their bridge and adjacent marriages keep separate captions', () => {
  const layout = {
    nodes: [node('a', 0, 0), node('b', 260, 0), node('c', 520, 0), node('d', 794, 0)],
    unions: [[0, 1], [1, 2], [2, 3]].map((adults, i) => ({ adults, children: [], married: i < 2 })),
  };
  const { connectors } = routeUnions(layout, 258, 146, (_, width) => ({ width, height: 52, lines: ['1950'] }));
  const [first, second, third] = connectors;
  assert.ok(first.joined && second.joined);
  assert.ok(first.marriageLabel.right < second.marriageLabel.left);
  assert.equal(third.bridge.right - third.bridge.left, 16);
});

test('a link skipping a generation uses the compact gap without crossing a card or merging with a sibling line', () => {
  const layout = {
    nodes: [node('a', -137, 0), node('b', 137, 0), node('c', -137, 1),
      node('d', 137, 1), node('e', 411, 1), node('child', 411, 2)],
    unions: [
      { adults: [0], children: [5], married: false },
      { adults: [1], children: [2, 3, 4], married: false },
      { adults: [4], children: [5], married: false },
    ],
  };
  const { nodes, connectors: [link, siblings] } = routeUnions(layout, 258, 146);
  const midY = nodes[2].y;
  const x = crossingX(link, midY);
  assert.ok(x > nodes[2].x + 129 && x < nodes[3].x - 129);
  const siblingStem = siblings.paths.find(([a, b]) => a.x === nodes[2].x && b.y === midY - 73);
  const turn = link.paths.find(([a, b]) => a.y === b.y && a.y < midY && a.x !== b.x);
  assert.ok(turn[0].y < siblingStem[0].y);
  assert.ok(!siblings.paths.some(([a, b]) => a.y === b.y && a.x < x && x < b.x));
});

test('a detour around a card avoids the bridge of a couple without shared children', () => {
  const layout = {
    nodes: [node('left', -137, 0), node('right', 137, 0), node('child', -146, 2),
      node('parent', -146, 1), node('sibling', 420, 1), node('partner', 128, 1)],
    unions: [
      { adults: [0], children: [2], married: false },
      { adults: [1], children: [3, 4], married: false },
      { adults: [3, 5], children: [], married: false },
      { adults: [3], children: [2], married: false },
    ],
  };
  const { nodes, connectors: [link, , couple] } = routeUnions(layout, 258, 146);
  const x = crossingX(link, couple.bridge.y);
  assert.ok(x < nodes[3].x - 129 || x > nodes[5].x + 129, `x=${x} crosses the couple`);
});

for (const count of [1, 51]) {
  test(`a partner bridge blocks direct vertical paths (route count: ${count})`, () => {
    const nodes = [node('parent', 0, 0), node('a', -137, 1), node('b', 137, 1)];
    const unions = [{ adults: [2, 1], children: [], married: false }];
    // Route the central child last, after filling the nearest lanes on both sides.
    for (let i = count - 1; i >= 0; i--) {
      const x = Math.ceil(i / 2) * (i % 2 ? -274 : 274);
      unions.push({ adults: [0], children: [nodes.length], married: false });
      nodes.push(node(`child-${i}`, x, 2));
    }
    const { connectors: [couple, ...links] } = routeUnions({ nodes, unions }, 258, 146);
    for (const link of links) {
      assert.ok(Math.abs(crossingX(link, couple.bridge.y)) > 137 + 129);
    }
  });
}

test('partners on different rows connect through a free gap beside another couple', () => {
  const { nodes, connectors: [link, couple] } = routeUnions({
    nodes: [node('upper', 0, 0), node('lower', 429, 1), node('a', -137, 1), node('b', 137, 1)],
    unions: [
      { adults: [0, 1], children: [], married: false, uncertain: true },
      { adults: [2, 3], children: [], married: false },
    ],
  }, 258, 146);
  const x = crossingX(link, couple.bridge.y);
  assert.ok(x > nodes[3].x + 129 && x < nodes[1].x - 129);
});

test('siblings without registered parents still get a finite connector', () => {
  const { connectors: [link] } = routeUnions({
    nodes: [node('a', 0, 0), node('b', 274, 0)],
    unions: [{ adults: [], children: [0, 1], married: false }],
  }, 258, 146);
  assert.ok(Object.values(link.bounds).every(Number.isFinite));
});
