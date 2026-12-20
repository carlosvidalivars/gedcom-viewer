import assert from 'node:assert/strict';
import test from 'node:test';
import { describeKinship } from '../src/lib/kinship.ts';
import { lifespanAge } from '../src/lib/format.ts';

function step(id, name, relation, sex) {
  return { id, name, relation, ...(sex ? { sex } : {}) };
}

test('describeKinship resuelve parentescos directos con línea paterna/materna', () => {
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I2@', 'Julián', 'Progenitor/a', 'M'),
  ]), 'Padre');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I2@', 'Julián', 'Progenitor/a', 'M'),
    step('@I3@', 'Arturo', 'Progenitor/a', 'M'),
  ]), 'Abuelo paterno');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I2@', 'Inés', 'Progenitor/a', 'F'),
    step('@I3@', 'Teresa', 'Progenitor/a', 'F'),
    step('@I4@', 'Carmen', 'Progenitor/a', 'F'),
  ]), 'Bisabuela materna');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I6@', 'Mateo', 'Hijo/a', 'M'),
    step('@I13@', 'Vera', 'Hijo/a', 'F'),
  ]), 'Nieta');
});

test('describeKinship resuelve parentescos colaterales y por afinidad en español', () => {
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I5@', 'Lucía', 'Hermano/a', 'F'),
  ]), 'Hermana');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I4@', 'Julián', 'Progenitor/a', 'M'),
    step('@I20@', 'Carlos', 'Hermano/a', 'M'),
  ]), 'Tío');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I4@', 'Julián', 'Progenitor/a', 'M'),
    step('@I20@', 'Carlos', 'Hermano/a', 'M'),
    step('@I21@', 'Sofía', 'Hijo/a', 'F'),
  ]), 'Prima hermana');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I2@', 'Gabriel', 'Pareja', 'M'),
    step('@I30@', 'Rosa', 'Progenitor/a', 'F'),
  ]), 'Suegra');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I7@', 'Clara', 'Hijo/a', 'F'),
    step('@I12@', 'Tomás', 'Pareja', 'M'),
  ]), 'Yerno');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I2@', 'Gabriel', 'Pareja', 'M'),
    step('@I31@', 'Ana', 'Hermano/a', 'F'),
    step('@I32@', 'Luis', 'Pareja', 'M'),
  ]), 'Concuñado');
  assert.equal(describeKinship([
    step('@I1@', 'Elena', 'Inicio', 'F'),
    step('@I7@', 'Clara', 'Hijo/a', 'F'),
    step('@I12@', 'Tomás', 'Pareja', 'M'),
    step('@I40@', 'Pedro', 'Progenitor/a', 'M'),
  ]), 'Consuegro');
});

test('lifespanAge calcula años exactos y aproximados sin resultados imposibles', () => {
  assert.equal(lifespanAge('12 MAY 1958', '10 MAY 2020'), '61 años');
  assert.equal(lifespanAge('12 MAY 1958', '15 MAY 2020'), '62 años');
  assert.equal(lifespanAge('1904', '1980'), '≈ 76 años');
  assert.equal(lifespanAge('ABT 1933', '2018'), '≈ 85 años');
  assert.equal(lifespanAge('2000', '1990'), '');
  assert.equal(lifespanAge('', '2020'), '');
});
