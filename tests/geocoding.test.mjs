import assert from 'node:assert/strict';
import test from 'node:test';
import { geocodePlace, getCachedPlace } from '../src/lib/geocoding.ts';

test('municipios alicantinos conservan marcadores distintos aunque se haya consultado la capital', async () => {
  const places = ['Alicante', 'Aspe', 'Monóvar', 'La Romana', 'Benissa'];
  const points = places.map(name => getCachedPlace(name + ', Alicante, Comunidad Valenciana, España'));
  assert.equal(new Set(points.map(p => p.lat.toFixed(3) + ',' + p.lng.toFixed(3))).size, 5);
  assert.equal(getCachedPlace('Alicante, España'), points[0]);
  assert.equal(await geocodePlace('Parroquia, Aspe, Alicante'), points[1]);
  assert.equal(getCachedPlace('Monòver, Alacant, España'), points[2]);
  assert.equal(getCachedPlace('Monóvar (Alicante)'), points[2]);
  assert.equal(getCachedPlace('Monovar, Alicante, Spain'), points[2]);
  assert.equal(getCachedPlace('La Romana, España'), points[3]);
  assert.equal(getCachedPlace('Venisa, Alicante, España'), points[4]);
  assert.equal(getCachedPlace('Benisa, Alicante'), points[4]);
  assert.equal(getCachedPlace('La Romana, República Dominicana'), undefined);
});

test('una respuesta de la capital nunca sustituye a un pueblo desconocido', async t => {
  const queries = [];
  t.mock.method(globalThis, 'fetch', async url => {
    queries.push(new URL(url).searchParams.get('q'));
    return Response.json([{ name: 'Alicante', lat: '38.34', lon: '-0.48', address: { city: 'Alicante' } }]);
  });
  const place = 'Pueblo desconocido, Alicante, España';
  assert.equal(getCachedPlace(place), undefined);
  assert.equal(await geocodePlace(place), null);
  assert.deepEqual(queries, [place]);
  assert.equal(getCachedPlace(place), null);
  assert.equal(getCachedPlace('Aspe, Alicante, España').label, 'Aspe');
});

test('persiste los lugares no encontrados con caducidad de 7 días y admite el formato anterior', async t => {
  const store = new Map();
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)); },
      removeItem: key => { store.delete(key); },
    },
  });
  t.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
  });

  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const queries = [];
  t.mock.method(globalThis, 'fetch', async url => {
    queries.push(new URL(url).searchParams.get('q'));
    return Response.json([]);
  });

  const storageKey = 'linaje:geocode:v3';
  store.set(storageKey, JSON.stringify({
    'aldea remota, francia': { lat: 45.1, lng: 1.2, label: 'Aldea remota, Francia' },
  }));

  const first = await import(`../src/lib/geocoding.ts?miss-first=${Math.random()}`);
  assert.equal(first.getCachedPlace('Aldea Remota, Francia').lat, 45.1);

  const place = 'Pueblo inexistente, Alicante, España';
  assert.equal(first.getCachedPlace(place), undefined);
  assert.equal(await first.geocodePlace(place), null);
  assert.equal(queries.length, 1);
  const stored = JSON.parse(store.get(storageKey));
  const missKey = Object.keys(stored).find(key => key.includes('pueblo inexistente'));
  assert.ok(missKey);
  assert.equal(stored[missKey].missing, true);
  assert.equal(stored[missKey].ts, now);
  assert.equal(stored['aldea remota, francia'].lat, 45.1);
  assert.equal(await first.geocodePlace(place), null);
  assert.equal(queries.length, 1);

  const fresh = await import(`../src/lib/geocoding.ts?miss-fresh=${Math.random()}`);
  assert.equal(fresh.getCachedPlace(place), null);
  assert.equal(await fresh.geocodePlace(place), null);
  assert.equal(queries.length, 1);

  now += 7 * 24 * 60 * 60 * 1000 + 1;
  const expired = await import(`../src/lib/geocoding.ts?miss-expired=${Math.random()}`);
  assert.equal(expired.getCachedPlace(place), undefined);
  assert.equal(await expired.geocodePlace(place), null);
  assert.equal(queries.length, 2);
});

test('el municipio incluido en la sede se conserva al quitar el tipo de establecimiento', () => {
  for (const [place, town] of [
    ['Registro Civil de Pinoso, Alicante, España', 'Pinoso, Alicante, España'],
    ["Hospital de Sant Joan d'Alacant, Alicante, España", "Sant Joan d'Alacant, Alicante, España"],
    ['Registro Civil de Alicante, España', 'Alicante, España'],
    ['Calle de Aspe, 12, Alicante, España', 'Alicante, España'],
    ['Calle Mayor, 12, Aspe, Alicante, España', 'Aspe, Alicante, España'],
    ['Calpe, Alicante, España', 'Calp, Alicante, España'],
    ['Ibiza, Islas Baleares, España', 'Eivissa, Illes Balears, España'],
  ]) {
    const expected = getCachedPlace(town);
    assert.ok(expected);
    assert.equal(getCachedPlace(place), expected, place);
  }
  assert.equal(getCachedPlace('Monóvar y Alicante, España'), undefined);
});
