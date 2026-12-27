import type { DirectoryEntry, Mode } from './types';

export type DeepLinkState = {
  person?: string;
  focus?: string;
  mode?: Mode;
  depth?: number;
  siblings?: boolean;
  hybrid?: boolean;
};

export type NavigationEntry = {
  selection: string;
  focus: string;
};

export type DirectorySort = 'frequency' | 'alpha';

const VALID_MODES = new Set<Mode>(['relatives', 'ancestors', 'descendants']);

function parseBool(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'no') return false;
  return undefined;
}

function encodeFragmentValue(value: string): string {
  return encodeURIComponent(value).replace(/%40/g, '@');
}

export function parseDeepLink(hash: string): DeepLinkState | undefined {
  const trimmed = hash.replace(/^#/, '').trim();
  if (!trimmed) return undefined;

  const params = new URLSearchParams(trimmed);
  const rawPerson = params.get('person')?.trim() || undefined;
  const rawFocus = params.get('focus')?.trim() || undefined;
  const rawMode = params.get('mode')?.trim() as Mode | undefined;
  const mode = rawMode && VALID_MODES.has(rawMode) ? rawMode : undefined;

  const rawDepth = params.get('depth');
  let depth: number | undefined;
  if (rawDepth !== null && /^\d+$/.test(rawDepth.trim())) {
    const parsed = Number.parseInt(rawDepth.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 64) {
      depth = parsed;
    }
  }

  const siblings = parseBool(params.get('siblings'));
  const hybrid = parseBool(params.get('hybrid'));

  const person = rawPerson ?? rawFocus;
  const focus = rawFocus ?? rawPerson;

  if (!person && !focus && !mode && depth === undefined && siblings === undefined && hybrid === undefined) {
    return undefined;
  }

  return {
    ...(person ? { person } : {}),
    ...(focus ? { focus } : {}),
    ...(mode ? { mode } : {}),
    ...(depth !== undefined ? { depth } : {}),
    ...(siblings !== undefined ? { siblings } : {}),
    ...(hybrid !== undefined ? { hybrid } : {}),
  };
}

export function formatDeepLink(state: DeepLinkState): string {
  const parts: string[] = [];
  const person = state.person?.trim();
  const focus = state.focus?.trim();

  if (person) parts.push(`person=${encodeFragmentValue(person)}`);
  if (focus && focus !== person) parts.push(`focus=${encodeFragmentValue(focus)}`);
  if (state.mode && state.mode !== 'relatives') parts.push(`mode=${state.mode}`);
  if (state.depth && state.depth > 0) parts.push(`depth=${Math.min(64, Math.floor(state.depth))}`);
  if (state.siblings && (state.mode ?? 'relatives') === 'relatives') parts.push('siblings=1');
  if (state.hybrid && state.mode !== 'descendants') parts.push('hybrid=1');

  return parts.length ? `#${parts.join('&')}` : '';
}

export function buildShareUrl(href: string, state: DeepLinkState): string {
  const base = href.split('#')[0];
  return `${base}${formatDeepLink(state)}`;
}

export function pushNavigation(
  history: readonly NavigationEntry[],
  index: number,
  entry: NavigationEntry,
  limit = 60,
): { history: NavigationEntry[]; index: number } {
  const current = index >= 0 && index < history.length ? history[index] : undefined;
  if (current && current.selection === entry.selection && current.focus === entry.focus) {
    return { history: [...history], index };
  }
  const next = history.slice(0, index + 1);
  next.push({ selection: entry.selection, focus: entry.focus });
  if (next.length > limit) next.shift();
  return { history: next, index: next.length - 1 };
}

export function stepNavigation(
  history: readonly NavigationEntry[],
  index: number,
  delta: -1 | 1,
): { index: number; entry?: NavigationEntry } {
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= history.length) {
    return { index, entry: undefined };
  }
  return { index: nextIndex, entry: history[nextIndex] };
}

export function normalizeQuery(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim();
}

function personMatchesQuery(person: DirectoryEntry['people'][number], needle: string): boolean {
  if (normalizeQuery(person.name).includes(needle)) return true;
  if (person.nicknames?.some(nick => normalizeQuery(nick).includes(needle))) return true;
  if (person.alternateNames?.some(alt => normalizeQuery(alt).includes(needle))) return true;
  return false;
}

export function filterAndSortDirectory(
  entries: readonly DirectoryEntry[],
  query: string,
  sort: DirectorySort,
): DirectoryEntry[] {
  const needle = normalizeQuery(query);
  const filtered = needle
    ? entries.filter(entry =>
        entry.normalized.includes(needle)
        || entry.people.some(person => personMatchesQuery(person, needle)),
      )
    : [...entries];

  if (sort === 'alpha') {
    filtered.sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }));
  } else {
    filtered.sort((a, b) =>
      b.count - a.count || a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }),
    );
  }
  return filtered;
}
