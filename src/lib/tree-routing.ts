import type { Layout, TreeNode, Union } from './types';

export const bridgeHalfHeight = 8;
export const laneSpacing = 14;
const laneMargin = 20;
const minClearance = 6;
const maxPairGap = 44;
const maxJoinedGap = 4;
const joinedCaptionMargin = 0;

export type Point = { x: number; y: number };
type Span = { left: number; right: number };
export type Bounds = Span & { top: number; bottom: number };
type Bridge = Span & { y: number; generation: number };
export type MarriageCaption = { lines: string[]; width: number; height: number };
export type MarriageLabel = Bounds & { lines: string[]; attached?: boolean; stemFrom?: number };

export type Connector = {
  members: string[]; memberSet: Set<string>; paths: Point[][]; dashedPaths: Point[][]; junction: Point; bounds: Bounds;
  married: boolean; joined: boolean; bridge?: Bridge; marriageLabel?: MarriageLabel;
};

type Port = { node: TreeNode; x: number; toward: number };
type Lane = Span & { row: number; lane: number };
type Bus = Lane & { origin: number; attachments: number[] };
type ChildBus = Bus & { ports: Port[]; riserX?: number };
type CaptionLane = Lane & { caption: MarriageCaption };
type Corridor = { adult: Bus[]; child: Bus[]; joinedCaptions: CaptionLane[]; captions: CaptionLane[] };
type Route = {
  union: Union; adults: Port[]; children: Port[]; kind: 'joined' | 'bridge' | 'bus'; caption?: MarriageCaption;
};
type Column = { x: number; first: number; last: number };

