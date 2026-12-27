import { BitmapText, CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { displayName, life, marriageLocality } from './format';
import { accent, cardH, displayFontFamily, generationColors } from './person-card';
import { fitName } from './name-layout';
import { sectorAt, sectorBounds } from './fan-geometry';
import type { CardLevel, ZoomLevel } from './zoom';
import type { Bounds, Point } from './tree-routing';
import type { Layout, TreeNode } from './types';

const lineColor = 0x53756b;
const pathLineColor = 0xc27b26;
const mutedColor = 0x48615a;
const fontFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];
const atlasText = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]+$/u;

export type FanWedge = {
  node: TreeNode;
  level: number;
  rInner: number;
  rOuter: number;
  startAngle: number;
  endAngle: number;
  midAngle: number;
  centroid: Point;
};

export type HybridFan = {
  cx: number;
  cy: number;
  stemBottomY: number;
  innerRadius: number;
  outerRadius: number;
  rings: FanWedge[][];
  byKey: Map<string, FanWedge>;
  byKeyAll: Map<string, FanWedge[]>;
  bounds: Bounds;
};

const labelFontScale: Record<CardLevel, number> = {
  years: 1.35,
  details: 1,
  story: 0.92,
};

const styleCache = new Map<string, TextStyle>();
function getStyle(fontSize: number, fontWeight: '500' | '600' | '700') {
  const key = `${fontSize}:${fontWeight}`;
  let s = styleCache.get(key);
  if (!s) {
    s = new TextStyle({ fontFamily: fontWeight === '700' ? displayFontFamily : fontFamily, fontSize, fontWeight, fill: 0xffffff });
    styleCache.set(key, s);
  }
  return s;
}

function makeText(value: string, font: TextStyle, color: number) {
  const label = atlasText.test(value)
    ? new BitmapText({ text: value, style: font })
    : new Text({ text: value, style: font, resolution: 1.5 });
  label.tint = color;
  label.anchor.set(0.5, 0.5);
  return label;
}

const measureCache = new WeakMap<TextStyle, Map<string, number>>();
function measure(value: string, font: TextStyle) {
  let cache = measureCache.get(font);
  if (!cache) {
    cache = new Map();
    measureCache.set(font, cache);
  }
  const hit = cache.get(value);
  if (hit !== undefined) return hit;
  const width = CanvasTextMetrics.measureText(value, font).width;
  if (cache.size > 4000) cache.clear();
  cache.set(value, width);
  return width;
}

function ringThickness(level: number) {
  if (level <= 2) return 104;
  if (level === 3) return 112;
  if (level === 4) return 124;
  return 136;
}

