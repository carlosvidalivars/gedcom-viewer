use super::{COLUMN, FAMILY_GAP, Links, center};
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

// Pack each older branch centered around its attachment to the child household.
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
            for &(older, child) in &branches[id] {
                let mut footprint = std::mem::take(&mut footprints[older]);
                let target = x[child] - anchor;
                let shift = target.max(combined.clearance_from(&footprint));
                positions[older] = shift;
                footprint.offset += shift;
                combined = combined.merge(footprint);
            }
            if let (Some(&(first_older, first_child)), Some(&(last_older, last_child))) =
                (branches[id].first(), branches[id].last())
            {
                let target_mid = ((x[first_child] - anchor) + (x[last_child] - anchor)) / 2.0;
                let actual_mid = (positions[first_older] + positions[last_older]) / 2.0;
                let correction = actual_mid - target_mid;
                combined.offset -= correction;
                for &(older, _) in &branches[id] {
                    positions[older] -= correction;
                }
            }
            let block = &blocks[id];
            let half = (x[*block.last().unwrap()] - x[*block.first().unwrap()]).abs() / 2.0;
            combined
                .rows
                .push_front((-half - combined.offset, half - combined.offset));
            footprints[id] = combined;
        }
    }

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
}

// Pack each descendant branch centered beneath its parent household while
// keeping sibling birth order intact.
pub(super) fn pack_descendants(
    rows: &BTreeMap<i32, Vec<usize>>,
    blocks: &[Vec<usize>],
    links: &Links<'_>,
    x: &mut [f32],
) -> bool {
    if rows.range(1..).next().is_none() {
        return true;
    }
    let Some(&[root]) = rows.get(&0).map(Vec::as_slice) else {
        return false;
    };
    let mut block_of = vec![0; x.len()];
    for (id, block) in blocks.iter().enumerate() {
        for &person in block {
            block_of[person] = id;
        }
    }

    let mut attached = vec![None::<(usize, usize)>; blocks.len()];
    // (child_block, parent_offset, left_child_offset, right_child_offset, sequence)
    let mut branches: Vec<Vec<(usize, f32, f32, f32, usize)>> = vec![Vec::new(); blocks.len()];
    let mut sequence = 0usize;
    for (_, layer) in links.range(0..) {
        for &(parents, child) in layer {
            let parent_block = block_of[parents[0]];
            let child_block = block_of[child];
            let child_offset = x[child] - center(&blocks[child_block], x).unwrap();
            match attached[child_block] {
                None => {
                    let parent_offset =
                        center(parents, x).unwrap() - center(&blocks[parent_block], x).unwrap();
                    let index = branches[parent_block].len();
                    attached[child_block] = Some((parent_block, index));
                    branches[parent_block].push((
                        child_block,
                        parent_offset,
                        child_offset,
                        child_offset,
                        sequence,
                    ));
                    sequence += 1;
                }
                Some((owner, index)) if owner == parent_block => {
                    let entry = &mut branches[owner][index];
                    entry.2 = entry.2.min(child_offset);
                    entry.3 = entry.3.max(child_offset);
                }
                Some(_) => {}
            }
        }
    }
    if rows
        .range(1..)
        .any(|(_, row)| row.iter().any(|&id| attached[id].is_none()))
    {
        return false;
    }

    let mut footprints: Vec<_> = (0..blocks.len()).map(|_| Contour::default()).collect();
    let mut positions = vec![0.0; blocks.len()];
    for (_, row) in rows.range(0..).rev() {
        for &id in row {
            branches[id].sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.4.cmp(&b.4)));
            let mut combined = Contour::default();
            for &(child_block, parent_offset, left_offset, right_offset, _) in &branches[id] {
                let mut footprint = std::mem::take(&mut footprints[child_block]);
                let child_mid = (left_offset + right_offset) / 2.0;
                let target = parent_offset - child_mid;
                let shift = target.max(combined.clearance_from(&footprint));
                positions[child_block] = shift;
                footprint.offset += shift;
                combined = combined.merge(footprint);
            }
            if let (Some(&first), Some(&last)) = (branches[id].first(), branches[id].last()) {
                let first_x = positions[first.0] + first.2;
                let last_x = positions[last.0] + last.3;
                let target_mid = (first.1 + last.1) / 2.0;
                let correction = (first_x + last_x) / 2.0 - target_mid;
                combined.offset -= correction;
                for &(child_block, _, _, _, _) in &branches[id] {
                    positions[child_block] -= correction;
                }
            }
            let block = &blocks[id];
            let half = (x[*block.last().unwrap()] - x[*block.first().unwrap()]).abs() / 2.0;
            combined
                .rows
                .push_front((-half - combined.offset, half - combined.offset));
            footprints[id] = combined;
        }
    }

    let mut pending = vec![(root, center(&blocks[root], x).unwrap())];
    while let Some((id, anchor)) = pending.pop() {
        let before = center(&blocks[id], x).unwrap();
        for &person in &blocks[id] {
            x[person] += anchor - before;
        }
        pending.extend(
            branches[id]
                .iter()
                .map(|&(child_block, _, _, _, _)| (child_block, anchor + positions[child_block])),
        );
    }
    true
}
