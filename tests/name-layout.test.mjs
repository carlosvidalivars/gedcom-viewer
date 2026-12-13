import assert from 'node:assert/strict';
import test from 'node:test';
import { fitName } from '../src/lib/name-layout.ts';
import { zoomLevel, zoomPresets } from '../src/lib/zoom.ts';

test('zooming out never replaces names with markers or initials', () => {
  for (const scale of [0.00003, 0.1, 0.18, 0.22, 0.249]) {
    assert.equal(zoomLevel(scale), 'names');
  }
});

test('names retain all words within the available width and height', () => {
  const measure = value => Array.from(value).length * 20;
  for (const name of ['Elena Romero Vidal', 'Alexandra María del Pilar Rodríguez de los Santos',
    'María-José Fernández-López', '山田太郎', 'A'.repeat(80)]) {
    for (const [width, height] of [[240, 130], [88, 24], [210, 52]]) {
      const { lines, scale } = fitName(name, width, height, 40, measure);
      assert.equal(lines.join(' '), name);
      assert.ok(scale > 0 && scale <= 1);
      assert.ok(lines.length * 40 * scale <= height + 1e-6);
      assert.ok(lines.every(line => measure(line) * scale <= width + 1e-6));
    }
  }
});

test('cards reveal dates, details and biography at lower zoom levels', () => {
  for (const [scale, level] of [[0.25, 'years'], [0.499, 'years'], [0.50, 'details'],
    [0.79, 'details'], [0.94, 'details'], [0.95, 'story']]) {
    assert.equal(zoomLevel(scale), level);
  }
  for (const [level, scale] of Object.entries(zoomPresets)) assert.equal(zoomLevel(scale), level);
});