export function buildHybridLayout(layout: Layout): { fan?: HybridFan; lowerLayout: Layout } {
  const focus = layout.nodes[0];
  if (!focus) return { lowerLayout: layout };

  // Map each node index to its parents (adults in a union where this node is a child
  // and the adult belongs to an earlier generation).
  const parentsOf = new Map<number, number[]>();
  for (const union of layout.unions) {
    for (const childIdx of union.children) {
      const childGen = layout.nodes[childIdx].generation;
      for (const adultIdx of union.adults) {
        if (layout.nodes[adultIdx].generation < childGen) {
          let list = parentsOf.get(childIdx);
          if (!list) {
            list = [];
            parentsOf.set(childIdx, list);
          }
          if (!list.includes(adultIdx)) list.push(adultIdx);
        }
      }
    }
  }

  for (const list of parentsOf.values()) {
    if (list.length > 1) {
      list.sort((a, b) => {
        const sa = layout.nodes[a].sex === 'M' ? 0 : layout.nodes[a].sex === 'F' ? 1 : 2;
        const sb = layout.nodes[b].sex === 'M' ? 0 : layout.nodes[b].sex === 'F' ? 1 : 2;
        return sa - sb;
      });
    }
  }

  type RawWedge = { node: TreeNode; level: number; startAngle: number; endAngle: number };
  const rawWedges: RawWedge[] = [];
  let maxLevel = 0;

  function collect(idx: number, a0: number, a1: number, path: Set<number>) {
    const parents = parentsOf.get(idx);
    if (!parents?.length) return;
    const valid = parents.filter(p => !path.has(p));
    if (!valid.length) return;
    const step = (a1 - a0) / valid.length;
    for (let i = 0; i < valid.length; i++) {
      const parentIdx = valid[i];
      const node = layout.nodes[parentIdx];
      const level = Math.max(1, -node.generation);
      const start = a0 + i * step;
      // Use exactly the same boundary for adjacent sectors and their children.
      const end = i === valid.length - 1 ? a1 : a0 + (i + 1) * step;
      rawWedges.push({ node, level, startAngle: start, endAngle: end });
      if (level > maxLevel) maxLevel = level;
      path.add(parentIdx);
      collect(parentIdx, start, end, path);
      path.delete(parentIdx);
    }
  }

  collect(0, -Math.PI, 0, new Set([0]));

  if (!rawWedges.length) {
    return { lowerLayout: layout };
  }

  // Compute concentric ring radii.
  const innerRadius = 40;
  const ringInner = new Map<number, number>();
  const ringOuter = new Map<number, number>();
  let radius = innerRadius;
  for (let level = 1; level <= maxLevel; level++) {
    const next = radius + ringThickness(level);
    ringInner.set(level, radius);
    ringOuter.set(level, next);
    radius = next;
  }

  const stemBottomY = focus.y - cardH / 2;
  const cx = focus.x;
  const cy = stemBottomY - 22;
  const rings = new Map<number, FanWedge[]>();
  const byKey = new Map<string, FanWedge>();
  const byKeyAll = new Map<string, FanWedge[]>();

  for (const raw of rawWedges) {
    const rInner = ringInner.get(raw.level) ?? innerRadius;
    const rOuter = ringOuter.get(raw.level) ?? radius;
    const midAngle = (raw.startAngle + raw.endAngle) / 2;
    const rMid = (rInner + rOuter) / 2;
    const wedge: FanWedge = {
      node: raw.node,
      level: raw.level,
      rInner,
      rOuter,
      startAngle: raw.startAngle,
      endAngle: raw.endAngle,
      midAngle,
      centroid: {
        x: cx + rMid * Math.cos(midAngle),
        y: cy + rMid * Math.sin(midAngle),
      },
    };
    const ring = rings.get(raw.level) ?? [];
    ring.push(wedge);
    rings.set(raw.level, ring);
    const occurrences = byKeyAll.get(raw.node.key);
    if (occurrences) occurrences.push(wedge);
    else byKeyAll.set(raw.node.key, [wedge]);
    const closest = byKey.get(raw.node.key);
    if (!closest || wedge.level < closest.level) byKey.set(raw.node.key, wedge);
  }

  const fan: HybridFan = {
    cx,
    cy,
    stemBottomY,
    innerRadius,
    outerRadius: radius,
    rings: [...rings.values()].sort((a, b) => a[0].level - b[0].level),
    byKey,
    byKeyAll,
    bounds: {
      left: cx - radius - 8,
      right: cx + radius + 8,
      top: cy - radius - 8,
      bottom: stemBottomY,
    },
  };

  // Filter the lower card tree to generation >= 0 (focus, spouses, siblings, descendants).
  const remap = new Map<number, number>();
  const lowerNodes: TreeNode[] = [];
  for (let i = 0; i < layout.nodes.length; i++) {
    const node = layout.nodes[i];
    if (node.generation >= 0) {
      remap.set(i, lowerNodes.length);
      lowerNodes.push(node);
    }
  }
  const lowerUnions = [];
  for (const union of layout.unions) {
    const adults = union.adults.map(i => remap.get(i)).filter((i): i is number => i !== undefined);
    const children = union.children.map(i => remap.get(i)).filter((i): i is number => i !== undefined);
    if (adults.length + children.length >= 2 && adults.length === union.adults.length && children.length === union.children.length) {
      const uncertainChildren = union.uncertainChildren?.map(i => remap.get(i)).filter((i): i is number => i !== undefined);
      lowerUnions.push({ ...union, adults, children, ...(uncertainChildren?.length ? { uncertainChildren } : {}) });
    }
  }

  return {
    fan,
    lowerLayout: {
      nodes: lowerNodes,
      unions: lowerUnions,
      truncated: layout.truncated,
    },
  };
}

