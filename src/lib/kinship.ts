import type { Kinship } from './types';

function gendered(sex: string | undefined, male: string, female: string, neutral: string) {
  if (sex === 'M') return male;
  if (sex === 'F') return female;
  return neutral;
}

function ancestorLabel(depth: number, sex?: string, line?: 'paternal' | 'maternal'): string {
  const side = line === 'paternal' ? (sex === 'F' ? ' paterna' : ' paterno')
    : line === 'maternal' ? (sex === 'F' ? ' materna' : ' materno') : '';
  switch (depth) {
    case 1: return gendered(sex, 'Padre', 'Madre', 'Progenitor/a');
    case 2: return gendered(sex, 'Abuelo', 'Abuela', 'Abuelo/a') + side;
    case 3: return gendered(sex, 'Bisabuelo', 'Bisabuela', 'Bisabuelo/a') + side;
    case 4: return gendered(sex, 'Tatarabuelo', 'Tatarabuela', 'Tatarabuelo/a') + side;
    case 5: return gendered(sex, 'Trastatarabuelo', 'Trastatarabuela', 'Trastatarabuelo/a') + side;
    default: return `Antepasado (gen. ${depth})` + side;
  }
}

function descendantLabel(depth: number, sex?: string): string {
  switch (depth) {
    case 1: return gendered(sex, 'Hijo', 'Hija', 'Hijo/a');
    case 2: return gendered(sex, 'Nieto', 'Nieta', 'Nieto/a');
    case 3: return gendered(sex, 'Bisnieto', 'Bisnieta', 'Bisnieto/a');
    case 4: return gendered(sex, 'Tataranieto', 'Tataranieta', 'Tataranieto/a');
    default: return `Descendiente (gen. ${depth})`;
  }
}

function ordinal(n: number, sex?: string): string {
  const f = sex === 'F';
  switch (n) {
    case 1: return f ? 'hermana' : 'hermano';
    case 2: return f ? 'segunda' : 'segundo';
    case 3: return f ? 'tercera' : 'tercero';
    case 4: return f ? 'cuarta' : 'cuarto';
    case 5: return f ? 'quinta' : 'quinto';
    default: return `${n}.º`;
  }
}

function collateralLabel(up: number, down: number, sex?: string): string {
  if (up === 1 && down === 1) return gendered(sex, 'Hermano', 'Hermana', 'Hermano/a');
  if (down === 1 && up >= 2) {
    if (up === 2) return gendered(sex, 'Tío', 'Tía', 'Tío/a');
    if (up === 3) return gendered(sex, 'Tío abuelo', 'Tía abuela', 'Tío/a abuelo/a');
    if (up === 4) return gendered(sex, 'Tío bisabuelo', 'Tía bisabuela', 'Tío/a bisabuelo/a');
    return `${gendered(sex, 'Tío', 'Tía', 'Tío/a')} (gen. ${up})`;
  }
  if (up === 1 && down >= 2) {
    if (down === 2) return gendered(sex, 'Sobrino', 'Sobrina', 'Sobrino/a');
    if (down === 3) return gendered(sex, 'Sobrino nieto', 'Sobrina nieta', 'Sobrino/a nieto/a');
    if (down === 4) return gendered(sex, 'Sobrino bisnieto', 'Sobrina bisnieta', 'Sobrino/a bisnieto/a');
    return `${gendered(sex, 'Sobrino', 'Sobrina', 'Sobrino/a')} (gen. ${down})`;
  }
  if (up === down) {
    const base = gendered(sex, 'Primo', 'Prima', 'Primo/a');
    return `${base} ${ordinal(up - 1, sex)}`;
  }
  const minDegree = Math.min(up, down) - 1;
  const removed = Math.abs(up - down);
  if (up > down) {
    return `${gendered(sex, 'Tío', 'Tía', 'Tío/a')} ${ordinal(minDegree + 1, sex)}${removed > 1 ? ` (+${removed - 1} gen.)` : ''}`;
  }
  return `${gendered(sex, 'Sobrino', 'Sobrina', 'Sobrino/a')} ${ordinal(minDegree + 1, sex)}${removed > 1 ? ` (+${removed - 1} gen.)` : ''}`;
}

/**
 * Translates a shortest kinship path (from focal person to target person) into
 * a natural Spanish genealogical relationship summary.
 */
