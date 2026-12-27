import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

// Original Linaje cartography for the public OpenFreeMap/OpenMapTiles schema.
// A small repeating paper image named `linaje-paper` is supplied by the renderer.
export function vintageStyle(): StyleSpecification {
  const name: ExpressionSpecification = [
    'coalesce',
    ['get', 'name:es'],
    ['get', 'name'],
    ['get', 'name:latin'],
    '',
  ];
  const ink = '#655039';
  const layers: LayerSpecification[] = [
    {
      id: 'paper',
      type: 'background',
      paint: { 'background-color': '#f1e7cd', 'background-pattern': 'linaje-paper' },
    },
    {
      id: 'woodland',
      type: 'fill',
      source: 'earth',
      'source-layer': 'landcover',
      filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false],
      paint: { 'fill-color': '#a5aa7d', 'fill-opacity': 0.22 },
    },
    {
      id: 'settlements',
      type: 'fill',
      source: 'earth',
      'source-layer': 'landuse',
      minzoom: 7,
      filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial'], true, false],
      paint: { 'fill-color': '#c5ad8b', 'fill-opacity': 0.25 },
    },
    {
      id: 'parks',
      type: 'fill',
      source: 'earth',
      'source-layer': 'park',
      minzoom: 10,
      paint: { 'fill-color': '#b3b58a', 'fill-opacity': 0.3 },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'earth',
      'source-layer': 'water',
      paint: { 'fill-color': '#b8c5bb', 'fill-opacity': 0.88, 'fill-outline-color': '#83978c' },
    },
    {
      id: 'rivers',
      type: 'line',
      source: 'earth',
      'source-layer': 'waterway',
      minzoom: 7,
      paint: {
        'line-color': '#819e96',
        'line-opacity': 0.7,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 14, 1.5, 18, 3],
      },
    },
    {
      id: 'provinces',
      type: 'line',
      source: 'earth',
      'source-layer': 'boundary',
      minzoom: 5,
      filter: [
        'all',
        ['>=', ['get', 'admin_level'], 4],
        ['<=', ['get', 'admin_level'], 6],
        ['!=', ['get', 'maritime'], 1],
      ],
      paint: { 'line-color': '#b29373', 'line-width': 0.8, 'line-dasharray': [3, 3], 'line-opacity': 0.7 },
    },
    {
      id: 'frontier-band',
      type: 'line',
      source: 'earth',
      'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: {
        'line-color': '#ae8c76',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2, 7, 5],
        'line-opacity': 0.22,
      },
    },
    {
      id: 'frontiers',
      type: 'line',
      source: 'earth',
      'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': '#947760', 'line-width': 0.9, 'line-dasharray': [4, 2] },
    },
    {
      id: 'buildings',
      type: 'fill',
      source: 'earth',
      'source-layer': 'building',
      minzoom: 14,
      paint: { 'fill-color': '#b59c7d', 'fill-opacity': 0.55, 'fill-outline-color': '#9a8165' },
    },
  ];
  const roads: { id: string; classes: string[]; min: number; width: number; color: string }[] = [
    { id: 'paths', classes: ['path', 'track'], min: 12, width: 1.1, color: '#b09771' },
    {
      id: 'lanes',
      classes: ['minor', 'service', 'street', 'street_limited', 'pedestrian'],
      min: 12,
      width: 3,
      color: '#f6edda',
    },
    { id: 'roads', classes: ['secondary', 'tertiary'], min: 9, width: 4, color: '#efe0b9' },
    { id: 'highways', classes: ['motorway', 'trunk', 'primary'], min: 5, width: 5, color: '#dfbd91' },
  ];
  const roadFilter = (road: (typeof roads)[number]): ExpressionSpecification => [
    'all',
    ['==', ['geometry-type'], 'LineString'],
    ['match', ['get', 'class'], road.classes, true, false],
  ];
  // Draw every casing first, then every fill, so a wider casing from a higher
  // class never cuts across the fill of a lower class at an intersection.
  for (const road of roads) {
    layers.push({
      id: `${road.id}-edge`,
      type: 'line',
      source: 'earth',
      'source-layer': 'transportation',
      minzoom: road.min,
      filter: roadFilter(road),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#a9906d',
        'line-opacity': 0.65,
        ...(road.id === 'paths' ? { 'line-dasharray': [2, 3] } : {}),
        'line-width': [
          'interpolate',
          ['exponential', 1.35],
          ['zoom'],
          road.min,
          0.6,
          16,
          road.width + 1.2,
          20,
          road.width * 4 + 1.2,
        ],
      },
    });
  }
  for (const road of roads) {
    layers.push({
      id: road.id,
      type: 'line',
      source: 'earth',
      'source-layer': 'transportation',
      minzoom: road.min,
      filter: roadFilter(road),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': road.color,
        'line-width': [
          'interpolate',
          ['exponential', 1.35],
          ['zoom'],
          road.min,
          0.25,
          16,
          road.width,
          20,
          road.width * 4,
        ],
        ...(road.id === 'paths' ? { 'line-dasharray': [2, 3] } : {}),
      },
    });
  }
  layers.push({
    id: 'railways',
    type: 'line',
    source: 'earth',
    'source-layer': 'transportation',
    minzoom: 10,
    filter: ['==', ['get', 'class'], 'rail'],
    paint: { 'line-color': '#81715d', 'line-width': 1, 'line-dasharray': [4, 3], 'line-opacity': 0.65 },
  });

  const textPaint = { 'text-color': ink, 'text-halo-color': '#f2e8d2', 'text-halo-width': 1.4 };
  layers.push({
    id: 'water-names',
    type: 'symbol',
    source: 'earth',
    'source-layer': 'water_name',
    layout: {
      'text-field': name,
      'text-font': ['Noto Sans Italic'],
      'text-size': 13,
      'text-letter-spacing': 0.12,
      'text-max-width': 7,
    },
    paint: { ...textPaint, 'text-color': '#5e7d77', 'text-halo-color': '#c3cfc5' },
  });
  const places = [
    { id: 'continents', classes: ['continent'], min: 0, max: 4, size: 20, font: 'Noto Sans Italic', spacing: 0.2 },
    { id: 'countries', classes: ['country'], min: 2, max: 8, size: 17, font: 'Noto Sans Bold', spacing: 0.13 },
    {
      id: 'regions',
      classes: ['state', 'province'],
      min: 5,
      max: 10,
      size: 13,
      font: 'Noto Sans Italic',
      spacing: 0.09,
    },
    { id: 'cities', classes: ['city'], min: 4, max: 24, size: 14, font: 'Noto Sans Bold', spacing: 0.02 },
    { id: 'towns', classes: ['town'], min: 8, max: 24, size: 13, font: 'Noto Sans Regular', spacing: 0.01 },
    {
      id: 'villages',
      classes: ['village', 'hamlet'],
      min: 11,
      max: 24,
      size: 12,
      font: 'Noto Sans Italic',
      spacing: 0.01,
    },
    {
      id: 'neighbourhoods',
      classes: ['suburb', 'quarter', 'neighbourhood'],
      min: 13,
      max: 24,
      size: 11,
      font: 'Noto Sans Italic',
      spacing: 0.03,
    },
  ];
  for (const place of places)
    layers.push({
      id: place.id,
      type: 'symbol',
      source: 'earth',
      'source-layer': 'place',
      minzoom: place.min,
      maxzoom: place.max,
      filter: ['match', ['get', 'class'], place.classes, true, false],
      layout: {
        ...(place.min >= 4
          ? {
              'text-variable-anchor-offset': [
                'center',
                [0, 0],
                'bottom',
                [0, -2.1],
                'top',
                [0, 2.1],
                'left',
                [2.1, 0],
                'right',
                [-2.1, 0],
              ],
            }
          : {}),
        'text-field': name,
        'text-font': [place.font],
        'text-size': place.size,
        'text-letter-spacing': place.spacing,
        'text-max-width': 8,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        'text-padding': place.id === 'cities' ? 8 : 3,
        'text-transform': ['match', ['get', 'class'], ['country', 'continent'], 'uppercase', 'none'],
      },
      paint: textPaint,
    });
  layers.push({
    id: 'street-names',
    type: 'symbol',
    source: 'earth',
    'source-layer': 'transportation_name',
    minzoom: 14,
    layout: {
      'symbol-placement': 'line',
      'text-field': name,
      'text-font': ['Noto Sans Regular'],
      'text-size': 11,
      'text-max-angle': 30,
      'symbol-spacing': 350,
    },
    paint: textPaint,
  });
  return {
    version: 8,
    name: 'Linaje · Atlas de papel',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { earth: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers,
  };
}
