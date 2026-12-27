// Thresholds use the camera scale, before rounding the on-screen percentage.
export const eventSummaryScale = 0.25;

export function zoomLevel(scale: number) {
  if (scale < eventSummaryScale) return 'names';
  if (scale < 0.50) return 'years';
  if (scale < 0.95) return 'details';
  return 'story';
}

export type ZoomLevel = ReturnType<typeof zoomLevel>;

const zoomLevelSteps: ZoomLevel[] = ['names', 'years', 'details', 'story'];
const zoomThresholds = [eventSummaryScale, 0.50, 0.95];
const hysteresisMargin = 0.04;

// Keep the previous detail level while the camera oscillates inside a ~4%
// band around a threshold so continuous zooming does not rebuild cards.
// Exact thresholds still resolve to the new level (for preset jumps).
export function zoomLevelWithHysteresis(scale: number, previous?: ZoomLevel): ZoomLevel {
  const raw = zoomLevel(scale);
  if (!previous || raw === previous) return raw;
  const index = zoomLevelSteps.indexOf(previous);
  const lower = index > 0 ? zoomThresholds[index - 1] : -Infinity;
  const upper = index < zoomThresholds.length ? zoomThresholds[index] : Infinity;
  const inside = scale > lower / (1 + hysteresisMargin) && scale < upper * (1 + hysteresisMargin);
  return inside && scale !== lower && scale !== upper ? previous : raw;
}
export type CardLevel = Exclude<ZoomLevel, 'names'>;
export const zoomLabels: Record<ZoomLevel, string> = {
  names: 'Nombres', years: 'Fechas', details: 'Detalles', story: 'Biografía',
};

// The detail preset keeps neighboring relatives in view.
export const zoomPresets = { names: 0.22, years: eventSummaryScale, details: 0.72, story: 1.35 } satisfies Record<ZoomLevel, number>;
