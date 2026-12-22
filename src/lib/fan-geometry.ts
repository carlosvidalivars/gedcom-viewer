import type { Bounds } from './tree-routing';

type Sector = { rInner: number; rOuter: number; startAngle: number; endAngle: number };

// The fan spans [-π, 0]. Its only interior extremum is at the top of the arc.
export function sectorBounds(cx: number, cy: number, { rInner, rOuter, startAngle, endAngle }: Sector): Bounds {
  const start = Math.cos(startAngle);
  const end = Math.cos(endAngle);
  const a = Math.sin(startAngle);
  const b = Math.sin(endAngle);
  return {
    left: cx + Math.min(rInner * start, rOuter * start),
    right: cx + Math.max(rInner * end, rOuter * end),
    top: cy + rOuter * (startAngle <= -Math.PI / 2 && endAngle >= -Math.PI / 2 ? -1 : Math.min(a, b)),
    bottom: cy + rInner * Math.max(a, b),
  };
}

// Rings are ordered by radius and each ring is populated from left to right.
export function sectorAt<T extends Sector>(rings: T[][], radius: number, angle: number): T | undefined {
  for (const ring of rings) {
    if (radius < ring[0].rInner) break;
    if (radius > ring[0].rOuter) continue;
    let low = 0;
    let high = ring.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (ring[mid].endAngle < angle) low = mid + 1;
      else high = mid;
    }
    const wedge = ring[low];
    if (wedge && wedge.startAngle <= angle) return wedge;
  }
}
