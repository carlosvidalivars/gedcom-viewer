import { BitmapText, CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { displayName, life } from './format';
import { cardH, cardOutlineBaseWidth, cardOutlineColor, generationColors, treeTheme } from './person-card';
import type { Theme } from './person-card';
import type { Bounds, Point } from './tree-routing';
import type { Layout, TreeNode } from './types';

const sansFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];
const displayFamily = ['Newsreader Variable', 'Georgia', 'serif'];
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

const styleCache = new Map<string, TextStyle>();
function getStyle(fontSize: number, fontWeight: '500' | '600' | '700', serif = false) {
  const key = `${fontSize}:${fontWeight}:${serif ? 's' : 'n'}`;
  let s = styleCache.get(key);
  if (!s) {
    s = new TextStyle({ fontFamily: serif ? displayFamily : sansFamily, fontSize, fontWeight, fill: 0xffffff });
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

function measure(value: string, font: TextStyle) {
  return CanvasTextMetrics.measureText(value, font).width;
}

function truncate(value: string, maxWidth: number, font: TextStyle): string {
  const clean = value.slice(0, 256).trim().replace(/\s+/gu, ' ');
  if (measure(clean, font) <= maxWidth) return clean;
  const parts = CanvasTextMetrics.graphemeSegmenter(clean);
  let low = 0;
  let high = parts.length;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (measure(parts.slice(0, mid).join('') + '…', font) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  if (low === 0) return '';
  return parts.slice(0, low).join('').trimEnd() + '…';
}

function wrapTwoLines(value: string, maxWidth: number, font: TextStyle): string[] {
  const clean = value.slice(0, 256).trim().replace(/\s+/gu, ' ');
  if (measure(clean, font) <= maxWidth) return [clean];
  const words = clean.split(' ');
  if (words.length >= 2) {
    let bestSplit = -1;
    let bestMax = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ');
      const b = words.slice(i).join(' ');
      const w = Math.max(measure(a, font), measure(b, font));
      if (w < bestMax) {
        bestMax = w;
        bestSplit = i;
      }
    }
    if (bestSplit > 0) {
      const first = truncate(words.slice(0, bestSplit).join(' '), maxWidth, font);
      const second = truncate(words.slice(bestSplit).join(' '), maxWidth, font);
      return [first, second].filter(Boolean);
    }
  }
  const single = truncate(clean, maxWidth, font);
  return single ? [single] : [];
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
  showDetails: boolean,
  outlineWidth = cardOutlineBaseWidth,
  theme: Theme = 'dark',
): Container {
  const t = treeTheme(theme);
  const root = new Container();
  const stem = new Graphics();
  const shapes = new Graphics();
  const highlight = new Graphics();
  const labels = new Container();
  root.addChild(stem, shapes, highlight, labels);

  const stemHighlighted = selected === focusKey || fan.byKey.has(selected);
  const activeStroke = theme === 'light' ? t.accent : t.accentBright;
  const stemColor = stemHighlighted ? activeStroke : t.lineColor;
  const stemTopY = fan.cy - fan.innerRadius;
  if (stemHighlighted) {
    stem
      .moveTo(fan.cx, fan.stemBottomY)
      .lineTo(fan.cx, stemTopY)
      .stroke({ width: 6, color: t.accentBright, alpha: theme === 'light' ? 0.25 : 0.2 });
  }
  stem
    .moveTo(fan.cx, fan.stemBottomY)
    .lineTo(fan.cx, stemTopY)
    .stroke({ width: stemHighlighted ? 2.2 : 1.5, color: stemColor, alpha: 0.92 });
  stem.circle(fan.cx, stemTopY, 3.5).fill(t.junctionFill).stroke({ width: 1.5, color: stemColor });

  let selectedWedge: FanWedge | undefined;

  for (const w of fan.wedges) {
    const palette = generationColors(w.node.generation, theme);
    traceWedge(shapes, fan.cx, fan.cy, w);
    shapes.fill(palette.fill);
    shapes.stroke({ width: outlineWidth, color: cardOutlineColor(w.node.generation, theme), alpha: t.fanBorderAlpha });
    // Subtle luminous arc along the outer rim of each astrolabe sector
    shapes
      .moveTo(fan.cx + (w.rOuter - 1.5) * Math.cos(w.startAngle), fan.cy + (w.rOuter - 1.5) * Math.sin(w.startAngle))
      .arc(fan.cx, fan.cy, w.rOuter - 1.5, w.startAngle, w.endAngle, false)
      .stroke({ width: 2.2, color: palette.border, alpha: t.fanRimAlpha });

    if (w.node.key === selected) {
      selectedWedge = w;
    }

    const rMid = (w.rInner + w.rOuter) / 2;
    const dAngle = w.endAngle - w.startAngle;
    const arcLen = rMid * dAngle;
    const radialLen = w.rOuter - w.rInner;
    const tangential = arcLen >= radialLen * 0.85;

    const name = displayName(w.node);
    const years = showDetails ? life(w.node.birth, w.node.death) : '';
    const isSelectedWedge = w.node.key === selected;
    const nameColor = isSelectedWedge ? t.activeNameInk : palette.ink;

    if (tangential) {
      const innerChord = (w.rInner + radialLen * 0.28) * dAngle;
      const maxW = Math.max(24, innerChord - 18);
      if (maxW < 26) continue;
      const fontSize = maxW >= 140 ? 18 : maxW >= 90 ? 15 : 12.5;
      const nameFont = getStyle(fontSize, '600', true);
      const lines = radialLen >= 68 ? wrapTwoLines(name, maxW, nameFont) : [truncate(name, maxW, nameFont)].filter(Boolean);
      if (!lines.length) continue;

      const group = new Container();
      group.position.set(w.centroid.x, w.centroid.y);
      group.rotation = w.midAngle + Math.PI / 2;

      const lineH = fontSize + 4;
      const showYears = Boolean(years) && radialLen >= (lines.length * lineH + 22);
      const totalH = lines.length * lineH + (showYears ? 16 : 0);
      let yCursor = -totalH / 2 + lineH / 2;

      for (const line of lines) {
        const label = makeText(line, nameFont, nameColor);
        label.position.set(0, yCursor);
        group.addChild(label);
        yCursor += lineH;
      }
      if (showYears) {
        const yearsFont = getStyle(12, '500');
        const trimmedYears = truncate(years, maxW, yearsFont);
        if (trimmedYears) {
          const yearsLabel = makeText(trimmedYears, yearsFont, t.muted);
          yearsLabel.position.set(0, yCursor + 2);
          group.addChild(yearsLabel);
        }
      }
      labels.addChild(group);
    } else {
      if (arcLen < 14) continue;
      const maxW = radialLen - 16;
      const fontSize = Math.max(9.5, Math.min(14.5, Math.floor(arcLen * 0.5)));
      const nameFont = getStyle(fontSize, '600', true);
      const line = truncate(name, maxW, nameFont);
      if (!line) continue;

      const group = new Container();
      group.position.set(w.centroid.x, w.centroid.y);
      group.rotation = w.midAngle > -Math.PI / 2 ? w.midAngle : w.midAngle + Math.PI;

      const showYears = Boolean(years) && arcLen >= 34;
      if (showYears) {
        const yearsFont = getStyle(Math.max(9, fontSize - 2), '500');
        const trimmedYears = truncate(years, maxW, yearsFont);
        const nameLabel = makeText(line, nameFont, nameColor);
        nameLabel.position.set(0, trimmedYears ? -(fontSize * 0.55) : 0);
        group.addChild(nameLabel);
        if (trimmedYears) {
          const yearsLabel = makeText(trimmedYears, yearsFont, t.muted);
          yearsLabel.position.set(0, fontSize * 0.62);
          group.addChild(yearsLabel);
        }
      } else {
        const nameLabel = makeText(line, nameFont, nameColor);
        group.addChild(nameLabel);
      }
      labels.addChild(group);
    }
  }

  if (selectedWedge) {
    traceWedge(highlight, fan.cx, fan.cy, selectedWedge);
    highlight.fill({ color: t.accentBright, alpha: theme === 'light' ? 0.14 : 0.1 });
    highlight.stroke({ width: Math.max(5, outlineWidth * 3), color: t.accentBright, alpha: 0.22 });
    traceWedge(highlight, fan.cx, fan.cy, selectedWedge);
    highlight.stroke({ width: Math.max(2.6, outlineWidth * 1.7), color: activeStroke });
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
  theme: Theme = 'dark',
) {
  const t = treeTheme(theme);
  context.save();
  context.globalAlpha = 1;
  context.beginPath();
  context.moveTo(x + fan.cx * scale, y + fan.stemBottomY * scale);
  context.lineTo(x + fan.cx * scale, y + (fan.cy - fan.innerRadius) * scale);
  context.strokeStyle = cssColor(t.lineColor);
  context.lineWidth = Math.max(0.6, 1.5 * scale);
  context.stroke();

  const cx = x + fan.cx * scale;
  const cy = y + fan.cy * scale;
  let selectedWedge: FanWedge | undefined;

  for (const w of fan.wedges) {
    const palette = generationColors(w.node.generation, theme);
    context.beginPath();
    context.arc(cx, cy, w.rOuter * scale, w.startAngle, w.endAngle, false);
    context.arc(cx, cy, w.rInner * scale, w.endAngle, w.startAngle, true);
    context.closePath();
    context.fillStyle = cssColor(palette.fill);
    context.fill();
    context.strokeStyle = cssColor(cardOutlineColor(w.node.generation, theme));
    context.lineWidth = Math.max(0.85, 1.2 * scale);
    context.stroke();
    if (w.node.key === selected) selectedWedge = w;
  }

  if (selectedWedge) {
    context.beginPath();
    context.arc(cx, cy, selectedWedge.rOuter * scale, selectedWedge.startAngle, selectedWedge.endAngle, false);
    context.arc(cx, cy, selectedWedge.rInner * scale, selectedWedge.endAngle, selectedWedge.startAngle, true);
    context.closePath();
    context.strokeStyle = cssColor(theme === 'light' ? t.accent : t.accentBright);
    context.lineWidth = Math.max(1.4, 2.5 * scale);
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
  const angle = Math.atan2(dy, dx);
  for (const w of fan.wedges) {
    if (r >= w.rInner && r <= w.rOuter && angle >= w.startAngle && angle <= w.endAngle) {
      return w.node;
    }
  }
  return undefined;
}