function span(points: readonly { x: number }[]): Span {
  let left = Infinity;
  let right = -Infinity;
  for (const { x } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  return { left, right };
}

function middle({ left, right }: Span) { return (left + right) / 2; }

function pairKey([a, b]: number[]) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function register(ports: Port[], byNode: Map<TreeNode, Port[]>) {
  for (const port of ports) {
    const group = byNode.get(port.node) ?? [];
    group.push(port);
    byNode.set(port.node, group);
  }
}

function spacePorts(byNode: Map<TreeNode, Port[]>, cardWidth: number) {
  for (const ports of byNode.values()) {
    if (ports.length < 2) continue;
    ports.sort((a, b) => a.toward - b.toward);
    const last = ports.length - 1;
    const spacing = Math.min(laneSpacing, (cardWidth - 32) / last);
    for (const [index, port] of ports.entries()) port.x += (index - last / 2) * spacing;
  }
}

function assignLanes(buses: Lane[]) {
  buses.sort((a, b) => a.left - b.left || a.right - b.right);
  const byEnd = [...buses].sort((a, b) => a.right - b.right);
  const free: number[] = [];
  let ended = 0;
  let lanes = 0;
  for (const bus of buses) {
    while (ended < byEnd.length && byEnd[ended].right + laneSpacing < bus.left) {
      free.push(byEnd[ended++].lane);
    }
    bus.lane = free.pop() ?? lanes++;
  }
  return lanes;
}

function orderLanes(buses: Bus[], count: number) {
  // Reordering complete lanes preserves the clearance guaranteed by interval coloring.
  // Bound the pairwise work in unusually dense imported graphs.
  if (count < 2 || count > 64 || buses.length > 256) return;
  const costs = Array.from({ length: count }, () => Array<number>(count).fill(0));
  // A line through an endpoint looks like a shared connection and cannot
  // be separated with a crossing gap. Prefer a clean interior crossing.
  const crossingCost = (bus: Bus, x: number) => {
    if (x < bus.left || x > bus.right) return 0;
    return x === bus.left || x === bus.right ? 2 : 1;
  };
  for (const a of buses) {
    for (const b of buses) {
      if (a.lane === b.lane || a.right < b.left || b.right < a.left) continue;
      // Cost when a uses the lane farther from its attachment row.
      costs[a.lane][b.lane] += crossingCost(a, b.origin)
        + a.attachments.reduce((sum, x) => sum + crossingCost(b, x), 0);
    }
  }
  const order = Array.from({ length: count }, (_, index) => index);
  for (let pass = 0; pass < count; pass++) {
    let changed = false;
    for (let i = 1; i < count; i++) {
      const before = order[i - 1];
      const after = order[i];
      if (costs[before][after] < costs[after][before]) {
        order[i - 1] = after;
        order[i] = before;
        changed = true;
      }
    }
    if (!changed) break;
  }
  const rank = new Map(order.map((lane, index) => [lane, index]));
  for (const bus of buses) bus.lane = rank.get(bus.lane)!;
}

function spaceTrunks(routes: Route[], cardWidth: number) {
  const columns = new Map<number, Column[]>();
  const positions = new Map<Route, number>();
  // Exits between adjacent cards have little room to move, so reserve their columns first.
  for (const betweenCards of [true, false]) {
    for (const route of routes) {
      if ((route.kind !== 'bus') !== betweenCards) continue;
      const { adults, children } = route;
      const source = span(adults.length ? adults : children);
      const center = middle(source);
      if (!children.length && !route.caption) {
        positions.set(route, center);
        continue;
      }
      let first = Infinity;
      let last = -Infinity;
      for (const { node } of [...adults, ...children]) {
        first = Math.min(first, node.generation);
        last = Math.max(last, node.generation);
      }
      const space = source.right - source.left;
      const maxShift = route.kind === 'joined' ? 0 : route.kind === 'bridge'
        ? (space - cardWidth) / 2 - 5 : Math.max(space / 2, cardWidth / 2 - 16);
      function available(x: number) {
        const bucket = Math.floor(x / laneSpacing);
        for (let i = bucket - 1; i <= bucket + 1; i++) {
          if (columns.get(i)?.some(other => first <= other.last && other.first <= last &&
            Math.abs(x - other.x) < laneSpacing)) return false;
        }
        return true;
      }
      let x = center;
      for (let step = laneSpacing; !available(x) && step <= maxShift; step += laneSpacing) {
        if (available(center + step)) x = center + step;
        else if (available(center - step)) x = center - step;
      }
      const bucket = Math.floor(x / laneSpacing);
      const occupants = columns.get(bucket) ?? [];
      occupants.push({ x, first, last });
      columns.set(bucket, occupants);
      positions.set(route, x);
    }
  }
  return { positions, columns };
}

function columnFree(columns: Map<number, Column[]>, x: number, first: number, last: number) {
  const bucket = Math.floor(x / laneSpacing);
  for (let i = bucket - 1; i <= bucket + 1; i++) {
    if (columns.get(i)?.some(other => first <= other.last && other.first <= last &&
      Math.abs(x - other.x) < laneSpacing)) return false;
  }
  return true;
}

function reserveColumn(columns: Map<number, Column[]>, x: number, first: number, last: number) {
  const bucket = Math.floor(x / laneSpacing);
  const occupants = columns.get(bucket) ?? [];
  occupants.push({ x, first, last });
  columns.set(bucket, occupants);
}

function mergeSpans(spans: Span[]) {
  spans.sort((a, b) => a.left - b.left || a.right - b.right);
  const merged: Span[] = [];
  for (const interval of spans) {
    const prev = merged[merged.length - 1];
    if (prev && interval.left <= prev.right) prev.right = Math.max(prev.right, interval.right);
    else merged.push(interval);
  }
  return merged;
}

function occupiedRows(nodes: TreeNode[], routes: Route[], cardWidth: number) {
  const rows = new Map<number, Span[]>();
  for (const { generation, x } of nodes) {
    const row = rows.get(generation) ?? [];
    row.push({ left: x - cardWidth / 2, right: x + cardWidth / 2 });
    rows.set(generation, row);
  }
  // A bridge fills the gap between its two cards even without a child trunk.
  // Include it before planning any routes so union order cannot affect clearance.
  for (const { kind, adults } of routes) {
    if (kind === 'bridge') rows.get(adults[0].node.generation)!.push(span(adults));
  }
  for (const [generation, row] of rows) rows.set(generation, mergeSpans(row));
  return rows;
}

function findRiserX(rows: Map<number, Span[]>, columns: Map<number, Column[]>,
  fromRow: number, toRow: number, fromX: number, targetSpan: Span,
  blockedCache: Map<string, Span[]>) {
  const targetX = Math.max(targetSpan.left, Math.min(targetSpan.right, fromX));
  const lo = Math.min(fromX, targetX);
  const hi = Math.max(fromX, targetX);

  function pick(pad: number) {
    const cacheKey = `${toRow}:${fromRow}:${pad}`;
    let merged = blockedCache.get(cacheKey);
    if (!merged) {
      const blocked: Span[] = [];
      for (let g = toRow; g <= fromRow; g++) {
        for (const { left, right } of rows.get(g) ?? []) {
          blocked.push({ left: left - pad, right: right + pad });
        }
      }
      merged = mergeSpans(blocked);
      blockedCache.set(cacheKey, merged);
    }
    const gaps: Span[] = [];
    if (!merged.length) {
      gaps.push({ left: -Infinity, right: Infinity });
    } else {
      gaps.push({ left: -Infinity, right: merged[0].left });
      for (let i = 0; i + 1 < merged.length; i++) {
        gaps.push({ left: merged[i].right, right: merged[i + 1].left });
      }
      gaps.push({ left: merged[merged.length - 1].right, right: Infinity });
    }

    let bestX = fromX;
    let bestBacktrack = Infinity;
    let bestDist = Infinity;
    const toward = targetX <= fromX ? -1 : 1;
    for (const gap of gaps) {
      let base: number;
      let backtrack: number;
      if (gap.right >= lo && gap.left <= hi) {
        const subL = Math.max(gap.left, lo);
        const subR = Math.min(gap.right, hi);
        base = Math.max(subL, Math.min(subR, fromX));
        backtrack = 0;
      } else if (gap.right < lo) {
        base = gap.right;
        backtrack = 2 * (lo - gap.right);
      } else {
        base = gap.left;
        backtrack = 2 * (gap.left - hi);
      }
      let candidate = base;
      if (!columnFree(columns, candidate, toRow, fromRow)) {
        let found: number | undefined;
        for (let step = laneSpacing; step <= 24 * laneSpacing; step += laneSpacing) {
          const a = base + toward * step;
          if (a >= gap.left && a <= gap.right && columnFree(columns, a, toRow, fromRow)) {
            found = a;
            break;
          }
          const b = base - toward * step;
          if (b >= gap.left && b <= gap.right && columnFree(columns, b, toRow, fromRow)) {
            found = b;
            break;
          }
        }
        if (found === undefined) continue;
        candidate = found;
        backtrack = candidate < lo ? 2 * (lo - candidate) : candidate > hi ? 2 * (candidate - hi) : 0;
      }
      const dist = Math.abs(candidate - fromX);
      if (backtrack < bestBacktrack - 1e-3 || (Math.abs(backtrack - bestBacktrack) <= 1e-3 && dist < bestDist)) {
        bestBacktrack = backtrack;
        bestDist = dist;
        bestX = candidate;
      }
    }
    if (bestBacktrack < Infinity) return bestX;

    // All nearby lanes are taken. Continue beyond the outer edge instead
    // of falling back to the blocked column through a card or bridge.
    const edge = toward < 0 ? merged[0]?.left : merged.at(-1)?.right;
    let outside = edge ?? fromX;
    while (!columnFree(columns, outside, toRow, fromRow)) outside += toward * laneSpacing;
    return outside;
  }

  const roomy = pick(laneSpacing);
  // A compact row can have safe gaps narrower than a full lane. Try those
  // before routing around the entire row.
  const x = roomy >= lo && roomy <= hi ? roomy : pick(minClearance);
  reserveColumn(columns, x, toRow, fromRow);
  return x;
}

function isClearX(rows: Map<number, Span[]>, x: number, toRow: number, fromRow: number) {
  const minX = x - minClearance;
  const maxX = x + minClearance;
  for (let g = toRow; g <= fromRow; g++) {
    const row = rows.get(g);
    if (!row?.length) continue;
    let low = 0;
    let high = row.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (row[mid].right <= minX) low = mid + 1;
      else high = mid;
    }
    if (low < row.length && row[low].left < maxX) return false;
  }
  return true;
}

