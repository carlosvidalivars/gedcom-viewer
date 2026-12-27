import L from 'leaflet';
import { MaplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { filterByDate } from '@openhistoricalmap/maplibre-gl-dates';
import { setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { vintageStyle } from './vintage-style';

setWorkerUrl(workerUrl);

const woodblock = 'https://www.openhistoricalmap.org/map-styles/woodblock/woodblock.json';

// A seamless weave rendered under the geographic features, in map coordinates.
function paper() {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 1931;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
      const grain = (seed / 2 ** 32 - 0.5) * 12;
      const weave = ((x % 4 === 0 ? 1 : 0) + (y % 4 === 0 ? 1 : 0)) * 3;
      const tone = Math.round(grain - weave + 2 * Math.sin((x + y) * Math.PI / 32));
      pixels.set([244 + tone, 234 + tone, 210 + tone, 255], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data: pixels };
}

class AtlasLayer extends MaplibreGL {
  // The bridge defers resize by one frame, which can run after removal when
  // switching layers or closing the dialog. Leaflet already handles zoomend.
  _transitionEnd() {
    const { x, y } = this.getSize();
    const { style } = this.getContainer();
    style.width = `${x}px`;
    style.height = `${y}px`;
    this.getMaplibreMap()?.resize();
  }

  onRemove(map: L.Map) {
    // Leaflet registers the layer even if WebGL construction failed.
    if (this.getMaplibreMap()) super.onRemove(map);
    else this.getContainer()?.remove();
    return this;
  }
}

export function vectorMap(
  map: L.Map, historical: boolean, initialYear: number,
  getMarkers: () => L.LatLng[], fallback: () => void,
) {
  const layer = new AtlasLayer({
    style: historical ? woodblock : vintageStyle(),
    interactive: false,
    attributionControl: false,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    fadeDuration: 0,
  });
  const credit = historical
    ? '<a href="https://www.openhistoricalmap.org/copyright">OpenHistoricalMap</a>'
    : '<a href="https://openfreemap.org/">OpenFreeMap</a> · © <a href="https://openmaptiles.org/">OpenMapTiles</a>';
  try {
    layer.addTo(map);
  } catch (error) {
    layer.remove();
    throw error;
  }
  map.attributionControl.addAttribution(credit);
  const gl = layer.getMaplibreMap();
  let active = true;
  let ready = false;
  let year = initialYear;
  let receivedTile = false;
  let timer: ReturnType<typeof setTimeout>;
  function fail() {
    if (active) fallback();
  }
  function applyDate() {
    if (historical && ready) filterByDate(gl, String(year));
  }
  // Leaflet draws the pins above the canvas. Reserve their footprint in the
  // local symbol placement pass so that labels can move out of their way.
  function markerData(): GeoJSON.FeatureCollection<GeoJSON.Point> {
    return {
      type: 'FeatureCollection',
      features: getMarkers().map(({ lat, lng }) => ({
        type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lng, lat] },
      })),
    };
  }
  gl.once('styledata', () => {
    ready = true;
    if (!historical) gl.addImage('linaje-paper', paper());
    applyDate();
    gl.addImage('pin-space', { width: 44, height: 44, data: new Uint8Array(44 * 44 * 4) });
    gl.addSource('markers', { type: 'geojson', data: markerData() });
    gl.addLayer({
      id: 'pin-space', type: 'symbol', source: 'markers',
      layout: { 'icon-image': 'pin-space', 'icon-allow-overlap': true },
    });
  });
  // Only successful tile data confirms that the background is available.
  // A missing font or a single failed tile must not replace the entire map.
  function watch() {
    receivedTile = false;
    clearTimeout(timer);
    timer = setTimeout(fail, 12000);
  }
  watch();
  gl.on('sourcedata', event => {
    if (event.sourceId !== 'markers' && event.tile?.state === 'loaded') {
      receivedTile = true;
      clearTimeout(timer);
    }
  });
  gl.on('error', event => {
    if (event.error?.name === 'AbortError') return;
    if (!ready) queueMicrotask(fail);
    else if (receivedTile && 'tile' in event && !gl.areTilesLoaded()) watch();
  });
  gl.on('webglcontextlost', () => queueMicrotask(fail));
  return {
    refreshLabels() {
      if (ready) gl.getSource<GeoJSONSource>('markers')?.setData(markerData());
    },
    setYear(value: number) {
      if (value === year) return;
      year = value;
      applyDate();
    },
    remove() {
      active = false;
      clearTimeout(timer);
      map.attributionControl.removeAttribution(credit);
      layer.remove();
    },
  };
}