function traceWedge(graphics: Graphics, cx: number, cy: number, w: FanWedge) {
  const { rInner, rOuter, startAngle, endAngle } = w;
  graphics
    .moveTo(cx + rInner * Math.cos(startAngle), cy + rInner * Math.sin(startAngle))
    .lineTo(cx + rOuter * Math.cos(startAngle), cy + rOuter * Math.sin(startAngle))
    .arc(cx, cy, rOuter, startAngle, endAngle, false)
    .lineTo(cx + rInner * Math.cos(endAngle), cy + rInner * Math.sin(endAngle))
    .arc(cx, cy, rInner, endAngle, startAngle, true)
    .closePath();
}

function drawLabel(labels: Container, w: FanWedge, labelLevel: ZoomLevel) {
  const palette = generationColors(w.node.generation);
  if (labelLevel === 'names') {
    const radial = w.rOuter - w.rInner;
    const arc = (w.rInner + radial * 0.34) * (w.endAngle - w.startAngle);
    const across = arc >= radial * 0.85;
    const font = getStyle(40, '700');
    const layout = fitName(w.node.name, across ? arc * 0.92 : radial - 10, across ? radial - 12 : arc * 0.92,
      40, value => measure(value, font));
    const group = new Container();
    group.position.set(w.centroid.x, w.centroid.y);
    group.rotation = across ? w.midAngle + Math.PI / 2 : w.midAngle + (w.midAngle < -Math.PI / 2 ? Math.PI : 0);
    group.scale.set(layout.scale);
    layout.lines.forEach((line, i) => {
      const label = makeText(line, font, 0x173832);
      label.position.y = (i - (layout.lines.length - 1) / 2) * 40 + 3;
      group.addChild(label);
    });
    labels.addChild(group);
    return;
  }
  const fontScale = labelFontScale[labelLevel];
  const rMid = (w.rInner + w.rOuter) / 2;
  const dAngle = w.endAngle - w.startAngle;
  const arcLen = rMid * dAngle;
  const radialLen = w.rOuter - w.rInner;
  const tangential = arcLen >= radialLen * 0.85;

  const name = labelLevel === 'years' ? w.node.name : displayName(w.node);
  const years = life(w.node.birth, w.node.death);
  const birthplace = labelLevel !== 'years' ? marriageLocality(w.node.birthPlace) : '';

  if (tangential) {
    const innerChord = (w.rInner + radialLen * 0.28) * dAngle;
    const maxW = Math.max(24, innerChord - 18);
    if (maxW < 26) return;
    const base = maxW >= 140 ? 17 : maxW >= 90 ? 14 : 12;
    const fontSize = Math.max(9, Math.round(base * fontScale));
    const nameFont = getStyle(fontSize, '700');
    const availableH = radialLen - 10;
    const { lines, scale } = fitName(name, maxW, availableH, fontSize + 4, value => measure(value, nameFont), 3);
    const lineH = (fontSize + 4) * scale;
    const yearsFont = getStyle(Math.max(9, Math.min(13, fontSize - 4)), '500');
    const trimmedYears = years && measure(years, yearsFont) <= maxW ? years : '';
    const localityFont = getStyle(Math.max(9, Math.min(12, fontSize - 5)), '500');
    const trimmedBirthplace = birthplace && measure(birthplace, localityFont) <= maxW ? birthplace : '';
    const nameH = lines.length * lineH;
    const includeYears = Boolean(trimmedYears) && nameH + 16 <= availableH;
    const includeBirthplace = Boolean(trimmedBirthplace) && nameH + (includeYears ? 16 : 0) + 15 <= availableH;

    const totalH = nameH + (includeYears ? 16 : 0) + (includeBirthplace ? 15 : 0);
    const group = new Container();
    group.position.set(w.centroid.x, w.centroid.y);
    group.rotation = w.midAngle + Math.PI / 2;

    let yCursor = -totalH / 2 + lineH / 2;
    for (const line of lines) {
      const label = makeText(line, nameFont, palette.ink);
      label.scale.set(scale);
      label.position.set(0, yCursor);
      group.addChild(label);
      yCursor += lineH;
    }
    if (includeYears) {
      const yearsLabel = makeText(trimmedYears, yearsFont, mutedColor);
      yearsLabel.position.set(0, yCursor + 2);
      group.addChild(yearsLabel);
      yCursor += 16;
    }
    if (includeBirthplace) {
      const localityLabel = makeText(trimmedBirthplace, localityFont, mutedColor);
      localityLabel.position.set(0, yCursor + 2);
      group.addChild(localityLabel);
    }

    labels.addChild(group);
  } else {
    const maxW = radialLen - 16;
    const base = Math.max(9, Math.min(14, Math.floor(arcLen * 0.5)));
    const fontSize = Math.min(16, Math.max(9, Math.round(base * fontScale)));
    const nameFont = getStyle(fontSize, '700');
    const { lines, scale } = fitName(name, maxW, arcLen * 0.8, fontSize + 2, value => measure(value, nameFont), 3);
    const yearsFont = getStyle(Math.max(9, fontSize - 2), '500');
    const trimmedYears = years && measure(years, yearsFont) <= maxW ? years : '';
    const localityFont = getStyle(Math.max(9, fontSize - 3), '500');
    const trimmedBirthplace = birthplace && measure(birthplace, localityFont) <= maxW ? birthplace : '';
    const blockH = fontSize + 2;
    const nameH = blockH * lines.length * scale;
    const includeYears = Boolean(trimmedYears) && arcLen >= nameH + blockH + 4;
    const includeBirthplace = Boolean(trimmedBirthplace) && arcLen >= nameH + blockH * (includeYears ? 2 : 1) + 6;

    const totalH = nameH + blockH * ((includeYears ? 1 : 0) + (includeBirthplace ? 1 : 0));
    const group = new Container();
    group.position.set(w.centroid.x, w.centroid.y);
    group.rotation = w.midAngle > -Math.PI / 2 ? w.midAngle : w.midAngle + Math.PI;

    let yCursor = -totalH / 2;
    for (const line of lines) {
      const nameLabel = makeText(line, nameFont, palette.ink);
      nameLabel.scale.set(scale);
      nameLabel.position.set(0, yCursor + blockH * scale / 2);
      group.addChild(nameLabel);
      yCursor += blockH * scale;
    }
    yCursor += blockH / 2;
    if (includeYears) {
      const yearsLabel = makeText(trimmedYears, yearsFont, mutedColor);
      yearsLabel.position.set(0, yCursor);
      group.addChild(yearsLabel);
      yCursor += blockH;
    }
    if (includeBirthplace) {
      const localityLabel = makeText(trimmedBirthplace, localityFont, mutedColor);
      localityLabel.position.set(0, yCursor);
      group.addChild(localityLabel);
    }

    labels.addChild(group);
  }
}

