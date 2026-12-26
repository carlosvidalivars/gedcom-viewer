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

test('Historical map follows the scrubber and otherwise uses the midpoint of dated events', () => {
  assert.equal(historicalMapYear(1786.6, 1750, 1900), 1787);
  assert.equal(historicalMapYear(0, -180, 1910), 0);
  assert.equal(historicalMapYear(null, 1750, 1900), 1825);
  assert.equal(historicalMapYear(null, 1902, 1902), 1902);
  assert.equal(historicalMapYear(null, Infinity, -Infinity), 1850);
});