function separateCrossings(connectors: Connector[]) {
  type Vertical = { x: number; top: number; bottom: number; family: Connector };
  const bandHeight = 128;
  const gap = 3;
  const clearance = 8;
  const bands = new Map<number, Vertical[]>();
  for (const family of connectors) {
    for (const [a, b] of [...family.paths, ...family.dashedPaths]) {
      if (a.x !== b.x || a.y === b.y) continue;
      const top = Math.min(a.y, b.y);
      const bottom = Math.max(a.y, b.y);
      const first = Math.floor(top / bandHeight);
      const last = Math.floor(bottom / bandHeight);
      // Very long irregular-generation trunks retain their original stroke.
      if (last - first > 64) continue;
      const vertical = { x: a.x, top, bottom, family };
      for (let band = first; band <= last; band++) {
        const entries = bands.get(band) ?? [];
        entries.push(vertical);
        bands.set(band, entries);
      }
    }
  }
  for (const entries of bands.values()) entries.sort((a, b) => a.x - b.x);

  let checks = 0;
  for (const family of connectors) {
    const paths: Point[][] = [];
    const junctions = new Map<number, number[]>();
    for (const path of family.paths) for (const point of path) {
      const points = junctions.get(point.y) ?? [];
      points.push(point.x);
      junctions.set(point.y, points);
    }
    for (const points of junctions.values()) points.sort((a, b) => a - b);
    for (const path of family.paths) {
      const [a, b] = path;
      if (a.y !== b.y || Math.abs(a.x - b.x) <= 2 * clearance || checks >= 250_000) {
        paths.push(path);
        continue;
      }
      const left = Math.min(a.x, b.x);
      const right = Math.max(a.x, b.x);
      const entries = bands.get(Math.floor(a.y / bandHeight)) ?? [];
      let low = 0;
      let high = entries.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (entries[mid].x <= left + clearance) low = mid + 1;
        else high = mid;
      }
      const crossings: number[] = [];
      for (let index = low; index < entries.length && entries[index].x < right - clearance && checks < 250_000; index++) {
        checks++;
        const vertical = entries[index];
        if (vertical.top + clearance >= a.y || vertical.bottom - clearance <= a.y ||
          Math.abs(vertical.x - family.junction.x) <= clearance ||
          family.members.some(id => vertical.family.memberSet.has(id))) continue;
        const points = junctions.get(a.y)!;
        let first = 0;
        let last = points.length;
        while (first < last) {
          const mid = (first + last) >>> 1;
          if (points[mid] < vertical.x - clearance) first = mid + 1;
          else last = mid;
        }
        if (first < points.length && points[first] <= vertical.x + clearance) continue;
        if (crossings.length === 0 || vertical.x - crossings[crossings.length - 1] >= 2 * gap + 2) {
          crossings.push(vertical.x);
        }
      }
      if (!crossings.length) {
        paths.push(path);
        continue;
      }
      let start = left;
      for (const x of crossings) {
        paths.push([{ x: start, y: a.y }, { x: x - gap, y: a.y }]);
        start = x + gap;
      }
      paths.push([{ x: start, y: a.y }, { x: right, y: a.y }]);
    }
    family.paths = paths;
  }
}

