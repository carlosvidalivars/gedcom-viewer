import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildYearHistogram,
  extractGedcomYear,
  isYearVisible,
  resolveEntryYear,
} from '../src/lib/map-timeline.ts';

test('extractGedcomYear extrae años válidos con calificadores y rangos', () => {
  assert.equal(extractGedcomYear('12 MAY 1958'), 1958);
  assert.equal(extractGedcomYear('ABT 1933'), 1933);
  assert.equal(extractGedcomYear('BET 1898 AND 1904'), 1898);
  assert.equal(extractGedcomYear('FROM 1840 TO 1850'), 1840);
  assert.equal(extractGedcomYear('BEF 1780'), 1780);
  assert.equal(extractGedcomYear('@#DGREGORIAN@ 2 JAN 1900'), 1900);
  assert.equal(extractGedcomYear('@#DHEBREW@ 5530'), null);
  assert.equal(extractGedcomYear(''), null);
});

test('extractGedcomYear reconoce años antes de Cristo al final o con espacio', () => {
  assert.equal(extractGedcomYear('500 B.C.'), -499);
  assert.equal(extractGedcomYear('44 BC'), -43);
  assert.equal(extractGedcomYear('120 a.C.'), -119);
  assert.equal(extractGedcomYear('75 A.C.'), -74);
  assert.equal(extractGedcomYear('90 AC'), -89);
  assert.equal(extractGedcomYear('250 BCE'), -249);
  assert.equal(extractGedcomYear('BET 500 B.C. AND 400 B.C.'), -499);
});

test('resolveEntryYear prioriza fecha del evento y cae a nacimiento o defunción', () => {
  assert.equal(resolveEntryYear('1955', '1929', '2009'), 1955);
  assert.equal(resolveEntryYear('', 'ABT 1933', '2018'), 1933);
  assert.equal(resolveEntryYear('', '', '1980'), 1980);
  assert.equal(resolveEntryYear('', '', ''), null);
});

test('isYearVisible filtra en modo acumulado y en ventana generacional (±25 años)', () => {
  assert.equal(isYearVisible(1880, 1900, 'cumulative'), true);
  assert.equal(isYearVisible(1900, 1900, 'cumulative'), true);
  assert.equal(isYearVisible(1901, 1900, 'cumulative'), false);

  assert.equal(isYearVisible(1874, 1900, 'window'), false);
  assert.equal(isYearVisible(1875, 1900, 'window'), true);
  assert.equal(isYearVisible(1925, 1900, 'window'), true);
  assert.equal(isYearVisible(1926, 1900, 'window'), false);

  assert.equal(isYearVisible(null, 1900, 'cumulative', false), false);
  assert.equal(isYearVisible(null, 1900, 'cumulative', true), true);
});

test('buildYearHistogram agrupa densidad temporal correctamente', () => {
  const bins = buildYearHistogram([1800, 1805, 1810, 1900, 1900, 1900], 1800, 1900, 4);
  assert.equal(bins.length, 4);
  assert.equal(bins[0].count, 3);
  assert.equal(bins[3].count, 3);
  assert.equal(bins[0].heightPct, 100);
  assert.equal(bins[1].count, 0);
  assert.equal(bins[1].heightPct, 0);
});