export function describeKinship(path: Kinship | undefined): string {
  if (!path || path.length < 2) return '';
  const hops = path.slice(1);
  const target = path[path.length - 1];
  const sex = target.sex;
  const rels = hops.map(step => step.relation);

  // Normalize "Hermano/a" into (up +1, down +1) for blood kinship calculation
  // when there are no spouse hops.
  const spouseIndices = rels.reduce<number[]>((acc, rel, i) => {
    if (rel === 'Pareja') acc.push(i);
    return acc;
  }, []);

  if (spouseIndices.length === 0) {
    // Check if strictly blood path: Progenitor/a*, optional Hermano/a, Hijo/a*
    let phase: 'up' | 'sib' | 'down' = 'up';
    let up = 0;
    let down = 0;
    let validBlood = true;
    for (const rel of rels) {
      if (rel === 'Progenitor/a') {
        if (phase !== 'up') { validBlood = false; break; }
        up++;
      } else if (rel === 'Hermano/a') {
        if (phase !== 'up') { validBlood = false; break; }
        up++;
        down++;
        phase = 'sib';
      } else if (rel === 'Hijo/a') {
        down++;
        phase = 'down';
      } else {
        validBlood = false;
        break;
      }
    }
    if (validBlood) {
      if (down === 0) {
        const firstParentSex = path[1]?.sex;
        const line = up >= 2 ? (firstParentSex === 'M' ? 'paternal' : firstParentSex === 'F' ? 'maternal' : undefined) : undefined;
        return ancestorLabel(up, sex, line);
      }
      if (up === 0) return descendantLabel(down, sex);
      return collateralLabel(up, down, sex);
    }
  }

  // Direct spouse
  if (rels.length === 1 && rels[0] === 'Pareja') {
    return gendered(sex, 'Pareja / Esposo', 'Pareja / Esposa', 'Pareja');
  }

  // Single affinity hop (in-laws)
  if (spouseIndices.length === 1) {
    const idx = spouseIndices[0];
    // Spouse's blood relatives: Pareja -> ...
    if (idx === 0) {
      const rest = rels.slice(1);
      if (rest.every(r => r === 'Progenitor/a')) {
        if (rest.length === 1) return gendered(sex, 'Suegro', 'Suegra', 'Suegro/a');
        if (rest.length === 2) return gendered(sex, 'Abuelo político', 'Abuela política', 'Abuelo/a político/a');
        return `${ancestorLabel(rest.length, sex)} (por afinidad)`;
      }
      if (rest.length === 1 && rest[0] === 'Hermano/a') {
        return gendered(sex, 'Cuñado', 'Cuñada', 'Cuñado/a');
      }
      if (rest.length === 1 && rest[0] === 'Hijo/a') {
        return gendered(sex, 'Hijastro', 'Hijastra', 'Hijastro/a');
      }
      if (rest.length === 2 && rest[0] === 'Hermano/a' && rest[1] === 'Hijo/a') {
        return gendered(sex, 'Sobrino político', 'Sobrina política', 'Sobrino/a político/a');
      }
      if (rest.length === 2 && rest[0] === 'Progenitor/a' && rest[1] === 'Hermano/a') {
        return gendered(sex, 'Tío político', 'Tía política', 'Tío/a político/a');
      }
    }
    // Blood relative's spouse: ... -> Pareja
    if (idx === rels.length - 1) {
      const before = rels.slice(0, -1);
      if (before.length === 1 && before[0] === 'Hijo/a') {
        return gendered(sex, 'Yerno', 'Nuera', 'Yerno / Nuera');
      }
      if (before.length === 1 && before[0] === 'Hermano/a') {
        return gendered(sex, 'Cuñado', 'Cuñada', 'Cuñado/a');
      }
      if (before.length === 1 && before[0] === 'Progenitor/a') {
        return gendered(sex, 'Padrastro', 'Madrastra', 'Pareja de progenitor');
      }
      if (before.length === 2 && before[0] === 'Progenitor/a' && before[1] === 'Hermano/a') {
        return gendered(sex, 'Tío político', 'Tía política', 'Tío/a político/a');
      }
      if (before.length === 2 && before[0] === 'Hermano/a' && before[1] === 'Hijo/a') {
        return gendered(sex, 'Sobrino político', 'Sobrina política', 'Sobrino/a político/a');
      }
      if (before.length === 2 && before[0] === 'Hijo/a' && before[1] === 'Hijo/a') {
        return `Pareja de ${gendered(path[path.length - 2]?.sex, 'nieto', 'nieta', 'nieto/a')}`;
      }
    }
    // Consuegro/a: Hijo/a -> Pareja -> Progenitor/a
    if (rels.length === 3 && rels[0] === 'Hijo/a' && rels[1] === 'Pareja' && rels[2] === 'Progenitor/a') {
      return gendered(sex, 'Consuegro', 'Consuegra', 'Consuegro/a');
    }
  }

  // Concuñado/a: Pareja -> Hermano/a -> Pareja
  if (rels.length === 3 && rels[0] === 'Pareja' && rels[1] === 'Hermano/a' && rels[2] === 'Pareja') {
    return gendered(sex, 'Concuñado', 'Concuñada', 'Concuñado/a');
  }

  const steps = hops.length;
  return `Vínculo familiar (${steps} ${steps === 1 ? 'paso' : 'pasos'})`;
}
