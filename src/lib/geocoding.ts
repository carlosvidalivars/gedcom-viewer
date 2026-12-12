export type GeoPoint = {
  lat: number;
  lng: number;
  label?: string;
  approx?: boolean;
};

const STORAGE_KEY = 'linaje:geocode:v1';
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
  } catch {
    // Ignore storage errors
  }
}

/**
 * Builds ordered geocoding query candidates for a GEDCOM PLAC string.
 * Strips leading facility/address/cemetery segments when broader locality parts exist,
 * and progressively falls back to broader comma-separated regions.
 */
export function placeCandidates(place: string): string[] {
  const parts = place
    .split(',')
    .map(part => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  if (!parts.length) return [];

  let start = 0;
  while (parts.length - start > 2 && FACILITY_PREFIX.test(parts[start])) {
    start++;
  }

  const candidates: string[] = [];
  for (let i = start; i < parts.length; i++) {
    const candidate = parts.slice(i).join(', ');
    if (candidate && !candidates.includes(candidate)) {
      candidates.push(candidate);
    }
    // Don't fall back to a single bare country if we already had 2+ parts
    if (parts.length - i === 2) break;
  }
  if (!candidates.length) {
    candidates.push(parts.join(', '));
  }
  return candidates;
}

export function getCachedPlace(place: string): GeoPoint | null | undefined {
  loadStorage();
  const fullKey = normalizeKey(place);
  if (memoryCache.has(fullKey)) return memoryCache.get(fullKey);
  for (const candidate of placeCandidates(place)) {
    const key = normalizeKey(candidate);
    const hit = memoryCache.get(key);
    if (hit) return hit;
  }
  return undefined;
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
  url.searchParams.set('limit', '1');
  url.searchParams.set('accept-language', 'es');
  url.searchParams.set('q', query);

  const response = await fetch(url.toString(), {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Error del servicio de mapas (${response.status}).`);
  }
  const results = (await response.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
  const first = results[0];
  if (!first?.lat || !first?.lon) return null;
  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, label: first.display_name };
}

export async function geocodePlace(place: string, signal?: AbortSignal): Promise<GeoPoint | null> {
  loadStorage();
  const fullKey = normalizeKey(place);
  if (memoryCache.has(fullKey)) return memoryCache.get(fullKey) ?? null;

  const candidates = placeCandidates(place);
  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const candidate = candidates[i];
    const key = normalizeKey(candidate);
    if (memoryCache.has(key)) {
      const cached = memoryCache.get(key);
      if (cached) {
        const result: GeoPoint = i > 0 ? { ...cached, approx: true } : cached;
        memoryCache.set(fullKey, result);
        saveStorage();
        return result;
      }
      continue;
    }

    const found = await queryNominatim(candidate, signal);
    memoryCache.set(key, found);
    if (found) {
      const result: GeoPoint = i > 0 ? { ...found, approx: true } : found;
      memoryCache.set(fullKey, result);
      saveStorage();
      return result;
    }
  }

  memoryCache.set(fullKey, null);
  return null;
}
