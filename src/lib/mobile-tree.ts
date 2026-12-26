import type { Layout, TreeNode } from './types';

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function generationLabel(generation: number): string {
  switch (generation) {
    case -4: return 'Tatarabuelos';
    case -3: return 'Bisabuelos';
    case -2: return 'Abuelos';
    case -1: return 'Padres';
    case 0: return 'Central';
    case 1: return 'Hijos';
    case 2: return 'Nietos';
    case 3: return 'Bisnietos';
    case 4: return 'Tataranietos';
    default: return generation < 0 ? `↑ ${Math.abs(generation)} gen.` : `↓ ${generation} gen.`;
  }
}

export function preferReadableMobileScale(
  fittedScale: number,
  viewportWidth: number,
  cardWidth: number,
  hybrid = false,
): number | undefined {
  const threshold = hybrid ? 0.22 : 0.35;
  if (fittedScale >= threshold) return undefined;
  return clamp((viewportWidth - 28) / (cardWidth * 2), 0.56, 0.74);
}

export function smartDoubleTapTarget(
  currentScale: number,
  fittedScale: number,
  viewportWidth: number,
  cardWidth: number,
): number | 'fit' {
  if (currentScale < 0.62) {
    return clamp((viewportWidth - 28) / (cardWidth * 1.9), 0.68, 0.85);
  }
  if (currentScale < 1.15) {
    return Math.min(1.35, currentScale * 1.65);
  }
  return fittedScale < currentScale * 0.9 ? 'fit' : 0.72;
}

export type ConnectedRelatives = {
  parents: TreeNode[];
  partners: TreeNode[];
  children: TreeNode[];
};

export function connectedRelatives(layout: Layout | undefined, nodeKey: string): ConnectedRelatives {
  const empty: ConnectedRelatives = { parents: [], partners: [], children: [] };
  if (!layout || !nodeKey) return empty;
  const index = layout.nodes.findIndex(node => node.key === nodeKey);
  if (index < 0) return empty;

  const parentKeys = new Set<string>();
  const partnerKeys = new Set<string>();
  const childKeys = new Set<string>();
  const parents: TreeNode[] = [];
  const partners: TreeNode[] = [];
  const children: TreeNode[] = [];

  for (const union of layout.unions) {
    if (union.children.includes(index)) {
      for (const adultIdx of union.adults) {
        const candidate = layout.nodes[adultIdx];
        if (!candidate || candidate.key === nodeKey || parentKeys.has(candidate.key)) continue;
        parentKeys.add(candidate.key);
        parents.push(candidate);
      }
    }
    if (union.adults.includes(index)) {
      for (const adultIdx of union.adults) {
        if (adultIdx === index) continue;
        const candidate = layout.nodes[adultIdx];
        if (!candidate || candidate.key === nodeKey || partnerKeys.has(candidate.key)) continue;
        partnerKeys.add(candidate.key);
        partners.push(candidate);
      }
      for (const childIdx of union.children) {
        const candidate = layout.nodes[childIdx];
        if (!candidate || candidate.key === nodeKey || childKeys.has(candidate.key)) continue;
        childKeys.add(candidate.key);
        children.push(candidate);
      }
    }
  }

  return { parents, partners, children };
}

export function shortPersonName(name: string): string {
  const full = name.trim();
  if (full.length <= 20) return full;
  const parts = full.split(/\s+/);
  if (parts.length <= 2) return full.slice(0, 19) + '…';
  const compact = `${parts[0]} ${parts[1]}`;
  return compact.length <= 22 ? compact : parts[0].slice(0, 19) + '…';
}
