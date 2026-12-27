// Individual locations can split as soon as their 44 px touch targets fit.
export const MAP_CLUSTER_DISTANCE = 44;
// Two groups need a little more room for their outer rings.
const GROUP_DISTANCE = 48;

/** Group locations at the current projected zoom, keeping marker centres apart.
 * Centroids are weighted by locations, not event or person counts. Neighbour
 * searches use a spatial grid. Unlike connected-component clustering, a chain
 * of nearby towns does not automatically become one large cluster.
 */
export function groupMapLocations<T extends { key: string }>(
  locations: readonly T[],
  project: (location: T) => { x: number; y: number },
): T[][] {
  type Node = { value: T; next?: Node };
  type Group = { x: number; y: number; count: number; head: Node; tail: Node; cell: string };
  const grid = new Map<string, Set<Group>>();
  const groups = new Set<Group>();
  const points = locations.map(value => {
    const { x, y } = project(value);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError('Map locations must project to finite coordinates');
    }
    return { value, x, y };
  }).sort((a, b) => a.x - b.x || a.y - b.y || (a.value.key < b.value.key ? -1 : a.value.key > b.value.key ? 1 : 0));

  for (const point of points) {
    const node: Node = { value: point.value };
    const group: Group = { x: point.x, y: point.y, count: 1, head: node, tail: node, cell: '' };
    // Existing centres are already separated. Each grid query examines a
    // bounded number of neighbours, and each merge removes one existing group.
    while (true) {
      const cellX = Math.floor(group.x / GROUP_DISTANCE);
      const cellY = Math.floor(group.y / GROUP_DISTANCE);
      let nearest: Group | undefined;
      let nearestDistance = GROUP_DISTANCE;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const candidate of grid.get(`${cellX + dx},${cellY + dy}`) ?? []) {
            const separation = Math.hypot(candidate.x - group.x, candidate.y - group.y);
            const threshold = group.count > 1 && candidate.count > 1 ? GROUP_DISTANCE : MAP_CLUSTER_DISTANCE;
            if (separation < threshold && separation < nearestDistance) {
              nearest = candidate;
              nearestDistance = separation;
            }
          }
        }
      }
      if (!nearest) break;
      const bucket = grid.get(nearest.cell)!;
      bucket.delete(nearest);
      if (!bucket.size) grid.delete(nearest.cell);
      groups.delete(nearest);
      const total = group.count + nearest.count;
      group.x = group.x * (group.count / total) + nearest.x * (nearest.count / total);
      group.y = group.y * (group.count / total) + nearest.y * (nearest.count / total);
      group.count = total;
      group.tail.next = nearest.head;
      group.tail = nearest.tail;
    }
    group.cell = `${Math.floor(group.x / GROUP_DISTANCE)},${Math.floor(group.y / GROUP_DISTANCE)}`;
    let bucket = grid.get(group.cell);
    if (!bucket) grid.set(group.cell, bucket = new Set());
    bucket.add(group);
    groups.add(group);
  }
  return Array.from(groups, group => {
    const members: T[] = [];
    let node: Node | undefined = group.head;
    while (node) {
      members.push(node.value);
      node = node.next;
    }
    return members;
  });
}
