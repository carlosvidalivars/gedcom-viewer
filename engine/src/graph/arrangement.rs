mod ancestry;

use super::Union;
use std::collections::{BTreeMap, BTreeSet, HashMap};

const COLUMN: f32 = 300.0;
// Person cards are 258 units wide in the renderer.
const MARRIED_COLUMN: f32 = 260.0;
const FAMILY_GAP: f32 = 56.0;
const CROSSING_COST: f64 = 180.0;

type Links<'a> = BTreeMap<i32, Vec<(&'a [usize], usize)>>;
type BlockOrder = BTreeMap<i32, Vec<(usize, usize)>>;

pub(super) fn positions(
    generations: &[i32],
    unions: &[Union<'_>],
    direct_ancestry: bool,
) -> Vec<f32> {
    let mut groups = Groups::new(generations.len());
    let mut paths = Groups::new(generations.len());
    let mut partners = vec![Vec::new(); generations.len()];
    let mut by_gen: Vec<(i32, usize)> = Vec::with_capacity(4);
    for family in unions
        .iter()
        .filter(|family| family.married)
        .chain(unions.iter().filter(|family| !family.married))
    {
        by_gen.clear();
        for &adult in &family.adults {
            let generation = generations[adult];
            if let Some((_, first_slot)) = by_gen.iter_mut().find(|(g, _)| *g == generation) {
                let first = *first_slot;
                *first_slot = adult;
                groups.join(first, adult);
                // Reserve adjacent slots for marriages first, then by distance to the focus.
                // A person can have at most two adjacent partners in a single row.
                if partners[first].len() < 2
                    && partners[adult].len() < 2
                    && paths.leader(first) != paths.leader(adult)
                {
                    paths.join(first, adult);
                    partners[first].push(adult);
                    partners[adult].push(first);
                }
            } else {
                by_gen.push((generation, adult));
            }
        }
    }
    // Keep siblings who have no partner block together. An adult with a partner
    // stays in that household, even if their siblings occupy the same row.
    let mut available: Vec<_> = (0..generations.len())
        .map(|i| {
            let leader = groups.leader(i);
            groups.size[leader] == 1
        })
        .collect();
    let mut sibling_rank = vec![0; generations.len()];
    for family in unions {
        by_gen.clear();
        for (rank, &child) in family.children.iter().enumerate() {
            let generation = generations[child];
            if !available[child] {
                // Do not group siblings across one who already has a household.
                if let Some(pos) = by_gen.iter().position(|(g, _)| *g == generation) {
                    by_gen.swap_remove(pos);
                }
                continue;
            }
            available[child] = false;
            sibling_rank[child] = rank;
            if let Some((_, first_slot)) = by_gen.iter_mut().find(|(g, _)| *g == generation) {
                let first = *first_slot;
                *first_slot = child;
                groups.join(first, child);
            } else {
                by_gen.push((generation, child));
            }
        }
    }

    let mut rows = BTreeMap::<i32, Vec<usize>>::new();
    let mut blocks: Vec<Vec<usize>> = Vec::new();
    let mut block_id = HashMap::new();
    let mut block_of = vec![0; generations.len()];
    for (i, &generation) in generations.iter().enumerate() {
        let leader = groups.leader(i);
        let id = *block_id.entry(leader).or_insert_with(|| {
            let id = blocks.len();
            blocks.push(Vec::new());
            rows.entry(generation).or_default().push(id);
            id
        });
        blocks[id].push(i);
        block_of[i] = id;
    }

    let mut placed = vec![false; generations.len()];
    for block in &mut blocks {
        if block.len() > 1 {
            if block.iter().any(|&i| !partners[i].is_empty()) {
                order_partners(block, &partners, &mut placed);
            } else {
                block.sort_by_key(|&i| sibling_rank[i]);
            }
        }
    }
    let sibling_order = sibling_block_order(generations, unions, &block_of);

    let mut x = vec![0.0; generations.len()];
    let mut targets = vec![0.0; blocks.len()];
    let mut pools: Vec<Pool> = Vec::new();
    for row in rows.values() {
        pack(row, &blocks, &targets, &mut x, &mut pools);
    }

    let mut links = Links::new();
    for family in unions {
        let Some(&adult) = family.adults.first() else {
            continue;
        };
        let row = generations[adult];
        if family.adults.iter().all(|&a| generations[a] == row) {
            for &child in &family.children {
                if generations[child] == row + 1 {
                    links.entry(row).or_default().push((&family.adults, child));
                }
            }
        }
    }

    let align_index = AlignIndex::new(generations, unions, &block_of);
    let mut best = vec![0.0; generations.len()];
    let mut candidate = vec![0.0; generations.len()];
    let mut best_score = f64::INFINITY;
    let mut rows_scratch = rows.clone();
    let mut align_targets = vec![0.0; blocks.len()];
    let mut align_rank = vec![0; blocks.len()];
    let mut parent_order = Vec::new();
    let mut crossing_edges = Vec::new();
    let mut crossing_targets = Vec::new();
    let mut crossing_counts = Vec::new();
    consider(
        &x,
        &rows,
        &mut rows_scratch,
        &align_index,
        &blocks,
        &sibling_order,
        &mut align_targets,
        &mut align_rank,
        &mut parent_order,
        &mut candidate,
        unions,
        &links,
        &mut crossing_edges,
        &mut crossing_targets,
        &mut crossing_counts,
        &mut best,
        &mut best_score,
        &mut pools,
    );
    let mut sums = vec![0.0; x.len()];
    let mut weights = vec![0.0; x.len()];
    for (above, below) in [
        (3., 1.),
        (1., 3.),
        (3., 1.),
        (1., 3.),
        (2., 2.),
        (2., 2.),
        (2., 2.),
        (2., 2.),
    ] {
        for (i, &position) in x.iter().enumerate() {
            sums[i] = position * 0.6;
            weights[i] = 0.6;
        }
        for family in unions {
            if let Some(parent) = center(&family.adults, &x) {
                for &child in &family.children {
                    sums[child] += parent * above;
                    weights[child] += above;
                }
            }
            if let Some(child) = center(&family.children, &x) {
                for &adult in &family.adults {
                    sums[adult] += child * below;
                    weights[adult] += below;
                }
            }
        }

        for (id, block) in blocks.iter().enumerate() {
            let middle = (block.len() - 1) as f32 * COLUMN / 2.0;
            targets[id] = block
                .iter()
                .enumerate()
                .map(|(slot, &node)| sums[node] / weights[node] + middle - slot as f32 * COLUMN)
                .sum::<f32>()
                / block.len() as f32;
        }
        let mut changed = false;
        for row in rows.values_mut() {
            let mut sorted = true;
            for pair in row.windows(2) {
                if targets[pair[0]].total_cmp(&targets[pair[1]])
                    == std::cmp::Ordering::Greater
                {
                    sorted = false;
                    break;
                }
            }
            if !sorted {
                row.sort_by(|&a, &b| targets[a].total_cmp(&targets[b]));
                changed = true;
            }
            changed |= pack(row, &blocks, &targets, &mut x, &mut pools);
        }
        if changed {
            consider(
                &x,
                &rows,
                &mut rows_scratch,
                &align_index,
                &blocks,
                &sibling_order,
                &mut align_targets,
                &mut align_rank,
                &mut parent_order,
                &mut candidate,
                unions,
                &links,
                &mut crossing_edges,
                &mut crossing_targets,
                &mut crossing_counts,
                &mut best,
                &mut best_score,
                &mut pools,
            );
        }
    }

    // Sweep each half away from the central row so neighboring family blocks
    // follow the order of their connections in the already arranged row.
    for _ in 0..3 {
        let mut changed = false;
        for (&generation, layer) in links.range(..0).rev() {
            if let Some(row) = rows.get_mut(&generation) {
                changed |= order_layer(
                    row,
                    &blocks,
                    layer,
                    true,
                    &mut x,
                    &mut targets,
                    &mut sums,
                    &mut weights,
                    &mut pools,
                );
            }
        }
        for (&generation, layer) in links.range(0..) {
            if let Some(row) = rows.get_mut(&(generation + 1)) {
                changed |= order_layer(
                    row,
                    &blocks,
                    layer,
                    false,
                    &mut x,
                    &mut targets,
                    &mut sums,
                    &mut weights,
                    &mut pools,
                );
            }
        }
        if changed {
            consider(
                &x,
                &rows,
                &mut rows_scratch,
                &align_index,
                &blocks,
                &sibling_order,
                &mut align_targets,
                &mut align_rank,
                &mut parent_order,
                &mut candidate,
                unions,
                &links,
                &mut crossing_edges,
                &mut crossing_targets,
                &mut crossing_counts,
                &mut best,
                &mut best_score,
                &mut pools,
            );
        }
    }
    if !direct_ancestry {
        align_descendant_blocks(
            &mut rows,
            &blocks,
            &block_of,
            &sibling_order,
            links.range(..0),
            &mut best,
            &mut pools,
        );
    }
    compact_married_partners(&blocks, unions, &mut best);
    if direct_ancestry {
        ancestry::pack_ancestors(&rows, &blocks, &links, &mut best);
    }
    if !ancestry::pack_descendants(&rows, &blocks, &links, &mut best) {
        align_descendant_blocks(
            &mut rows,
            &blocks,
            &block_of,
            &sibling_order,
            links.range(0..),
            &mut best,
            &mut pools,
        );
        compact_married_partners(&blocks, unions, &mut best);
    }
    best
}

#[allow(clippy::too_many_arguments)]
fn consider(
    positions: &[f32],
    rows: &BTreeMap<i32, Vec<usize>>,
    rows_scratch: &mut BTreeMap<i32, Vec<usize>>,
    align_index: &AlignIndex,
    blocks: &[Vec<usize>],
    sibling_order: &BlockOrder,
    align_targets: &mut [f32],
    align_rank: &mut [usize],
    parent_order: &mut Vec<(usize, usize)>,
    candidate: &mut Vec<f32>,
    unions: &[Union<'_>],
    links: &Links<'_>,
    crossing_edges: &mut Vec<(f32, f32)>,
    crossing_targets: &mut Vec<f32>,
    crossing_counts: &mut Vec<usize>,
    best: &mut Vec<f32>,
    best_score: &mut f64,
    pools: &mut Vec<Pool>,
) {
    candidate.copy_from_slice(positions);
    for (&generation, row) in rows {
        let dst = rows_scratch.get_mut(&generation).unwrap();
        dst.clear();
        dst.extend_from_slice(row);
    }
    align_blocks(
        align_index,
        rows_scratch,
        blocks,
        sibling_order,
        align_targets,
        align_rank,
        parent_order,
        candidate,
        pools,
    );
    // Keep long connectors costly even when the endpoint order looks better.
    let score = cost(unions, candidate)
        + CROSSING_COST
            * crossings(
                links,
                candidate,
                crossing_edges,
                crossing_targets,
                crossing_counts,
            ) as f64;
    if score < *best_score {
        *best_score = score;
        std::mem::swap(best, candidate);
    }
}

fn compact_married_partners(blocks: &[Vec<usize>], unions: &[Union<'_>], x: &mut [f32]) {
    let married: BTreeSet<_> = unions
        .iter()
        .filter(|family| family.married && family.adults.len() == 2)
        .map(|family| {
            let a = family.adults[0];
            let b = family.adults[1];
            (a.min(b), a.max(b))
        })
        .collect();
    if married.is_empty() {
        return;
    }
    for block in blocks {
        let mut reduction = 0.0;
        let mut prev_x = x[block[0]];
        for (&a, &b) in block.iter().zip(block.iter().skip(1)) {
            let current_x = x[b];
            if married.contains(&(a.min(b), a.max(b))) {
                reduction += (current_x - prev_x - MARRIED_COLUMN).max(0.0);
            }
            prev_x = current_x;
            x[b] -= reduction;
        }
        // Shrinking around the existing center keeps neighboring households clear.
        if reduction > 0.0 {
            for &person in block {
                x[person] += reduction / 2.0;
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn order_layer(
    row: &mut [usize],
    blocks: &[Vec<usize>],
    links: &[(&[usize], usize)],
    parents: bool,
    x: &mut [f32],
    targets: &mut [f32],
    sums: &mut [f32],
    weights: &mut [f32],
    pools: &mut Vec<Pool>,
) -> bool {
    for &i in row.iter().flat_map(|&id| &blocks[id]) {
        sums[i] = x[i] * 0.15;
        weights[i] = 0.15;
    }
    for &(adults, child) in links {
        if parents {
            for &adult in adults {
                sums[adult] += x[child];
                weights[adult] += 1.0;
            }
        } else {
            sums[child] += center(adults, x).unwrap();
            weights[child] += 1.0;
        }
    }
    for &id in row.iter() {
        let block = &blocks[id];
        targets[id] = block.iter().map(|&i| sums[i] / weights[i]).sum::<f32>() / block.len() as f32;
    }
    let mut sorted = true;
    for pair in row.windows(2) {
        if targets[pair[0]].total_cmp(&targets[pair[1]]) == std::cmp::Ordering::Greater {
            sorted = false;
            break;
        }
    }
    if !sorted {
        row.sort_by(|&a, &b| targets[a].total_cmp(&targets[b]));
    }
    let packed = pack(row, blocks, targets, x, pools);
    !sorted || packed
}

fn crossings(
    links: &Links<'_>,
    x: &[f32],
    edges: &mut Vec<(f32, f32)>,
    targets: &mut Vec<f32>,
    counts: &mut Vec<usize>,
) -> usize {
    links
        .values()
        .map(|layer| {
            edges.clear();
            targets.clear();
            edges.reserve(layer.len());
            targets.reserve(layer.len());
            for &(adults, child) in layer {
                let origin = center(adults, x).unwrap();
                let target = x[child];
                edges.push((origin, target));
                targets.push(target);
            }
            targets.sort_by(f32::total_cmp);
            targets.dedup();
            // Sorting ties by the target excludes connections with a shared origin.
            edges.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
            counts.clear();
            counts.resize(targets.len() + 1, 0);
            let mut total = 0;
            for (seen, &(_, target)) in edges.iter().enumerate() {
                let mut rank = targets.partition_point(|&p| p < target) + 1;
                let mut prefix = rank;
                let mut at_or_before = 0;
                while prefix > 0 {
                    at_or_before += counts[prefix];
                    prefix &= prefix - 1;
                }
                total += seen - at_or_before;
                while rank < counts.len() {
                    counts[rank] += 1;
                    rank += rank & rank.wrapping_neg();
                }
            }
            total
        })
        .sum()
}

fn sibling_block_order(
    generations: &[i32],
    unions: &[Union<'_>],
    block_of: &[usize],
) -> BlockOrder {
    let mut order = BlockOrder::new();
    for family in unions.iter().filter(|family| family.children.len() > 1) {
        let mut previous = HashMap::new();
        for &child in &family.children {
            let row = generations[child];
            let block = block_of[child];
            if let Some(before) = previous.insert(row, block) {
                if before != block {
                    order.entry(row).or_default().push((before, block));
                }
            }
        }
    }
    order
}

fn align_descendant_blocks<'a>(
    rows: &mut BTreeMap<i32, Vec<usize>>,
    blocks: &[Vec<usize>],
    block_of: &[usize],
    sibling_order: &BlockOrder,
    links: impl Iterator<Item = (&'a i32, &'a Vec<(&'a [usize], usize)>)>,
    x: &mut [f32],
    pools: &mut Vec<Pool>,
) {
    let mut attachments = vec![(0.0, 0.0, 0); blocks.len()];
    let mut origins = vec![0.0; blocks.len()];
    let mut targets = vec![0.0; blocks.len()];
    let mut rank = vec![0; blocks.len()];
    // Use the final parent positions so a change in one row carries down to its descendants.
    for (&parent_row, layer) in links {
        let generation = parent_row + 1;
        let row = rows.get_mut(&generation).unwrap();
        for &(adults, child) in layer {
            let (parent_x, child_x, count) = &mut attachments[block_of[child]];
            *parent_x += center(adults, x).unwrap();
            *child_x += x[child];
            *count += 1;
        }
        for &block in row.iter() {
            let current = center(&blocks[block], x).unwrap();
            let (parent_x, child_x, count) = attachments[block];
            origins[block] = current;
            targets[block] = current;
            if count > 0 {
                origins[block] = parent_x / count as f32;
                // Align the child within its block, which can also include a partner.
                targets[block] += (parent_x - child_x) / count as f32;
            }
        }
        row.sort_by(|&a, &b| {
            origins[a]
                .total_cmp(&origins[b])
                .then_with(|| x[blocks[a][0]].total_cmp(&x[blocks[b][0]]))
        });
        if let Some(order) = sibling_order.get(&generation) {
            enforce_order(row, order, &[], &mut rank);
        }
        pack(row, blocks, &targets, x, pools);
    }
}

struct AlignIndex {
    parent_blocks: Vec<Vec<usize>>,
    couples: BTreeMap<i32, Vec<(usize, usize)>>,
}

impl AlignIndex {
    fn new(generations: &[i32], unions: &[Union<'_>], block_of: &[usize]) -> Self {
        let mut parent_blocks = vec![Vec::new(); generations.len()];
        let mut couples = BTreeMap::<i32, Vec<(usize, usize)>>::new();
        for family in unions {
            if let &[a, b] = family.adults.as_slice() {
                if generations[a] == generations[b] {
                    couples.entry(generations[a]).or_default().push((a, b));
                }
            }
            for &child in &family.children {
                for &adult in &family.adults {
                    let block = block_of[adult];
                    if generations[adult] + 1 == generations[child]
                        && !parent_blocks[child].contains(&block)
                    {
                        parent_blocks[child].push(block);
                    }
                }
            }
        }
        Self {
            parent_blocks,
            couples,
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn align_blocks(
    index: &AlignIndex,
    rows: &mut BTreeMap<i32, Vec<usize>>,
    blocks: &[Vec<usize>],
    sibling_order: &BlockOrder,
    targets: &mut [f32],
    rank: &mut [usize],
    parent_order: &mut Vec<(usize, usize)>,
    x: &mut [f32],
    pools: &mut Vec<Pool>,
) {
    for (id, block) in blocks.iter().enumerate() {
        targets[id] = center(block, x).unwrap();
    }
    // Fix younger rows first so each older row follows the final spouse order.
    for (&generation, row) in rows.iter_mut().rev() {
        parent_order.clear();
        for &(a, b) in index.couples.get(&(generation + 1)).into_iter().flatten() {
            let (left, right) = if x[a] < x[b] { (a, b) } else { (b, a) };
            let (left, right) = (&index.parent_blocks[left], &index.parent_blocks[right]);
            for &before in left.iter().filter(|block| !right.contains(block)) {
                for &after in right.iter().filter(|block| !left.contains(block)) {
                    parent_order.push((before, after));
                }
            }
        }
        let sibling_order = sibling_order
            .get(&generation)
            .map(Vec::as_slice)
            .unwrap_or_default();
        if parent_order.is_empty() && sibling_order.is_empty() {
            continue;
        }

        row.sort_by(|&a, &b| targets[a].total_cmp(&targets[b]));
        if enforce_order(row, sibling_order, parent_order, rank) {
            pack(row, blocks, targets, x, pools);
        }
    }
}

fn enforce_order(
    row: &mut [usize],
    sibling_order: &[(usize, usize)],
    parent_order: &[(usize, usize)],
    rank: &mut [usize],
) -> bool {
    for (index, &block) in row.iter().enumerate() {
        rank[block] = index;
    }
    if sibling_order
        .iter()
        .chain(parent_order)
        .all(|&(before, after)| rank[before] < rank[after])
    {
        return false;
    }
    let mut successors = vec![Vec::new(); row.len()];
    let mut incoming = vec![[0, 0]; row.len()];
    for (kind, edges) in [sibling_order, parent_order].into_iter().enumerate() {
        for &(before, after) in edges {
            successors[rank[before]].push((rank[after], kind));
            incoming[rank[after]][kind] += 1;
        }
    }
    // Follow both orders where possible. When constraints conflict, prioritize
    // siblings, then use the position in the original row to break ties.
    let priority =
        |index: usize, [siblings, parents]: [usize; 2]| (siblings != 0, parents != 0, index);
    let mut pending: BTreeSet<_> = (0..row.len())
        .map(|index| priority(index, incoming[index]))
        .collect();
    let mut ordered = Vec::with_capacity(row.len());
    while let Some((_, _, index)) = pending.pop_first() {
        ordered.push(row[index]);
        for &(after, kind) in &successors[index] {
            let previous = priority(after, incoming[after]);
            incoming[after][kind] -= 1;
            if incoming[after][kind] == 0 && pending.remove(&previous) {
                pending.insert(priority(after, incoming[after]));
            }
        }
    }
    row.copy_from_slice(&ordered);
    true
}

fn order_partners(block: &mut Vec<usize>, partners: &[Vec<usize>], placed: &mut [bool]) {
    let mut ordered = Vec::with_capacity(block.len());
    for &member in block.iter() {
        if placed[member] {
            continue;
        }
        let mut end = member;
        let mut previous = None;
        while partners[end].len() == 2 {
            let next = *partners[end]
                .iter()
                .find(|&&i| Some(i) != previous)
                .unwrap();
            previous = Some(end);
            end = next;
        }
        let first = ordered.len();
        let mut current = Some(end);
        let mut previous = None;
        while let Some(person) = current {
            ordered.push(person);
            placed[person] = true;
            current = partners[person]
                .iter()
                .copied()
                .find(|&i| Some(i) != previous);
            previous = Some(person);
        }
        if ordered[first] > *ordered.last().unwrap() {
            ordered[first..].reverse();
        }
    }
    *block = ordered;
}

fn center(nodes: &[usize], x: &[f32]) -> Option<f32> {
    let first = *nodes.first()?;
    let (left, right) = nodes
        .iter()
        .fold((x[first], x[first]), |(left, right), &i| {
            (left.min(x[i]), right.max(x[i]))
        });
    Some((left + right) / 2.0)
}

fn cost(unions: &[Union<'_>], x: &[f32]) -> f64 {
    unions
        .iter()
        .map(|family| {
            let members = family.adults.iter().chain(&family.children);
            let (left, right) = members
                .fold((f32::INFINITY, f32::NEG_INFINITY), |(left, right), &i| {
                    (left.min(x[i]), right.max(x[i]))
                });
            let span = f64::from(right - left);
            span * (1.0 + span / f64::from(COLUMN * 12.0))
        })
        .sum()
}

struct Pool {
    start: usize,
    total: f32,
    weight: f32,
}

impl Pool {
    fn mean(&self) -> f32 {
        self.total / self.weight
    }
}

// Fit preferred positions while enforcing a full card slot between neighbors.
// Pooling adjacent groups lets a narrow row sit above its own branch.
fn pack(
    row: &[usize],
    blocks: &[Vec<usize>],
    targets: &[f32],
    x: &mut [f32],
    pools: &mut Vec<Pool>,
) -> bool {
    pools.clear();
    let mut first = 0.0;
    for (start, &id) in row.iter().enumerate() {
        let weight = blocks[id].len() as f32;
        let middle = first + (weight - 1.0) * COLUMN / 2.0;
        let total = (targets[id] - middle) * weight;
        pools.push(Pool {
            start,
            total,
            weight,
        });
        first += weight * COLUMN + FAMILY_GAP;
        while pools.len() >= 2 {
            let len = pools.len();
            if pools[len - 2].mean() <= pools[len - 1].mean() {
                break;
            }
            let right = pools.pop().unwrap();
            let left = pools.last_mut().unwrap();
            left.total += right.total;
            left.weight += right.weight;
        }
    }
    let mut changed = false;
    let mut slot = 0.0;
    for (index, pool) in pools.iter().enumerate() {
        let end = pools.get(index + 1).map_or(row.len(), |next| next.start);
        let offset = pool.mean();
        for &id in &row[pool.start..end] {
            for &node in &blocks[id] {
                let value = offset + slot;
                if x[node].to_bits() != value.to_bits() {
                    changed = true;
                    x[node] = value;
                }
                slot += COLUMN;
            }
            slot += FAMILY_GAP;
        }
    }
    changed
}

struct Groups {
    parents: Vec<usize>,
    size: Vec<usize>,
}

impl Groups {
    fn new(count: usize) -> Self {
        Self {
            parents: (0..count).collect(),
            size: vec![1; count],
        }
    }

    fn leader(&mut self, mut i: usize) -> usize {
        while self.parents[i] != i {
            self.parents[i] = self.parents[self.parents[i]];
            i = self.parents[i];
        }
        i
    }

    fn join(&mut self, a: usize, b: usize) {
        let (mut a, mut b) = (self.leader(a), self.leader(b));
        if a == b {
            return;
        }
        if self.size[a] < self.size[b] {
            std::mem::swap(&mut a, &mut b);
        }
        self.parents[b] = a;
        self.size[a] += self.size[b];
    }
}