// Adjacent sectors share their arcs. Trace each continuous band once and add
// the radial separators as one stroke, leaving gaps in incomplete rings intact.
function drawBands(shapes: Graphics, fan: HybridFan, width: number) {
  shapes.clear();
  for (const ring of fan.rings) {
    const palette = generationColors(ring[0].node.generation);
    const stroke = { width, color: palette.border };
    // When every separator overlaps the next, the band is solid at this scale.
    const solid = ring.every(w => w.rOuter * (w.endAngle - w.startAngle) <= width);
    for (let first = 0; first < ring.length;) {
      const start = ring[first];
      let last = first;
      while (last + 1 < ring.length && ring[last].endAngle === ring[last + 1].startAngle) last++;
      traceWedge(shapes, fan.cx, fan.cy, { ...start, endAngle: ring[last].endAngle });
      shapes.fill(solid ? palette.border : palette.fill).stroke(stroke);
      first = last + 1;
    }
    if (solid) continue;
    let separators = false;
    for (let i = 1; i < ring.length; i++) {
      const { startAngle, rInner, rOuter } = ring[i];
      if (ring[i - 1].endAngle !== startAngle) continue;
      const x = Math.cos(startAngle);
      const y = Math.sin(startAngle);
      shapes.moveTo(fan.cx + rInner * x, fan.cy + rInner * y).lineTo(fan.cx + rOuter * x, fan.cy + rOuter * y);
      separators = true;
    }
    if (separators) shapes.stroke(stroke);
  }
}

const labelsPerFrame = 48;
type LabelBatch = {
  maxArc: number;
  wedges: FanWedge[];
  bounds: Bounds;
  view?: Container;
  level?: ZoomLevel;
};

