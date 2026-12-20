import L from 'leaflet';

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
// Loaded lazily only when OpenStreetMap tiles are unavailable.
function basicMap(map: L.Map) {
  let active = true;
  let layer: L.LayerGroup | undefined;
  let onMoveEnd: (() => void) | undefined;

  void loadNaturalEarth().then(({ land, cities }) => {
    if (!active) return;
    layer = L.layerGroup([], { attribution: 'Natural Earth' }).addTo(map);
    L.polygon(land, {
      color: '#91aa98', weight: 1, fillColor: '#f5f2e7', fillOpacity: 1, interactive: false,
    }).addTo(layer);
    const labels = L.layerGroup().addTo(layer);
    onMoveEnd = () => {
      labels.clearLayers();
      const bounds = map.getBounds();
      const zoom = map.getZoom();
      const taken: L.Point[] = [];
      for (const [lat, lng, name, minZoom] of cities) {
        if (minZoom > zoom || !bounds.contains([lat, lng])) continue;
        const point = map.latLngToContainerPoint([lat, lng]);
        if (taken.some(p => Math.abs(p.x - point.x) < 100 && Math.abs(p.y - point.y) < 24)) continue;
        taken.push(point);
        const text = document.createElement('span');
        text.textContent = name;
        const icon = L.divIcon({ className: 'map-city', html: text, iconSize: [100, 20] });
        L.marker([lat, lng], { icon, pane: 'overlayPane', interactive: false, keyboard: false }).addTo(labels);
      }
    };
    onMoveEnd();
    map.on('moveend', onMoveEnd);
  }).catch(() => {});

  return () => {
    active = false;
    if (onMoveEnd) map.off('moveend', onMoveEnd);
    layer?.remove();
  };
}

export function mapBackground(map: L.Map, onFallback: (active: boolean) => void) {
  // Cached geocoding results can also come from OpenStreetMap.
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    updateWhenIdle: true,
  });
  let timer: ReturnType<typeof setTimeout>;
  let removeBasic: (() => void) | undefined;
  let failures = 0;
  let loaded = 0;

  function fallback() {
    if (!map.hasLayer(tiles)) return;
    clearTimeout(timer);
    map.stop();
    tiles.remove();
    onFallback(true);
    map.setMaxZoom(6);
    removeBasic = basicMap(map);
  }

  tiles.on('loading', () => {
    failures = loaded = 0;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!loaded) fallback(); }, 8000);
  });
  tiles.on('tileload', () => { loaded++; });
  tiles.on('tileerror', () => { failures++; });
  tiles.on('load', () => {
    clearTimeout(timer);
    // Leaflet still reads the map after dispatching load. Detach after it returns.
    if (failures && !loaded) queueMicrotask(fallback);
  });

  function retry() {
    removeBasic?.();
    removeBasic = undefined;
    onFallback(false);
    map.setMaxZoom(19);
    tiles.addTo(map);
  }
  retry();
  return {
    retry,
    destroy() {
      clearTimeout(timer);
      removeBasic?.();
      tiles.off();
      tiles.remove();
    },
  };
}
