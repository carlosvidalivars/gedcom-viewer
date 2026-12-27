export type TimelineMode = 'cumulative' | 'window';

export const TIMELINE_WINDOW_HALF_YEARS = 25;

/** Show a representative date even for trees without a playable timeline. */
export function historicalMapYear(active: number | null, earliest: number, latest: number): number {
  if (active !== null) return Math.round(active);
  return Number.isFinite(earliest) && Number.isFinite(latest)
    ? Math.round((earliest + latest) / 2)
    : 1850;
}

/**
 * Extracts a reference calendar year from a GEDCOM date string
 * (handles exact dates, qualifiers like ABT/BEF/AFT, and ranges like BET..AND / FROM..TO).
 */
export function extractGedcomYear(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || /@#D(?!GREGORIAN@)/.test(cleaned)) return null;
  // For ranges ("BET 1898 AND 1902" / "FROM 1898 TO 1902"), take the first endpoint.
  const firstPart = cleaned.split(/\b(?:AND|TO)\b/)[0] ?? cleaned;
  const eraPattern = /\b(?:BCE|B\.C\.|BC|A\.C\.|AC)(?=\s|$)/;
  // Prefer 3-4 digit years (so day numbers like "12 MAY 1958" are ignored),
  // but allow short B.C./A.C. years such as "44 BC".
  const match = firstPart.match(/\b(\d{3,4})\b/)
    ?? firstPart.match(/\b(\d{1,4})\s*(?:BCE|B\.C\.|BC|A\.C\.|AC)(?=\s|$)/);
  if (!match) return null;
  let year = Number(match[1]);
  if (!Number.isFinite(year) || year <= 0) return null;
  if (eraPattern.test(firstPart)) year = 1 - year;
  return year;
}

/**
 * Resolves the best timeline year for a mapped event:
 * prefers the event's own date, falling back to birth date (or death date).
 */
export function resolveEntryYear(eventDate: string, personBirth: string, personDeath: string): number | null {
  return extractGedcomYear(eventDate)
    ?? extractGedcomYear(personBirth)
    ?? extractGedcomYear(personDeath);
}

/**
 * Returns whether an entry year should be visible at `currentYear` under the chosen mode.
 */
export function isYearVisible(
  year: number | null,
  currentYear: number,
  mode: TimelineMode,
  includeUndated = false,
): boolean {
  if (year === null) return includeUndated;
  if (mode === 'cumulative') return year <= currentYear;
  return Math.abs(year - currentYear) <= TIMELINE_WINDOW_HALF_YEARS;
}

export type HistogramBin = {
  start: number;
  end: number;
  count: number;
  heightPct: number;
};

/**
 * Builds evenly spaced density bins across [minYear, maxYear] for the timeline scrubber sparkline.
 */
export function buildYearHistogram(
  years: number[],
  minYear: number,
  maxYear: number,
  binCount = 28,
): HistogramBin[] {
  const span = Math.max(1, maxYear - minYear);
  const count = Math.max(1, Math.min(binCount, span + 1));
  const step = span / count;
  const raw = Array.from({ length: count }, (_, i) => ({
    start: Math.floor(minYear + i * step),
    end: i === count - 1 ? maxYear : Math.floor(minYear + (i + 1) * step),
    count: 0,
    heightPct: 0,
  }));
  for (const year of years) {
    if (year < minYear || year > maxYear) continue;
    const idx = Math.min(count - 1, Math.floor(((year - minYear) / span) * count));
    raw[idx].count++;
  }
  const peak = raw.reduce((max, b) => Math.max(max, b.count), 0);
  if (peak > 0) {
    for (const bin of raw) {
      bin.heightPct = bin.count > 0 ? Math.max(12, Math.round((bin.count / peak) * 100)) : 0;
    }
  }
  return raw;
}
