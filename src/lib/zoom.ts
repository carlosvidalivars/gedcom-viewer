// Thresholds use the camera scale, before rounding the on-screen percentage.
export function zoomLevel(scale: number) {
  if (scale < 0.48) return 'names';
  if (scale < 0.82) return 'years';
  if (scale < 1.24) return 'details';
  return 'story';
}

export type ZoomLevel = ReturnType<typeof zoomLevel>;
export type CardLevel = Exclude<ZoomLevel, 'names'>;
export const zoomLabels: Record<ZoomLevel, string> = {
  names: 'Nombres', years: 'Fechas', details: 'Detalles', story: 'Biografía',
};