export function createFanView(fan: HybridFan, focusKey: string) {
  const container = new Container({ isRenderGroup: true });
  const shapes = new Graphics();
  const highlight = new Graphics();
  container.addChild(shapes, highlight);
  const batches: LabelBatch[] = [];
  for (const ring of fan.rings) {
    for (let i = 0; i < ring.length; i += labelsPerFrame) {
      const wedges = ring.slice(i, i + labelsPerFrame);
      const bounds = sectorBounds(fan.cx, fan.cy, { ...wedges[0], endAngle: wedges[wedges.length - 1].endAngle });
      const maxArc = Math.max(...wedges.map(w => w.rOuter * (w.endAngle - w.startAngle)));
      batches.push({ wedges, bounds, maxArc });
    }
  }

  let previousWidth = 0;
  let previousSelection: string | undefined;
  let previousPathKeys: Set<string> | undefined;
  function update(bounds: Bounds, selected: string, level: ZoomLevel, width: number, scale: number, exporting: boolean,
    pathKeys?: Set<string>) {
    if (width !== previousWidth) drawBands(shapes, fan, width);
    if (width !== previousWidth || selected !== previousSelection || pathKeys !== previousPathKeys) {
      highlight.clear();
      const activeWedges = fan.byKeyAll.get(selected) ?? [];
      const stemHighlighted = selected === focusKey || activeWedges.length > 0;
      const stemColor = stemHighlighted ? accent : lineColor;
      const stemTopY = fan.cy - fan.innerRadius;
      highlight.moveTo(fan.cx, fan.stemBottomY).lineTo(fan.cx, stemTopY)
        .stroke({ width: stemHighlighted ? 3.7 : 2.6, color: stemColor, alpha: 0.9 });
      highlight.circle(fan.cx, stemTopY, 3).fill(stemColor);
      if (pathKeys && pathKeys.size >= 2) {
        for (const key of pathKeys) {
          if (key === selected) continue;
          const wedges = fan.byKeyAll.get(key);
          if (!wedges) continue;
          for (const wedge of wedges) {
            traceWedge(highlight, fan.cx, fan.cy, wedge);
            highlight.fill({ color: pathLineColor, alpha: 0.14 })
              .stroke({ width: Math.max(2.4, width * 1.35), color: pathLineColor, alpha: 0.95 });
          }
        }
      }
      // Pedigree collapse repeats an ancestor in several branches: highlight
      // every occurrence, not only the closest wedge in the lookup map.
      for (const active of activeWedges) {
        traceWedge(highlight, fan.cx, fan.cy, active);
        highlight.stroke({ width: Math.max(3, width * 1.8), color: accent });
      }
      previousSelection = selected;
      previousPathKeys = pathKeys;
      previousWidth = width;
    }

    // Keep already drawn labels while crossing a zoom threshold. Fill newly
    // exposed areas before replacing text that is merely at a different detail.
    const missing: LabelBatch[] = [];
    const stale: LabelBatch[] = [];
    for (const batch of batches) {
      const b = batch.bounds;
      const visible = exporting || (batch.maxArc * scale >= 1.5 &&
        b.left <= bounds.right && b.right >= bounds.left && b.top <= bounds.bottom && b.bottom >= bounds.top);
      if (batch.view) batch.view.visible = visible;
      if (!visible || batch.level === level) continue;
      (batch.view ? stale : missing).push(batch);
    }

    let remaining = labelsPerFrame;
    for (const batch of missing.concat(stale)) {
      if (!exporting && remaining < batch.wedges.length) return true;
      batch.view?.destroy({ children: true });
      batch.view = new Container({ isRenderGroup: true });
      for (const wedge of batch.wedges) drawLabel(batch.view, wedge, level);
      batch.level = level;
      container.addChild(batch.view);
      remaining -= batch.wedges.length;
    }
    return false;
  }
  return { container, update };
}

export function hitHybridFanWedge(fan: HybridFan, worldX: number, worldY: number): FanWedge | undefined {
  const dx = worldX - fan.cx;
  const dy = worldY - fan.cy;
  if (dy > 0) return undefined;
  const r = Math.hypot(dx, dy);
  if (r < fan.innerRadius || r > fan.outerRadius) return undefined;
  const angle = Math.atan2(dy, dx);
  return sectorAt(fan.rings, r, angle > 0 ? -Math.PI : angle);
}

export function hitHybridFan(fan: HybridFan, worldX: number, worldY: number): TreeNode | undefined {
  return hitHybridFanWedge(fan, worldX, worldY)?.node;
}
