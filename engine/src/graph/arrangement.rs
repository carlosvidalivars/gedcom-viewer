use super::Union;
use std::collections::{BTreeMap, HashMap};

const COLUMN: f32 = 244.0;

pub(super) fn positions(generations: &[i32], unions: &[Union<'_>]) -> Vec<f32> {
    let mut groups = Groups::new(generations.len());
    for family in unions {
        let mut by_generation = HashMap::new();
        for &adult in &family.adults {
            if let Some(first) = by_generation.insert(generations[adult], adult) {
                groups.join(first, adult);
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
    for family in unions {
        let mut by_generation = HashMap::new();
        for &child in &family.children {
            if !available[child] {
                continue;
            }
            available[child] = false;
            if let Some(first) = by_generation.insert(generations[child], child) {
                groups.join(first, child);
            }
        }
    }

    let mut rows = BTreeMap::<i32, Vec<usize>>::new();
    let mut blocks: Vec<Vec<usize>> = Vec::new();
    let mut block_id = HashMap::new();
    for (i, &generation) in generations.iter().enumerate() {
        let leader = groups.leader(i);
        let id = *block_id.entry(leader).or_insert_with(|| {
            let id = blocks.len();
            blocks.push(Vec::new());
            rows.entry(generation).or_default().push(id);
            id
        });
        blocks[id].push(i);
    }

    let mut x = vec![0.0; generations.len()];
    for row in rows.values() {
        let count = row.iter().map(|&id| blocks[id].len()).sum::<usize>();
        for (slot, &node) in row.iter().flat_map(|&id| &blocks[id]).enumerate() {
            x[node] = (slot as f32 - (count - 1) as f32 / 2.0) * COLUMN;
        }
    }

    let mut best = x.clone();
    let mut best_cost = cost(unions, &x);
    let mut sums = vec![0.0; x.len()];
    let mut weights = vec![0.0; x.len()];
    let mut targets = vec![0.0; blocks.len()];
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
        for row in rows.values_mut() {
            row.sort_by(|&a, &b| targets[a].total_cmp(&targets[b]));
            pack(row, &blocks, &targets, &mut x);
        }
        let value = cost(unions, &x);
        if value < best_cost {
            best_cost = value;
            best.clone_from(&x);
        }
    }
    best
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
fn pack(row: &[usize], blocks: &[Vec<usize>], targets: &[f32], x: &mut [f32]) {
    let mut pools: Vec<Pool> = Vec::new();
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
        first += weight * COLUMN;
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
    let mut slot = 0;
    for (index, pool) in pools.iter().enumerate() {
        let end = pools.get(index + 1).map_or(row.len(), |next| next.start);
        let offset = pool.mean();
        for &node in row[pool.start..end].iter().flat_map(|&id| &blocks[id]) {
            x[node] = offset + slot as f32 * COLUMN;
            slot += 1;
        }
    }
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
