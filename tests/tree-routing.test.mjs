import assert from 'node:assert/strict';
import test from 'node:test';
import { routeUnions } from '../src/lib/tree-routing.ts';

function node(key, x, generation) {
  return { key, x, generation, y: 232 * generation };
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
  const crossing = link.paths.filter(([a, b]) => Math.min(a.y, b.y) < midY && Math.max(a.y, b.y) > midY);
  assert.equal(crossing.length, 1);
  const [[{ x }]] = crossing;
  assert.ok(x > nodes[2].x + 129 && x < nodes[3].x - 129);
  const siblingStem = siblings.paths.find(([a, b]) => a.x === nodes[2].x && b.y === midY - 73);
  const turn = link.paths.find(([a, b]) => a.y === b.y && a.y < midY && a.x !== b.x);
  assert.ok(turn[0].y < siblingStem[0].y);
  assert.ok(!siblings.paths.some(([a, b]) => a.y === b.y && a.x < x && x < b.x));
});

test('siblings without registered parents still get a finite connector', () => {
  const { connectors: [link] } = routeUnions({
    nodes: [node('a', 0, 0), node('b', 274, 0)],
    unions: [{ adults: [], children: [0, 1], married: false }],
  }, 258, 146);
  assert.ok(Object.values(link.bounds).every(Number.isFinite));
});
