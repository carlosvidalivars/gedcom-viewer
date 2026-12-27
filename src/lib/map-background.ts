import L from 'leaflet';
import { archiveAvailable, archiveLayer } from './archive-map';
import { vectorMap } from './vector-map';

type NaturalEarthData = {
  land: L.LatLngTuple[][][];
  cities: [number, number, string, number][];
};

let cachedNaturalEarth: Promise<NaturalEarthData> | undefined;
function loadNaturalEarth(): Promise<NaturalEarthData> {
  if (!cachedNaturalEarth) {
    cachedNaturalEarth = import('./natural-earth.json?raw').then(
      mod => JSON.parse(mod.default) as NaturalEarthData,
    );
  }
  return cachedNaturalEarth;
}

// Public-domain Natural Earth polygons (110m Admin 0) and cities (50m
// Populated Places Simple), in Leaflet latitude/longitude order.
// Loaded lazily only when online tiles are unavailable.
function basicMap(map: L.Map, getMarkers: () => L.LatLng[]) {
  let active = true;
  let layer: L.LayerGroup | undefined;
  let onMoveEnd: (() => void) | undefined;

  void loadNaturalEarth().then(({ land, cities }) => {
    if (!active) return;
    layer = L.layerGroup([], { attribution: 'Natural Earth' }).addTo(map);
    L.polygon(land, {
      color: '#a18c6a', weight: 1, fillColor: '#f4ecd6', fillOpacity: 1, interactive: false,
    }).addTo(layer);
    // Leaflet gives each marker a z-index based on its vertical position.
    // Keep northern labels above the land polygons, even after panning.
    const pane = map.getPane('cities') ?? map.createPane('cities');
    pane.style.zIndex = '450';
    pane.style.pointerEvents = 'none';
    const labels = L.layerGroup().addTo(layer);
    onMoveEnd = () => {
      labels.clearLayers();
      const bounds = map.getBounds();
      const zoom = map.getZoom();
      const pins = getMarkers().map(position => map.latLngToContainerPoint(position));
      const size = map.getSize();
      const taken: { x: number; y: number; halfWidth: number }[] = [];
      for (const [lat, lng, name, minZoom] of cities) {
        if (minZoom > zoom || !bounds.contains([lat, lng])) continue;
        const point = map.latLngToContainerPoint([lat, lng]);
        // 14px labels average roughly 8.5px per character; include a small gap.
        const halfWidth = (name.length * 8.5) / 2 + 4;
        // Keep a city name near its coordinates even when a pin covers them.
        if (point.y < 55 || point.y > size.y - 28 || point.x < halfWidth || point.x > size.x - halfWidth) continue;
        if (taken.some(label =>
          Math.abs(label.x - point.x) < label.halfWidth + halfWidth
          && Math.abs(label.y - point.y) < 24)) continue;
        const offset = [0, -12, 12, -24, 24, -36, 36].find(dy => {
          const y = point.y + dy;
          return y >= 55 && y <= size.y - 28
            && !pins.some(p => Math.abs(p.x - point.x) < halfWidth + 24 && Math.abs(p.y - y) < 34)
            && !taken.some(label =>
              Math.abs(label.x - point.x) < label.halfWidth + halfWidth
              && Math.abs(label.y - y) < 24);
        });
        if (offset === undefined) continue;
        taken.push({ x: point.x, y: point.y + offset, halfWidth });
        const text = document.createElement('span');
        text.textContent = name;
        text.style.top = `${offset}px`;
        const icon = L.divIcon({ className: 'map-city', html: text, iconSize: undefined });
        L.marker([lat, lng], { icon, pane: 'cities', interactive: false, keyboard: false }).addTo(labels);
      }
    };
    onMoveEnd();
    map.on('moveend', onMoveEnd);
  }).catch(() => {});

  return {
    refreshLabels: () => onMoveEnd?.(),
    remove() {
      active = false;
      if (onMoveEnd) map.off('moveend', onMoveEnd);
      layer?.remove();
    },
  };
}

export type MapSource = 'vintage' | 'historical' | 'archive';
export type MapStatus = 'ready' | 'outside' | 'missing' | 'topographic' | 'offline';

export function mapBackground(map: L.Map, onStatus: (status: MapStatus) => void, getMarkers: () => L.LatLng[]) {
  // Cached geocoding results can also come from OpenStreetMap.
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  let source: MapSource | undefined;
  let year = 1850;
  let vector: ReturnType<typeof vectorMap> | undefined;
  let basic: ReturnType<typeof basicMap> | undefined;
  let topo: L.TileLayer | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const archive = archiveLayer();
  let archiveError = false;

  function report() {
    if (basic) onStatus('offline');
    else if (source === 'archive' && !archiveAvailable(map)) onStatus('outside');
    else if (source === 'archive' && archiveError) onStatus('missing');
    else if (topo && source !== 'archive') onStatus('topographic');
    else onStatus('ready');
  }

  function updateArchive() {
    if (source === 'archive' && !basic && archiveAvailable(map)) {
      if (!map.hasLayer(archive)) {
        archiveError = false;
        archive.addTo(map);
      }
    } else {
      archive.remove();
    }
    report();
  }
  archive.on('tileerror', () => { archiveError = true; report(); });
  archive.on('tileload', () => { archiveError = false; report(); });
  map.on('moveend', updateArchive);

  function clear() {
    clearTimeout(timer);
    vector?.remove();
    vector = undefined;
    basic?.remove();
    basic = undefined;
    topo?.remove();
    topo = undefined;
    archive.remove();
  }

  function offline() {
    clear();
    map.stop();
    basic = basicMap(map, getMarkers);
    map.setMaxZoom(6);
    report();
  }

  function topographic() {
    if (!navigator.onLine) return offline();
    clear();
    const tiles = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 17, maxZoom: 19, updateWhenIdle: true,
      attribution: 'SRTM · &copy; <a href="https://opentopomap.org/">OpenTopoMap</a> '
        + '(<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA</a>)',
    });
    topo = tiles;
    let loaded = false;
    function failed() {
      if (topo === tiles && !loaded) offline();
    }
    tiles.on('loading', () => {
      loaded = false;
      clearTimeout(timer);
      timer = setTimeout(failed, 8000);
    });
    tiles.on('tileload', () => { loaded = true; });
    tiles.on('load', () => {
      clearTimeout(timer);
      queueMicrotask(failed);
    });
    tiles.addTo(map);
    updateArchive();
  }

  function start() {
    clear();
    if (!navigator.onLine) return offline();
    map.setMaxZoom(19);
    try {
      vector = vectorMap(map, source === 'historical', year, getMarkers, topographic);
    } catch {
      // Older WebViews may lack WebGL 2. Keep the raster map usable.
      return topographic();
    }
    updateArchive();
  }

  return {
    update(next: MapSource, nextYear: number) {
      year = nextYear;
      const previous = source;
      source = next;
      if (previous === next) vector?.setYear(year);
      else if (vector && previous !== 'historical' && next !== 'historical') updateArchive();
      else start();
    },
    retry: start,
    refreshLabels() {
      basic?.refreshLabels();
      vector?.refreshLabels();
    },
    destroy() {
      map.off('moveend', updateArchive);
      clear();
    },
  };
}
