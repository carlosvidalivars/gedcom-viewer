import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShareUrl,
  filterAndSortDirectory,
  formatDeepLink,
  parseDeepLink,
  pushNavigation,
  stepNavigation,
} from '../src/lib/deep-link.ts';

test('formatDeepLink y parseDeepLink codifican, omiten valores por defecto y restauran el estado', () => {
  assert.equal(formatDeepLink({ person: '@I7@', focus: '@I7@', mode: 'relatives', depth: 0, siblings: false, hybrid: false }), '#person=@I7@');
  assert.deepEqual(parseDeepLink('#person=@I7@'), { person: '@I7@', focus: '@I7@' });

  const fullHash = formatDeepLink({
    person: '@I7@',
    focus: '@I1@',
    mode: 'ancestors',
    depth: 4,
    siblings: true, // ignored outside relatives mode
    hybrid: true,
  });
  assert.equal(fullHash, '#person=@I7@&focus=@I1@&mode=ancestors&depth=4&hybrid=1');
  assert.deepEqual(parseDeepLink(fullHash), {
    person: '@I7@',
    focus: '@I1@',
    mode: 'ancestors',
    depth: 4,
    hybrid: true,
  });

  // Decodes URL-encoded @ and tolerates focus-only links
  assert.deepEqual(parseDeepLink('#focus=%40I12%40&mode=relatives&siblings=1'), {
    person: '@I12@',
    focus: '@I12@',
    mode: 'relatives',
    siblings: true,
  });

  // Ignores empty or invalid fragments safely
  assert.equal(parseDeepLink(''), undefined);
  assert.equal(parseDeepLink('#'), undefined);
  assert.equal(parseDeepLink('#mode=invalid&depth=-3'), undefined);
});

test('buildShareUrl sustituye solo el fragmento de la URL actual', () => {
  assert.equal(
    buildShareUrl('https://example.org/linaje/?demo=1#person=@I1@', { person: '@I9@', focus: '@I1@', hybrid: true }),
    'https://example.org/linaje/?demo=1#person=@I9@&focus=@I1@&hybrid=1',
  );
});

test('pushNavigation y stepNavigation gestionan historial atrás/adelante con selección y foco', () => {
  let state = pushNavigation([], -1, { selection: '@I1@', focus: '@I1@' });
  assert.equal(state.index, 0);
  // Consecutive identical entry is ignored
  state = pushNavigation(state.history, state.index, { selection: '@I1@', focus: '@I1@' });
  assert.equal(state.history.length, 1);

  state = pushNavigation(state.history, state.index, { selection: '@I3@', focus: '@I1@' });
  state = pushNavigation(state.history, state.index, { selection: '@I3@', focus: '@I3@' });
  assert.equal(state.history.length, 3);
  assert.equal(state.index, 2);

  const back1 = stepNavigation(state.history, state.index, -1);
  assert.deepEqual(back1, { index: 1, entry: { selection: '@I3@', focus: '@I1@' } });

  const back2 = stepNavigation(state.history, back1.index, -1);
  assert.deepEqual(back2, { index: 0, entry: { selection: '@I1@', focus: '@I1@' } });

  // Out-of-bounds step returns undefined entry without changing index
  assert.deepEqual(stepNavigation(state.history, back2.index, -1), { index: 0, entry: undefined });

  const fwd = stepNavigation(state.history, back2.index, 1);
  assert.deepEqual(fwd, { index: 1, entry: { selection: '@I3@', focus: '@I1@' } });

  // Pushing from middle truncates forward branch
  const branched = pushNavigation(state.history, fwd.index, { selection: '@I9@', focus: '@I1@' });
  assert.equal(branched.history.length, 3);
  assert.deepEqual(branched.history[2], { selection: '@I9@', focus: '@I1@' });
});

test('filterAndSortDirectory filtra sin tildes por grupo o persona y ordena por frecuencia o A–Z', () => {
  const entries = [
    {
      label: 'Vidal',
      normalized: 'vidal',
      count: 3,
      people: [{ id: '@I1@', name: 'Inés Vidal', nicknames: ['La Tía Nena'], alternateNames: ['Inés de Vidal'] }],
    },
    {
      label: 'Álvarez',
      normalized: 'alvarez',
      count: 1,
      people: [{ id: '@I2@', name: 'José Álvarez' }],
    },
    {
      label: 'Benissa',
      normalized: 'benissa',
      count: 5,
      people: [{ id: '@I3@', name: 'Sofía Martí' }],
    },
  ];

  assert.deepEqual(
    filterAndSortDirectory(entries, '', 'frequency').map(e => e.label),
    ['Benissa', 'Vidal', 'Álvarez'],
  );
  assert.deepEqual(
    filterAndSortDirectory(entries, '', 'alpha').map(e => e.label),
    ['Álvarez', 'Benissa', 'Vidal'],
  );
  // Accent-insensitive label match
  assert.deepEqual(
    filterAndSortDirectory(entries, 'alvarez', 'frequency').map(e => e.label),
    ['Álvarez'],
  );
  // Accent-insensitive person-name match inside an entry
  assert.deepEqual(
    filterAndSortDirectory(entries, 'sofia marti', 'frequency').map(e => e.label),
    ['Benissa'],
  );
  // Nickname and alternate name matches without accents
  assert.deepEqual(
    filterAndSortDirectory(entries, 'tia nena', 'frequency').map(e => e.label),
    ['Vidal'],
  );
  assert.deepEqual(
    filterAndSortDirectory(entries, 'ines de vidal', 'frequency').map(e => e.label),
    ['Vidal'],
  );
});