export function routeUnions(layout: Layout, cardWidth: number, cardHeight: number,
  captionFor?: (union: Union, maxWidth?: number) => MarriageCaption) {
  const pairOwners = new Map<string, Union>();
  for (const union of layout.unions) {
    if (union.adults.length !== 2) continue;
    const key = pairKey(union.adults);
    const owner = pairOwners.get(key);
    if (!owner || (union.married && !owner.married)) pairOwners.set(key, union);
  }

  const joined = new Set<Union>();
  const joinedCounts = new Map<number, number>();
  for (const union of pairOwners.values()) {
    if (!union.married) continue;
    const [left, right] = union.adults;
    const a = layout.nodes[left];
    const b = layout.nodes[right];
    if (a.generation !== b.generation || Math.abs(Math.abs(a.x - b.x) - cardWidth) > maxJoinedGap) continue;
    joined.add(union);
    for (const i of union.adults) joinedCounts.set(i, (joinedCounts.get(i) ?? 0) + 1);
  }

  const adultPorts = new Map<TreeNode, Port[]>();
  const childPorts = new Map<TreeNode, Port[]>();
  const routes: Route[] = layout.unions.map(union => {
    const adults = union.adults.map(i => layout.nodes[i]);
    const children = union.children.map(i => layout.nodes[i]);
    const gap = adults.length === 2 ? Math.abs(adults[0].x - adults[1].x) - cardWidth : -1;
    const bridge = !union.married && gap >= 0 && gap <= maxPairGap && adults[0].generation === adults[1].generation
      && pairOwners.get(pairKey(union.adults)) === union;
    const kind = joined.has(union) ? 'joined' : bridge ? 'bridge' : 'bus';
    const origin = middle(span(adults.length ? adults : children));
    const destination = children.length ? middle(span(children)) : origin;
    const from = adults.map(node => ({ node, x: node.x, toward: destination }));
    const to = children.map(node => ({ node, x: node.x, toward: origin }));
    if (kind === 'bus') register(from, adultPorts);
    register(to, childPorts);
    const sharesCard = kind === 'joined' && union.adults.some(i => (joinedCounts.get(i) ?? 0) > 1);
    const caption = union.married && adults.length > 1
      ? captionFor?.(union, sharesCard ? cardWidth - laneSpacing - maxJoinedGap : undefined) : undefined;
    return { union, adults: from, children: to, kind, caption };
  });
  spacePorts(adultPorts, cardWidth);
  spacePorts(childPorts, cardWidth);
  const { positions: trunks, columns } = spaceTrunks(routes, cardWidth);

  const occupied = occupiedRows(layout.nodes, routes, cardWidth);
  const blockedCache = new Map<string, Span[]>();

  const corridors = new Map<number, Corridor>();
  function corridorAt(row: number) {
    const corridor = corridors.get(row) ?? { adult: [], child: [], joinedCaptions: [], captions: [] };
    corridors.set(row, corridor);
    return corridor;
  }

  const planned = routes.map(route => {
    const { adults, children, kind, caption } = route;
    const adultSpan = span(adults);
    const x = trunks.get(route)!;
    const row = adults.reduce((bottom, port) => Math.max(bottom, port.node.generation), -Infinity);
    let parent: Bus | undefined;
    const adultJogs = new Map<Port, { jog: Bus; dropX: number }>();
    if (adults.length && kind === 'bus') {
      const attachments: number[] = [];
      let left = x;
      let right = x;
      for (const adult of adults) {
        let dropX = adult.x;
        if (adult.node.generation < row && !isClearX(occupied, adult.x, adult.node.generation + 1, row)) {
          dropX = findRiserX(occupied, columns, row, adult.node.generation + 1, adult.x,
            { left: x, right: x }, blockedCache);
          const jog: Bus = {
            left: Math.min(adult.x, dropX), right: Math.max(adult.x, dropX),
            row: adult.node.generation, lane: 0, origin: dropX, attachments: [adult.x],
          };
          corridorAt(adult.node.generation).adult.push(jog);
          adultJogs.set(adult, { jog, dropX });
        }
        attachments.push(dropX);
        left = Math.min(left, dropX);
        right = Math.max(right, dropX);
      }
      parent = { left, right, row, lane: 0, origin: x, attachments };
      corridorAt(row).adult.push(parent);
    }
    let captionLane: CaptionLane | undefined;
    if (caption) {
      captionLane = { row, left: x - caption.width / 2, right: x + caption.width / 2, lane: 0, caption };
      const corridor = corridorAt(row);
      (kind === 'joined' ? corridor.joinedCaptions : corridor.captions).push(captionLane);
    }
    const childRows = new Map<number, Port[]>();
    for (const child of children) {
      const childRow = child.node.generation - 1;
      const ports = childRows.get(childRow) ?? [];
      ports.push(child);
      childRows.set(childRow, ports);
    }
    const branches: ChildBus[] = [];
    let sameCorridorBranch: ChildBus | undefined;
    const riserXs: number[] = [];
    for (const [childRow, ports] of childRows) {
      const portSpan = span(ports);
      if (adults.length && (childRow < row ||
        (childRow > row && !isClearX(occupied, x, row + 1, childRow)))) {
        // A link can skip rows in either direction when relatives are reached
        // at different depths. Turn in the parent corridor before crossing them.
        const riserX = findRiserX(occupied, columns,
          Math.max(row, childRow), Math.min(row, childRow) + 1, x, portSpan, blockedCache);
        const bus: ChildBus = {
          left: Math.min(portSpan.left, riserX), right: Math.max(portSpan.right, riserX),
          row: childRow, lane: 0, ports, origin: riserX, attachments: ports.map(port => port.x), riserX,
        };
        branches.push(bus);
        corridorAt(childRow).child.push(bus);
        riserXs.push(riserX);
      } else {
        const bus: ChildBus = {
          left: Math.min(portSpan.left, x), right: Math.max(portSpan.right, x),
          row: childRow, lane: 0, ports, origin: x, attachments: ports.map(port => port.x),
        };
        branches.push(bus);
        corridorAt(childRow).child.push(bus);
        if (childRow === row) sameCorridorBranch = bus;
      }
    }
    let detour: Bus | undefined;
    let dedicatedDetour = false;
    if (riserXs.length) {
      if (sameCorridorBranch) {
        for (const riserX of riserXs) {
          sameCorridorBranch.left = Math.min(sameCorridorBranch.left, riserX);
          sameCorridorBranch.right = Math.max(sameCorridorBranch.right, riserX);
          sameCorridorBranch.attachments.push(riserX);
        }
        detour = sameCorridorBranch;
      } else {
        detour = {
          left: Math.min(x, ...riserXs), right: Math.max(x, ...riserXs),
          row, lane: 0, origin: x, attachments: riserXs,
        };
        corridorAt(row).child.push(detour);
        dedicatedDetour = true;
      }
    }
    return { route, x, parent, adultJogs, branches, detour, dedicatedDetour, adultSpan, captionLane };
  });

  let firstRow = 0;
  let lastRow = 0;
  const baseY = new Map<number, number>();
  for (const node of layout.nodes) {
    firstRow = Math.min(firstRow, node.generation);
    lastRow = Math.max(lastRow, node.generation);
    baseY.set(node.generation, node.y);
  }
  const extra = new Map<number, number>();
  const rowBands = new Map<number, {
    joinedHeight: number; joinedPitch: number; adultHeight: number; captionPitch: number; captionLanes: number;
  }>();
  const captionPitch = (captions: CaptionLane[]) =>
    captions.reduce((height, lane) => Math.max(height, lane.caption.height + 8), 0);
  for (const [row, corridor] of corridors) {
    const adultLanes = assignLanes(corridor.adult);
    const childLanes = assignLanes(corridor.child);
    orderLanes(corridor.adult, adultLanes);
    orderLanes(corridor.child, childLanes);
    const joinedLanes = assignLanes(corridor.joinedCaptions);
    const captionLanes = assignLanes(corridor.captions);
    const joinedPitch = captionPitch(corridor.joinedCaptions);
    const fallbackPitch = captionPitch(corridor.captions);
    const joinedHeight = joinedLanes * joinedPitch;
    const adultHeight = adultLanes * laneSpacing;
    rowBands.set(row, { joinedHeight, joinedPitch, adultHeight, captionPitch: fallbackPitch, captionLanes });
    const upper = baseY.get(row);
    const lower = baseY.get(row + 1);
    if (upper === undefined || lower === undefined) continue;
    // Reserve separate lanes at each edge of the gap, with a full lane between the two sets.
    const needed = 2 * laneMargin + joinedHeight + adultHeight + (childLanes - 1) * laneSpacing
      + (captionLanes ? captionLanes * fallbackPitch + laneSpacing : 0);
    extra.set(row, Math.max(0, needed - (lower - upper - cardHeight)));
  }

  const offsets = new Map<number, number>([[0, 0]]);
  for (let row = 1; row <= lastRow; row++) {
    offsets.set(row, offsets.get(row - 1)! + (extra.get(row - 1) ?? 0));
  }
  for (let row = -1; row >= firstRow; row--) {
    offsets.set(row, offsets.get(row + 1)! - (extra.get(row) ?? 0));
  }
  const rowY = (row: number) => baseY.get(row)! + offsets.get(row)!;
  const nodes = layout.nodes.map(node => ({ ...node, y: rowY(node.generation) }));
  const halfCard = cardHeight / 2;
  const bendAt = (bus: Bus) => {
    if (baseY.has(bus.row + 1)) return rowY(bus.row + 1) - halfCard - laneMargin - bus.lane * laneSpacing;
    const band = rowBands.get(bus.row);
    const below = rowY(bus.row) + halfCard + laneMargin + (band
      ? band.joinedHeight + band.adultHeight + (band.captionLanes ? band.captionLanes * band.captionPitch + laneSpacing : 0)
      : 0);
    return below + bus.lane * laneSpacing;
  };
  const connectors: Connector[] = planned.map(({ route, x, parent, adultJogs, branches, detour, dedicatedDetour, adultSpan, captionLane }) => {
    const { adults, children, union, kind } = route;
    const joined = kind === 'joined';
    const bridge: Bridge | undefined = kind === 'bridge' ? {
      left: adultSpan.left + cardWidth / 2, right: adultSpan.right - cardWidth / 2,
      y: rowY(adults[0].node.generation), generation: adults[0].node.generation,
    } : undefined;
    const y = joined ? rowY(adults[0].node.generation) + halfCard : bridge ? bridge.y : parent
      ? rowY(parent.row) + halfCard + laneMargin + rowBands.get(parent.row)!.joinedHeight + parent.lane * laneSpacing
      : branches.reduce((top, bus) => Math.min(top, bendAt(bus)), Infinity);
    let marriageLabel: MarriageLabel | undefined;
    if (captionLane) {
      const { row, lane, left, right, caption } = captionLane;
      const { joinedHeight, joinedPitch, adultHeight, captionPitch } = rowBands.get(row)!;
      const attached = joined && lane === 0;
      const offset = joined ? joinedCaptionMargin + lane * joinedPitch
        : laneMargin + joinedHeight + adultHeight + lane * captionPitch;
      const top = rowY(row) + halfCard + offset;
      marriageLabel = { left, right, top, bottom: top + caption.height, lines: caption.lines, attached };
    }
    const paths: Point[][] = [];
    const dashedPaths: Point[][] = [];
    const unionUncertain = Boolean(union.uncertain);
    const uncertainChildKeys = new Set((union.uncertainChildren ?? []).map(i => layout.nodes[i]?.key));
    const pushPath = (segment: Point[], dashed: boolean) => {
      (dashed ? dashedPaths : paths).push(segment);
    };
    if (parent) {
      pushPath([{ x: parent.left, y }, { x: parent.right, y }], unionUncertain);
      for (const adult of adults) {
        const startY = rowY(adult.node.generation) + halfCard;
        const entry = adultJogs.get(adult);
        if (entry) {
          const { jog, dropX } = entry;
          const jogY = rowY(jog.row) + halfCard + laneMargin + rowBands.get(jog.row)!.joinedHeight + jog.lane * laneSpacing;
          pushPath([{ x: adult.x, y: startY }, { x: adult.x, y: jogY }], unionUncertain);
          pushPath([{ x: jog.left, y: jogY }, { x: jog.right, y: jogY }], unionUncertain);
          pushPath([{ x: dropX, y: jogY }, { x: dropX, y }], unionUncertain);
        } else {
          pushPath([{ x: adult.x, y: startY }, { x: adult.x, y }], unionUncertain);
        }
      }
    }
    let top = y;
    let bottom = y;
    const detourY = detour ? bendAt(detour) : undefined;
    if (detour && detourY !== undefined) {
      bottom = Math.max(bottom, detourY);
      if (dedicatedDetour) {
        const detourPorts = branches.filter(b => b.riserX !== undefined).flatMap(b => b.ports);
        const detourUncertain = unionUncertain
          || (detourPorts.length > 0 && detourPorts.every(c => uncertainChildKeys.has(c.node.key)));
        pushPath([{ x: detour.left, y: detourY }, { x: detour.right, y: detourY }], detourUncertain);
      }
    }
    for (const bus of branches) {
      const bend = bendAt(bus);
      const allUncertain = unionUncertain || (bus.ports.length > 0 && bus.ports.every(c => uncertainChildKeys.has(c.node.key)));
      if (bus.riserX !== undefined && detourY !== undefined) {
        pushPath([{ x: bus.riserX, y: bend }, { x: bus.riserX, y: detourY }], allUncertain);
      } else {
        top = Math.min(top, bend);
        bottom = Math.max(bottom, bend);
      }
      pushPath([{ x: bus.left, y: bend }, { x: bus.right, y: bend }], allUncertain);
      for (const child of bus.ports) {
        const childDashed = unionUncertain || uncertainChildKeys.has(child.node.key);
        pushPath([{ x: child.x, y: bend }, { x: child.x, y: rowY(bus.row + 1) - halfCard }], childDashed);
      }
    }
    if (marriageLabel && bottom < marriageLabel.top) marriageLabel.stemFrom = bottom;
    if (top < bottom) pushPath([{ x, y: top }, { x, y: bottom }], unionUncertain);

    const bounds = bridge
      ? { left: bridge.left, top: y - bridgeHalfHeight, right: bridge.right, bottom: y + bridgeHalfHeight }
      : { left: x, top: y, right: x, bottom: y };
    for (const path of [...paths, ...dashedPaths]) for (const p of path) {
      bounds.left = Math.min(bounds.left, p.x);
      bounds.top = Math.min(bounds.top, p.y);
      bounds.right = Math.max(bounds.right, p.x);
      bounds.bottom = Math.max(bounds.bottom, p.y);
    }
    const members = [...adults, ...children].map(port => port.node.key);
    return { members, memberSet: new Set(members), paths, dashedPaths,
      junction: { x, y }, bounds, married: union.married && adults.length > 1, joined, bridge, marriageLabel };
  });
  separateCrossings(connectors);
  return { nodes, connectors };
}
