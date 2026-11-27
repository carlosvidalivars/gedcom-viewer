use super::{COLUMN, FAMILY_GAP, Links, center, pack};
use std::collections::{BTreeMap, VecDeque};

type Span = (f32, f32);

#[derive(Default)]
struct Contour {
    rows: VecDeque<Span>,
    offset: f32,
}

impl Contour {
    fn clearance_from(&self, right: &Self) -> f32 {
        self.rows
            .iter()
            .zip(&right.rows)
            .map(|(&(_, left_end), &(right_start, _))| {
                left_end + self.offset + COLUMN + FAMILY_GAP - right_start - right.offset
            })
            .fold(f32::NEG_INFINITY, f32::max)
    }

    fn merge(mut self, mut other: Self) -> Self {
        // Retain the longer contour so merging a small branch into a deep one
        // only updates the rows where both have people.
        if self.rows.len() < other.rows.len() {
            std::mem::swap(&mut self, &mut other);
        }
        let shift = other.offset - self.offset;
        for ((left, right), (other_left, other_right)) in self.rows.iter_mut().zip(other.rows) {
            *left = left.min(other_left + shift);
            *right = right.max(other_right + shift);
        }
        self
    }
}

// Pack each older branch around its attachment to the child household. Shared
// ancestors use one attachment for placement and keep every recorded link.
pub(super) fn pack_ancestors(
    rows: &BTreeMap<i32, Vec<usize>>,
    blocks: &[Vec<usize>],
    links: &Links<'_>,
    x: &mut [f32],
) {
    let Some(&[root]) = rows.get(&0).map(Vec::as_slice) else {
        return;
    };
    let mut block_of = vec![0; x.len()];
    for (id, block) in blocks.iter().enumerate() {
        for &person in block {
            block_of[person] = id;
        }
    }

    let mut attached = vec![false; blocks.len()];
    let mut branches = vec![Vec::new(); blocks.len()];
    for (_, layer) in links.range(..0) {
        for &(parents, child) in layer {
            let older = block_of[parents[0]];
            if !attached[older] {
                attached[older] = true;
                branches[block_of[child]].push((older, child));
            }
        }
    }
    // A level-skipping or disconnected branch cannot be placed in this hierarchy.
    if rows
        .range(..0)
        .any(|(_, row)| row.iter().any(|&id| !attached[id]))
    {
        return;
    }

    let mut footprints: Vec<_> = (0..blocks.len()).map(|_| Contour::default()).collect();
    let mut positions = vec![0.0; blocks.len()];
    for (_, row) in rows.range(..=0) {
        for &id in row {
            let anchor = center(&blocks[id], x).unwrap();
            branches[id].sort_by(|&(a, child_a), &(b, child_b)| {
                x[child_a]
                    .total_cmp(&x[child_b])
                    .then_with(|| x[blocks[a][0]].total_cmp(&x[blocks[b][0]]))
            });
            let mut combined = Contour::default();
            let mut total_shift = 0.0;
            for &(older, child) in &branches[id] {
                let mut footprint = std::mem::take(&mut footprints[older]);
                let target = x[child] - anchor;
                let shift = target.max(combined.clearance_from(&footprint));
                positions[older] = shift;
                total_shift += shift - target;
                footprint.offset += shift;
                combined = combined.merge(footprint);
            }
            if !branches[id].is_empty() {
                let correction = total_shift / branches[id].len() as f32;
                combined.offset -= correction;
                for &(older, _) in &branches[id] {
                    positions[older] -= correction;
                }
            }
            let half = (blocks[id].len() - 1) as f32 * COLUMN / 2.0;
            combined
                .rows
                .push_front((-half - combined.offset, half - combined.offset));
            footprints[id] = combined;
        }
    }

    let previous_reach = longest_link(links, x);
    let mut pending = vec![(root, center(&blocks[root], x).unwrap())];
    while let Some((id, anchor)) = pending.pop() {
        let before = center(&blocks[id], x).unwrap();
        for &person in &blocks[id] {
            x[person] += anchor - before;
        }
        pending.extend(
            branches[id]
                .iter()
                .map(|&(older, _)| (older, anchor + positions[older])),
        );
    }
    let reach = longest_link(links, x);
    if reach > previous_reach.max(COLUMN * 12.0) {
        let mut adjusted = x.to_vec();
        shorten_long_routes(rows, blocks, links, &mut adjusted);
        if longest_link(links, &adjusted) < reach {
            x.copy_from_slice(&adjusted);
        }
    }
}

fn longest_link(links: &Links<'_>, x: &[f32]) -> f32 {
    links
        .range(..0)
        .flat_map(|(_, layer)| layer)
        .map(|&(adults, child)| (center(adults, x).unwrap() - x[child]).abs())
        .fold(0.0, f32::max)
}

fn shorten_long_routes(
    rows: &BTreeMap<i32, Vec<usize>>,
    blocks: &[Vec<usize>],
    links: &Links<'_>,
    x: &mut [f32],
) {
    // A deep branch may push a sparse younger row too far out. Bring those
    // positions closer to their links while retaining the contour's row order.
    let rows: Vec<_> = rows
        .range(..0)
        .map(|(_, row)| {
            let mut ordered = row.clone();
            ordered.sort_by(|&a, &b| x[blocks[a][0]].total_cmp(&x[blocks[b][0]]));
            ordered
        })
        .collect();
    let anchor = x.to_vec();
    let mut sums = vec![0.0; x.len()];
    let mut weights = vec![0.0; x.len()];
    let mut targets = vec![0.0; blocks.len()];
    for _ in 0..8 {
        weights.fill(1.5);
        for (sum, &preferred) in sums.iter_mut().zip(&anchor) {
            *sum = preferred * 1.5;
        }
        for (_, layer) in links.range(..0) {
            for &(adults, child) in layer {
                sums[child] += center(adults, x).unwrap();
                weights[child] += 1.0;
                for &adult in adults {
                    sums[adult] += x[child] * 2.0;
                    weights[adult] += 2.0;
                }
            }
        }
        for row in &rows {
            for &id in row {
                let block = &blocks[id];
                let half = (block.len() - 1) as f32 * COLUMN / 2.0;
                targets[id] = block
                    .iter()
                    .enumerate()
                    .map(|(slot, &node)| sums[node] / weights[node] + half - slot as f32 * COLUMN)
                    .sum::<f32>()
                    / block.len() as f32;
            }
            pack(row, blocks, &targets, x);
        }
    }
}
