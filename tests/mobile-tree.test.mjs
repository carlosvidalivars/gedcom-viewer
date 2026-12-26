import assert from 'node:assert/strict';
import test from 'node:test';
import {
  connectedRelatives,
  generationLabel,
  preferReadableMobileScale,
  shortPersonName,
  smartDoubleTapTarget,
} from '../src/lib/mobile-tree.ts';

test('generationLabel names close generations and formats distant ones', () => {
  assert.equal(generationLabel(0), 'Central');
  assert.equal(generationLabel(-1), 'Padres');
  assert.equal(generationLabel(-2), 'Abuelos');
  assert.equal(generationLabel(-3), 'Bisabuelos');
  assert.equal(generationLabel(-4), 'Tatarabuelos');
  assert.equal(generationLabel(-6), '↑ 6 gen.');
  assert.equal(generationLabel(1), 'Hijos');
  assert.equal(generationLabel(2), 'Nietos');
  assert.equal(generationLabel(5), '↓ 5 gen.');
});

test('preferReadableMobileScale keeps compact trees fitted and zooms in large trees', () => {
  assert.equal(preferReadableMobileScale(0.5, 390, 258, false), undefined);
  assert.equal(preferReadableMobileScale(0.35, 390, 258, false), undefined);
  const scale = preferReadableMobileScale(0.12, 390, 258, false);
  assert.ok(scale !== undefined && scale >= 0.63 && scale <= 0.74);
  assert.equal(preferReadableMobileScale(0.28, 390, 258, true), undefined);
  assert.ok(preferReadableMobileScale(0.18, 390, 258, true) !== undefined);
});

test('smartDoubleTapTarget steps from overview to reading to bio and back to fit', () => {
  const first = smartDoubleTapTarget(0.2, 0.15, 390, 258);
  assert.equal(typeof first, 'number');
  assert.ok(first >= 0.68 && first <= 0.85);
  const second = smartDoubleTapTarget(0.75, 0.15, 390, 258);
  assert.equal(typeof second, 'number');
  assert.ok(second > 1.1 && second <= 1.35);
  assert.equal(smartDoubleTapTarget(1.3, 0.15, 390, 258), 'fit');
});

test('connectedRelatives extracts deduplicated visible parents, partners, and children', () => {
  const node = (key, name, generation) => ({
    key, id: key, name, sex: 'U', birth: '', birthPlace: '', death: '', deathPlace: '',
    occupation: '', childCount: 0, sourceCount: 0, noteCount: 0, x: 0, y: 0,
    generation, canUp: false, canDown: false, upFamilies: [], downFamilies: [], distance: 0,
  });
  const layout = {
    truncated: false,
    nodes: [
      node('father', 'Juan García', -1),
      node('mother', 'María López', -1),
      node('me', 'Carlos García López', 0),
      node('spouse', 'Ana Ruiz', 0),
      node('child1', 'Lucía García', 1),
      node('child2', 'Mateo García', 1),
    ],
    unions: [
      { id: 'F1', adults: [0, 1], children: [2], married: true },
      { id: 'F2', adults: [2, 3], children: [4, 5], married: true },
    ],
  };
  const rels = connectedRelatives(layout, 'me');
  assert.deepEqual(rels.parents.map(p => p.key), ['father', 'mother']);
  assert.deepEqual(rels.partners.map(p => p.key), ['spouse']);
  assert.deepEqual(rels.children.map(p => p.key), ['child1', 'child2']);
  assert.deepEqual(connectedRelatives(layout, 'missing'), { parents: [], partners: [], children: [] });
});

test('shortPersonName preserves short names and trims long multi-word names cleanly', () => {
  assert.equal(shortPersonName('Ana Ruiz'), 'Ana Ruiz');
  assert.equal(shortPersonName('Francisco Javier Martínez de la Rosa'), 'Francisco Javier');
});
