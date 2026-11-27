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

export function initials(name: string) {
  return name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
}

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
