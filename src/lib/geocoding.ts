import municipalities from './municipios.json' with { type: 'json' };

export type GeoPoint = {
  lat: number;
  lng: number;
  label?: string;
  approx?: boolean;
};

const STORAGE_KEY = 'linaje:geocode:v3';
const MIN_REQUEST_INTERVAL_MS = 1100;

const FACILITY_PREFIX = /^(?:columbario|fosa|nicho|pante[oó]n|sepultura|tumba|fila|n[uú]mero|n[º°]\.?|cementerio|hospital|cl[ií]nica|sanatorio|maternidad|registro\s+civil|juzgado|ayuntamiento|iglesia|parroquia|catedral|bas[ií]lica|ermita|capilla|convento|monasterio|calle|c\/|carrer|avenida|av\.|avda\.|plaza|pl\.|paseo|camino|carretera|partida|casa|domicilio|barrio|grupo|bloque|portal|piso)\b/i;

const memoryCache = new Map<string, GeoPoint | null>();
let storageLoaded = false;
let lastNetworkCall = 0;

function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function loadStorage() {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, GeoPoint>;
    if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(parsed)) {
        if (value && typeof value.lat === 'number' && typeof value.lng === 'number') {
          memoryCache.set(key, value);
        }
      }
    }
  } catch {
    // Ignore storage errors (private mode, quota, etc.)
  }
}

function saveStorage() {
  try {
    const serialized: Record<string, GeoPoint> = {};
    for (const [key, value] of memoryCache.entries()) {
      if (value) serialized[key] = value;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serialized));
    if (STORAGE_KEY !== 'linaje:geocode:v2') localStorage.removeItem('linaje:geocode:v2');
  } catch {
    // Ignore storage errors
  }
}

function normalizedName(value: string) {
  return normalizeKey(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'");
}

type Municipality = GeoPoint & { province: string };
const towns = new Map<string, Municipality[]>();
const provinces = new Map<string, string>();
let municipalitiesIndexed = false;

function aliases(name: string) {
  return new Set([name, ...name.split('/')].map(normalizedName));
}

function ensureMunicipalitiesIndex() {
  if (municipalitiesIndexed) return;
  municipalitiesIndexed = true;
  for (const [province, rows] of Object.entries(municipalities)) {
    for (const alias of aliases(province)) provinces.set(alias, province);
    if (province === 'Illes Balears') provinces.set('islas baleares', province);
    for (const [name, lat, lng] of rows as [string, number, number][]) {
      const point = { lat, lng, province, label: name, approx: true };
      const names = aliases(name);
      if (name === 'Benissa') names.add('benisa');
      if (name === 'Calp') names.add('calpe');
      if (name === 'Eivissa') names.add('ibiza');
      for (const alias of names) {
        const matches = towns.get(alias) ?? [];
        matches.push(point);
        towns.set(alias, matches);
      }
    }
  }
}

function spanishTown(parts: string[]): GeoPoint | undefined {
  const names = parts.map(normalizedName);
  const spain = /^(espana|espanya|spain|esp)$/.test(names.at(-1) ?? '');
  if (spain) names.pop();
  if (!names.length) return;

  // A province may itself be a municipality. Never promote it to the
  // requested town when there is a more specific, unrecognized place.
  const provinceIndex = names.findIndex((name, i) => i > 0 && provinces.has(name));
  if (provinceIndex < 0 && !spain) return;
  const province = provinceIndex >= 0 ? provinces.get(names[provinceIndex]) : undefined;
  const townIndex = province ? provinceIndex - 1 : 0;
  let name = names[townIndex];
  if (province === 'Alicante/Alacant' && name === 'venisa') name = 'benissa';
  const matches = towns.get(name)?.filter(town => !province || town.province === province);
  return matches?.length === 1 ? matches[0] : undefined;
}

function placeParts(place: string) {
  ensureMunicipalitiesIndex();
  const parts = place.replace(/\s*\(([^()]+)\)(?=\s*(?:,|$))/g,
    (original, region: string) => provinces.has(normalizedName(region)) ? ', ' + region : original)
    .split(',').map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean);
  // Some records put the municipality inside the venue, followed directly
  // by its province. Keep it before removing addresses or facility names.
  while (parts.length) {
    const venue = parts[0].match(/^(?:registro civil|hospital|cementerio|reformatorio de adultos) de (.+)$/i);
    if (venue && towns.has(normalizedName(venue[1]))) {
      const next = normalizedName(parts[1] ?? '');
      if (parts.length <= 3 && (provinces.has(next) || /^(espana|espanya|spain|esp)$/.test(next))) {
        parts[0] = venue[1];
        break;
      }
    }
    if (parts.length <= 2) break;
    if (/^\d+[a-z]?$/i.test(parts[1]) && parts.length >= 4) {
      parts.splice(0, 2);
    } else if (FACILITY_PREFIX.test(parts[0]) || /^(?:osario|residencia)\b/i.test(parts[0])) {
      parts.shift();
    } else {
      break;
    }
  }
  return parts;
}

export function getCachedPlace(place: string): GeoPoint | null | undefined {
  loadStorage();
  const parts = placeParts(place);
  return spanishTown(parts) ?? memoryCache.get(normalizeKey(parts.join(', ')));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function queryNominatim(query: string, signal?: AbortSignal): Promise<GeoPoint | null> {
  const now = Date.now();
  const wait = lastNetworkCall + MIN_REQUEST_INTERVAL_MS - now;
  if (wait > 0) await sleep(wait, signal);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  lastNetworkCall = Date.now();

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '5');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'es');
  url.searchParams.set('q', query);

  const response = await fetch(url.toString(), {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Error del servicio de mapas (${response.status}).`);
  }
  const results = (await response.json()) as Array<{
    lat: string; lon: string; name?: string; display_name?: string; address?: Record<string, string>;
  }>;
  const requested = normalizedName(query.split(',')[0]);
  for (const result of results) {
    const address = result.address ?? {};
    const names = [result.name, address.city, address.town, address.village, address.municipality,
      address.hamlet, address.suburb, address.locality, address.road];
    if (!names.some(name => name && aliases(name).has(requested))) continue;
    const lat = Number(result.lat);
    const lng = Number(result.lon);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng, label: result.display_name };
  }
  return null;
}

export async function geocodePlace(place: string, signal?: AbortSignal): Promise<GeoPoint | null> {
  loadStorage();
  const parts = placeParts(place);
  const query = parts.join(', ');
  const key = normalizeKey(query);
  const cached = spanishTown(parts) ?? memoryCache.get(key);
  if (cached !== undefined) return cached;
  if (!query) return null;
  const found = await queryNominatim(query, signal);
  memoryCache.set(key, found);
  if (found) saveStorage();
  return found;
}
