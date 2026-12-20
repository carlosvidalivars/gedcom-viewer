import type { PersonLabel } from './types';

export function displayName({ name, nicknames }: Pick<PersonLabel, 'name' | 'nicknames'>) {
  return nicknames?.length ? `${name} (${nicknames.join(', ')})` : name;
}

export const eventNames: Record<string, string> = {
  BIRT: 'Nacimiento', DEAT: 'Fallecimiento', BAPM: 'Bautismo', CHR: 'Bautismo',
  BURI: 'Entierro', CREM: 'Cremación', OCCU: 'Profesión', RESI: 'Residencia',
  MARR: 'Matrimonio', DIV: 'Divorcio', ADOP: 'Adopción', EMIG: 'Emigración',
  IMMI: 'Inmigración', CENS: 'Censo', EVEN: 'Evento', EDUC: 'Educación',
  RETI: 'Jubilación', NATU: 'Naturalización', PROB: 'Sucesión', WILL: 'Testamento', ENGA: 'Compromiso',
};

export function life(birth: string, death: string) {
  const year = (date: string) => {
    const match = date.match(/\b\d{3,4}\b/g);
    if (!match || match.length !== 1 || /@#D|\d\/\d/.test(date)) return date;
    if (/^(?:ABT|CAL|EST)\b/.test(date)) return `≈ ${match[0]}`;
    if (date.startsWith('BEF ')) return `< ${match[0]}`;
    if (date.startsWith('AFT ')) return `> ${match[0]}`;
    return match[0];
  };
  if (!birth && !death) return '';
  return [birth ? year(birth) : '¿?', death ? year(death) : ''].filter(Boolean).join(' – ');
}

const gedcomMonthIndex: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

function parseYearMonthDay(raw: string): { year: number; month: number; day: number; approx: boolean } | undefined {
  if (!raw || /@#D|\d\/\d/.test(raw)) return undefined;
  const upper = raw.trim().toUpperCase();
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

const gedcomDateWords: Record<string, string> = {
  JAN: 'ene', FEB: 'feb', MAR: 'mar', APR: 'abr', MAY: 'may', JUN: 'jun',
  JUL: 'jul', AUG: 'ago', SEP: 'sep', OCT: 'oct', NOV: 'nov', DEC: 'dic',
  ABT: 'hacia', CAL: 'calc.', EST: 'est.', BEF: 'antes de', AFT: 'después de',
  BET: 'entre', AND: 'y', FROM: 'desde', TO: 'hasta',
};

export function cardDate(date: string) {
  if (!/^(?:[A-Z]{2,4} |\d)/.test(date) || /[@()]/.test(date)) return date;
  return date.replace(/\b[A-Z]{2,4}\b/g, word => gedcomDateWords[word] ?? word);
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
