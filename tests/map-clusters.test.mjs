import assert from 'node:assert/strict';
import test from 'node:test';
import { groupMapLocations, MAP_CLUSTER_DISTANCE } from '../src/lib/map-clusters.ts';

const project = point => point;
const point = (key, x, y = 0) => ({ key, x, y });
const signature = groups => groups.map(group => group.map(p => p.key).sort().join(',')).sort();

function assertSeparated(groups) {
  const centres = groups.map(group => ({
    x: group.reduce((sum, p) => sum + p.x, 0) / group.length,
    y: group.reduce((sum, p) => sum + p.y, 0) / group.length,
  }));
  for (let i = 0; i < centres.length; i++) {
    for (let j = 0; j < i; j++) {
      assert.ok(Math.hypot(centres[i].x - centres[j].x, centres[i].y - centres[j].y) >= MAP_CLUSTER_DISTANCE - 1e-8);
    }
  }
}

test('empty, single and coincident locations retain every object', () => {
  assert.deepEqual(groupMapLocations([], project), []);
  const locations = [point('a', 1), point('b', 1), point('c', 1)];
  const groups = groupMapLocations(locations, project);
  assert.equal(groups.length, 1);
  assert.deepEqual(new Set(groups.flat()), new Set(locations));
  assert.deepEqual(groupMapLocations([locations[0]], project), [[locations[0]]]);
});

test('zooming out combines nearby markers and zooming in separates them', () => {
  const locations = [point('a', 0), point('b', 40), point('c', 400)];
  assert.equal(groupMapLocations(locations, project).length, 2);
  assert.equal(groupMapLocations(locations, p => ({ x: p.x * 2, y: p.y * 2 })).length, 3);
  assert.equal(groupMapLocations(locations, p => ({ x: p.x / 16, y: p.y / 16 })).length, 1);
});

test('grid boundaries, negatives and centroid movement leave no overlapping centres', () => {
  const locations = Array.from({ length: 450 }, (_, i) => point(String(i), (i * 73 % 701) - 350, (i * 103 % 419) - 210));
  const groups = groupMapLocations(locations, project);
  assertSeparated(groups);
  assert.equal(groups.flat().length, locations.length);
  assert.deepEqual(new Set(groups.flat()), new Set(locations));
  assert.deepEqual(signature(groups), signature(groupMapLocations([...locations].reverse(), project)));
});

test('nearby town chains do not collapse into one cluster', () => {
  const locations = Array.from({ length: 200 }, (_, i) => point(String(i), i * 40));
  const groups = groupMapLocations(locations, project);
  assert.ok(groups.length > 50);
  assertSeparated(groups);
  assert.ok(groups.every(group => group.length < 6));
});

test('dense and large maps retain all locations without recursive stack growth', () => {
  const dense = Array.from({ length: 25000 }, (_, i) => point(String(i), i % 20, i % 13));
  assert.equal(groupMapLocations(dense, project)[0].length, dense.length);
  const sparse = dense.map((p, i) => point(p.key, i * 100));
  assert.equal(groupMapLocations(sparse, project).length, sparse.length);
});

test('locations split at 44 screen pixels and merge again below that distance', () => {
  const locations = [point('a', 0), point('b', 44)];
  assert.equal(groupMapLocations(locations, project).length, 2);
  assert.equal(groupMapLocations(locations, p => ({ x: p.x * 0.99, y: p.y })).length, 1);
});

test('neighbouring groups leave enough space for both outer rings', () => {
  const pairs = x => [point('a', 0), point('b', 0, 2), point('c', x), point('d', x, 2)];
  assert.equal(groupMapLocations(pairs(46), project).length, 1);
  assert.deepEqual(signature(groupMapLocations(pairs(48), project)), ['a,b', 'c,d']);
});

test('invalid projections fail explicitly', () => {
  assert.throws(() => groupMapLocations([point('a', NaN)], project), RangeError);
  assert.throws(() => groupMapLocations([point('a', 0, Infinity)], project), RangeError);
});
