import assert from 'node:assert/strict';
import test from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { vintageStyle } from '../src/lib/vintage-style.ts';
import { historicalMapYear } from '../src/lib/map-timeline.ts';

test('Vintage is a valid MapLibre style backed by public OpenFreeMap data', () => {
  const style = vintageStyle();
  assert.deepEqual(validateStyleMin(style).map(error => error.message), []);
  assert.equal(style.sources.earth.url, 'https://tiles.openfreemap.org/planet');
  assert.equal(new URL(style.glyphs).host, 'tiles.openfreemap.org');
  assert.equal(style.layers[0].paint['background-pattern'], 'linaje-paper');
  assert.ok(style.layers.some(layer => layer['source-layer'] === 'place'));
  assert.ok(style.layers.some(layer => layer['source-layer'] === 'building'));
});

test('Vintage draws road casings before fills and dashes footpath casings', () => {
  const style = vintageStyle();
  const byId = id => style.layers.find(layer => layer.id === id);
  const roadIds = ['paths', 'lanes', 'roads', 'highways'];
  const layers = style.layers.map(layer => layer.id);
  const lastEdge = Math.max(...roadIds.map(id => layers.indexOf(`${id}-edge`)));
  const firstFill = Math.min(...roadIds.map(id => layers.indexOf(id)));
  assert.ok(lastEdge >= 0 && firstFill >= 0);
  assert.ok(lastEdge < firstFill, 'all road casings must precede all road fills');
  assert.deepEqual(byId('paths-edge').paint['line-dasharray'], [2, 3]);
  assert.deepEqual(byId('paths-edge').paint['line-dasharray'], byId('paths').paint['line-dasharray']);
});

test('Historical map follows the scrubber and otherwise uses the midpoint of dated events', () => {
  assert.equal(historicalMapYear(1786.6, 1750, 1900), 1787);
  assert.equal(historicalMapYear(0, -180, 1910), 0);
  assert.equal(historicalMapYear(null, 1750, 1900), 1825);
  assert.equal(historicalMapYear(null, 1902, 1902), 1902);
  assert.equal(historicalMapYear(null, Infinity, -Infinity), 1850);
});
