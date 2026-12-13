// Thresholds use the camera scale, before rounding the on-screen percentage.
export const eventSummaryScale = 0.25;

export function zoomLevel(scale: number) {
  if (scale < eventSummaryScale) return 'names';
  if (scale < 0.50) return 'years';
  if (scale < 0.95) return 'details';
  return 'story';
}

export type ZoomLevel = ReturnType<typeof zoomLevel>;
export type CardLevel = Exclude<ZoomLevel, 'names'>;
export const zoomLabels: Record<ZoomLevel, string> = {
  names: 'Nombres', years: 'Fechas', details: 'Detalles', story: 'Biografía',
};

// The detail preset keeps neighboring relatives in view.
export const zoomPresets = { names: 0.22, years: eventSummaryScale, details: 0.72, story: 1.35 } satisfies Record<ZoomLevel, number>;
