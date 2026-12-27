import type { PersonLabel } from './types';

export function displayName({ name, nicknames }: Pick<PersonLabel, 'name' | 'nicknames'>) {
  return nicknames?.length ? `${name} (${nicknames.join(', ')})` : name;
}

export const eventNames: Record<string, string> = {
  BIRT: 'Nacimiento', DEAT: 'Fallecimiento', BAPM: 'Bautismo', CHR: 'Bautismo',
  BURI: 'Entierro', CREM: 'Cremación', OCCU: 'Profesión', RESI: 'Residencia',
  MARR: 'Matrimonio', DIV: 'Divorcio', ADOP: 'Adopción', EMIG: 'Emigración',
  IMMI: 'Inmigración', CENS: 'Censo', EVEN: 'Evento', FACT: 'Dato', EDUC: 'Educación',
  RETI: 'Jubilación', NATU: 'Naturalización', PROB: 'Sucesión', WILL: 'Testamento',
  ENGA: 'Compromiso', CHIL_BIRT: 'Nacimiento de hijo/a',
};

const gedcomCalendar = /@#D[^@]*@\s*/gi;

function stripCalendar(date: string) {
  return date.replace(gedcomCalendar, '').replace(/\s+/g, ' ').trim();
}

function singleYear(raw: string): string | undefined {
  const date = stripCalendar(raw);
  if (!date || /\d\/\d/.test(date)) return undefined;
  const match = date.match(/\b\d{3,4}\b/g);
  if (!match || match.length !== 1) return undefined;
  const upper = date.toUpperCase();
  if (/^(?:ABT|CAL|EST)\b/.test(upper)) return `≈ ${match[0]}`;
  if (/^BEF\b/.test(upper)) return `< ${match[0]}`;
  if (/^AFT\b/.test(upper)) return `> ${match[0]}`;
  return match[0];
}

export function life(birth: string, death: string) {
  const year = (raw: string) => {
    const date = stripCalendar(raw);
    if (!date) return '';
    const range = /^BET\s+(.+?)\s+AND\s+(.+)$/i.exec(date)
      ?? /^FROM\s+(.+?)\s+TO\s+(.+)$/i.exec(date);
    if (range) {
      const start = singleYear(range[1]);
      const end = singleYear(range[2]);
      if (start && end) return `${start}–${end}`;
    }
    const from = /^FROM\s+(.+)$/i.exec(date);
    if (from) {
      const value = singleYear(from[1]);
      if (value) return `desde ${value}`;
    }
    const to = /^TO\s+(.+)$/i.exec(date);
    if (to) {
      const value = singleYear(to[1]);
      if (value) return `hasta ${value}`;
    }
    return singleYear(date) ?? translateDateWords(date);
  };
  if (!birth && !death) return '';
  return [birth ? year(birth) || '¿?' : '¿?', death ? year(death) : ''].filter(Boolean).join(' – ');
}

const gedcomMonthIndex: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

function parseYearMonthDay(raw: string): { year: number; month: number; day: number; approx: boolean } | undefined {
  const cleanedDate = stripCalendar(raw);
  if (!cleanedDate || /\d\/\d/.test(cleanedDate)) return undefined;
  const upper = cleanedDate.toUpperCase();
  const approx = /^(?:ABT|CAL|EST|BEF|AFT|BET|FROM)\b/.test(upper);
  const cleaned = upper.replace(/^(?:ABT|CAL|EST|BEF|AFT)\s+/, '');
  const single = cleaned.match(/^(?:(\d{1,2})\s+)?(?:([A-Z]{3})\s+)?(\d{3,4})$/);
  if (!single) return undefined;
  const year = Number(single[3]);
  const month = single[2] ? (gedcomMonthIndex[single[2]] ?? 0) : 0;
  const day = single[1] ? Number(single[1]) : 0;
  if (!Number.isFinite(year) || year <= 0) return undefined;
  return { year, month, day, approx };
}

export function lifespanAge(birth: string, death: string): string {
  const b = parseYearMonthDay(birth);
  const d = parseYearMonthDay(death);
  if (!b || !d) return '';
  let years = d.year - b.year;
  if (b.month && d.month && (d.month < b.month || (d.month === b.month && b.day && d.day && d.day < b.day))) {
    years--;
  }
  if (years < 0 || years > 125) return '';
  const prefix = b.approx || d.approx || !b.month || !d.month ? '≈ ' : '';
  return `${prefix}${years} ${years === 1 ? 'año' : 'años'}`;
}

export function formatEventAge(ageYears?: number, ageApprox?: boolean): string {
  if (ageYears === undefined || ageYears < 0 || ageYears > 125) return '';
  if (ageYears === 0) return ageApprox ? '≈ 0 años' : '< 1 año';
  const prefix = ageApprox ? '≈ ' : '';
  return `${prefix}${ageYears} ${ageYears === 1 ? 'año' : 'años'}`;
}

const gedcomDateWords: Record<string, string> = {
  JAN: 'ene', FEB: 'feb', MAR: 'mar', APR: 'abr', MAY: 'may', JUN: 'jun',
  JUL: 'jul', AUG: 'ago', SEP: 'sep', OCT: 'oct', NOV: 'nov', DEC: 'dic',
  ABT: 'hacia', CAL: 'calc.', EST: 'est.', BEF: 'antes de', AFT: 'después de',
  BET: 'entre', AND: 'y', FROM: 'desde', TO: 'hasta',
};

function translateDateWords(date: string) {
  return date.replace(/\b[A-Z]{2,4}\b/g, word => gedcomDateWords[word] ?? word);
}

export function cardDate(date: string) {
  const cleaned = stripCalendar(date);
  if (!cleaned) return '';
  const between = /^BET\s+(.+?)\s+AND\s+(.+)$/i.exec(cleaned);
  if (between) return `entre ${translateDateWords(between[1].trim())} y ${translateDateWords(between[2].trim())}`;
  const fromTo = /^FROM\s+(.+?)\s+TO\s+(.+)$/i.exec(cleaned);
  if (fromTo) return `desde ${translateDateWords(fromTo[1].trim())} hasta ${translateDateWords(fromTo[2].trim())}`;
  const from = /^FROM\s+(.+)$/i.exec(cleaned);
  if (from) return `desde ${translateDateWords(from[1].trim())}`;
  const to = /^TO\s+(.+)$/i.exec(cleaned);
  if (to) return `hasta ${translateDateWords(to[1].trim())}`;
  if (!/^(?:[A-Z]{2,4} |\d)/.test(cleaned) || /[@()]/.test(cleaned)) return cleaned;
  return translateDateWords(cleaned);
}

export function marriageLocality(place: string) {
  const parts = place.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  // Spanish records often prefix a venue to locality, province and country.
  if (parts.length > 3 && /^(?:españa|spain)$/iu.test(parts.at(-1)!)) return parts.at(-3)!;
  if (/^(?:parroquia|iglesia|capilla|catedral|ermita|basílica|registro civil|juzgado|ayuntamiento|chapel|church|cathedral|registry office)\b/iu.test(parts[0])) {
    return parts[1];
  }
  return parts[0];
}
