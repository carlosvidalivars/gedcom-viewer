import L from 'leaflet';
import raw from './natural-earth.json?raw';

// Public-domain Natural Earth polygons (110m Admin 0) and cities (50m
// Populated Places Simple), in Leaflet latitude/longitude order.
function basicMap(map: L.Map) {
  const { land, cities } = JSON.parse(raw) as {
    land: L.LatLngTuple[][][];
    cities: [number, number, string, number][];
  };
  const layer = L.layerGroup([], { attribution: 'Natural Earth' }).addTo(map);
  L.polygon(land, {
    color: '#91aa98', weight: 1, fillColor: '#f5f2e7', fillOpacity: 1, interactive: false,
  }).addTo(layer);
  const labels = L.layerGroup().addTo(layer);
  function labelCities() {
    labels.clearLayers();
    const bounds = map.getBounds();
    const taken: L.Point[] = [];
    for (const [lat, lng, name, minZoom] of cities) {
      if (minZoom > map.getZoom() || !bounds.contains([lat, lng])) continue;
      const point = map.latLngToContainerPoint([lat, lng]);
      if (taken.some(p => Math.abs(p.x - point.x) < 100 && Math.abs(p.y - point.y) < 24)) continue;
      taken.push(point);
      const text = document.createElement('span');
      text.textContent = name;
      const icon = L.divIcon({ className: 'map-city', html: text, iconSize: [100, 20] });
      L.marker([lat, lng], { icon, pane: 'overlayPane', interactive: false, keyboard: false }).addTo(labels);
    }
  }
  labelCities();
  map.on('moveend', labelCities);
  return () => {
    map.off('moveend', labelCities);
    layer.remove();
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
