import L from 'leaflet';

// IGN GetCapabilities advertises [-19, 27, 5, 44] in longitude/latitude.
// PNG WMS responses preserve transparency outside the scanned sheets. The
// WMTS equivalent serves JPEG, which would hide the worldwide base map.
const extent = L.latLngBounds([27, -19], [44, 5]);
const minimumZoom = 9;
const regions = [
  L.latLngBounds([35.8, -9.5], [43.85, 3.4]),
  L.latLngBounds([38.5, 1.1], [40.2, 4.4]),
  L.latLngBounds([27.5, -18.3], [29.5, -13.3]),
];

/** First printed MTN50 editions, 1875–1968. No API key is required. */
export function archiveLayer(): L.TileLayer.WMS {
  return L.tileLayer.wms('https://www.ign.es/wms/primera-edicion-mtn', {
    layers: 'MTN50',
    styles: 'default',
    format: 'image/png',
    transparent: true,
    version: '1.1.1',
    bounds: extent,
    minZoom: minimumZoom,
    maxNativeZoom: 17,
    maxZoom: 19,
    updateWhenIdle: true,
    keepBuffer: 1,
    attribution: '<a href="https://www.ign.es/">IGN</a> · MTN50 1875–1968 '
      + '(<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)',
  });
}

/** A regional hint, not a guarantee of sheet coverage at every coordinate. */
export function archiveAvailable(map: L.Map): boolean {
  return map.getZoom() >= minimumZoom
    && regions.some(region => map.getBounds().intersects(region));
}
