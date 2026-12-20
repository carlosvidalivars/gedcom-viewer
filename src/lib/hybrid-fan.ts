import { BitmapText, CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { displayName, life, marriageLocality } from './format';
import { accent, cardH, cardOutlineBaseWidth, cardOutlineColor, displayFontFamily, generationColors } from './person-card';
import { fitName, paintName, type NameLayout } from './name-layout';
import type { CardLevel } from './zoom';
import type { Bounds, Point } from './tree-routing';
import type { Layout, TreeNode } from './types';

const lineColor = 0x53756b;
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
  wedges: FanWedge[];
  byKey: Map<string, FanWedge>;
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
      const end = start + step;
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
  const wedges: FanWedge[] = [];
  const byKey = new Map<string, FanWedge>();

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
    wedges.push(wedge);
    byKey.set(raw.node.key, wedge);
  }

  const fan: HybridFan = {
    cx,
    cy,
    stemBottomY,
    innerRadius,
    outerRadius: radius,
    wedges,
    byKey,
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

export function drawHybridFan(
  fan: HybridFan,
  selected: string,
  focusKey: string,
  labelLevel: CardLevel,
  outlineWidth = cardOutlineBaseWidth,
): Container {
  const root = new Container();
  const stem = new Graphics();
  const shapes = new Graphics();
  const highlight = new Graphics();
  const labels = new Container();
  root.addChild(stem, shapes, highlight, labels);

  const stemHighlighted = selected === focusKey || fan.byKey.has(selected);
  const stemColor = stemHighlighted ? accent : lineColor;
  const stemTopY = fan.cy - fan.innerRadius;
  stem
    .moveTo(fan.cx, fan.stemBottomY)
    .lineTo(fan.cx, stemTopY)
    .stroke({ width: stemHighlighted ? 3.7 : 2.6, color: stemColor, alpha: 0.9 });
  stem.circle(fan.cx, stemTopY, 3).fill(stemColor);

  let selectedWedge: FanWedge | undefined;
  const fontScale = labelFontScale[labelLevel];

  for (const w of fan.wedges) {
    const palette = generationColors(w.node.generation);
    traceWedge(shapes, fan.cx, fan.cy, w);
    shapes.fill(palette.fill);
    shapes.stroke({ width: outlineWidth, color: cardOutlineColor(w.node.generation) });

    if (w.node.key === selected) {
      selectedWedge = w;
    }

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
      if (maxW < 26) continue;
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

  if (selectedWedge) {
    traceWedge(highlight, fan.cx, fan.cy, selectedWedge);
    highlight.stroke({ width: Math.max(3, outlineWidth * 1.8), color: accent });
  }

  return root;
}

const cssColor = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

export function drawOverviewFan(
  context: CanvasRenderingContext2D,
  fan: HybridFan,
  selected: string,
  x: number,
  y: number,
  scale: number,
  layouts: WeakMap<FanWedge, NameLayout>,
) {
  context.save();
  context.globalAlpha = 1;
  context.beginPath();
  context.moveTo(x + fan.cx * scale, y + fan.stemBottomY * scale);
  context.lineTo(x + fan.cx * scale, y + (fan.cy - fan.innerRadius) * scale);
  context.strokeStyle = cssColor(lineColor);
  context.lineWidth = Math.max(0.6, 1.5 * scale);
  context.stroke();

  const cx = x + fan.cx * scale;
  const cy = y + fan.cy * scale;
  let selectedWedge: FanWedge | undefined;

  for (const w of fan.wedges) {
    const palette = generationColors(w.node.generation);
    context.beginPath();
    context.arc(cx, cy, w.rOuter * scale, w.startAngle, w.endAngle, false);
    context.arc(cx, cy, w.rInner * scale, w.endAngle, w.startAngle, true);
    context.closePath();
    context.fillStyle = cssColor(palette.fill);
    context.fill();
    context.strokeStyle = cssColor(cardOutlineColor(w.node.generation));
    context.lineWidth = Math.max(0.85, 1.2 * scale);
    context.stroke();
    const radial = w.rOuter - w.rInner;
    const arc = (w.rInner + radial * 0.34) * (w.endAngle - w.startAngle);
    const across = arc >= radial * 0.85;
    let layout = layouts.get(w);
    if (!layout) {
      layout = fitName(w.node.name, across ? arc * 0.92 : radial - 10, across ? radial - 12 : arc * 0.92,
        40, value => context.measureText(value).width);
      layouts.set(w, layout);
    }
    const rotation = across ? w.midAngle + Math.PI / 2 : w.midAngle + (w.midAngle < -Math.PI / 2 ? Math.PI : 0);
    paintName(context, layout, x + w.centroid.x * scale, y + w.centroid.y * scale, scale, '#173832', rotation);
    if (w.node.key === selected) selectedWedge = w;
  }

  if (selectedWedge) {
    context.beginPath();
    context.arc(cx, cy, selectedWedge.rOuter * scale, selectedWedge.startAngle, selectedWedge.endAngle, false);
    context.arc(cx, cy, selectedWedge.rInner * scale, selectedWedge.endAngle, selectedWedge.startAngle, true);
    context.closePath();
    context.strokeStyle = cssColor(accent);
    context.lineWidth = Math.max(1.2, 2.5 * scale);
    context.stroke();
  }
  context.restore();
}

export function hitHybridFan(fan: HybridFan, worldX: number, worldY: number): TreeNode | undefined {
  const dx = worldX - fan.cx;
  const dy = worldY - fan.cy;
  if (dy > 0) return undefined;
  const r = Math.hypot(dx, dy);
  if (r < fan.innerRadius || r > fan.outerRadius) return undefined;
  let angle = Math.atan2(dy, dx);
  if (angle > 0) angle = -Math.PI;
  for (const w of fan.wedges) {
    if (r >= w.rInner && r <= w.rOuter && angle >= w.startAngle && angle <= w.endAngle) {
      return w.node;
    }
  }
  return undefined;
}
