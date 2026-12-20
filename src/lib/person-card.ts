import { BitmapText, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { fitName } from './name-layout';
import type { CardLevel } from './zoom';
import type { Texture } from 'pixi.js';
import { cardDate, displayName, eventNames, life, marriageLocality } from './format';
import type { MarriageCaption, MarriageLabel } from './tree-routing';
import type { Direction, TreeNode, Union } from './types';

export const cardW = 258;
export const cardH = 146;
export const accent = 0xac413b;
export const cardOutlineBaseWidth = 1.05;

const generations = [
  { fill: 0xfff2ec, border: 0xb57462, ink: 0x612f31 },
  { fill: 0xe6f6ed, border: 0x4c8973, ink: 0x414d32 },
  { fill: 0xeaf5fb, border: 0x618ca1, ink: 0x354e53 },
  { fill: 0xfff6dc, border: 0x9b713a, ink: 0x674921 },
  { fill: 0xf3effc, border: 0x74617a, ink: 0x514258 },
  { fill: 0xfff0e5, border: 0x9c5e40, ink: 0x693e2b },
  { fill: 0xf5f7df, border: 0x797342, ink: 0x524c2d },
  { fill: 0xeef2ff, border: 0x546986, ink: 0x384b64 },
  { fill: 0xfceff5, border: 0x97636d, ink: 0x643e49 },
  { fill: 0xe5f6f5, border: 0x567566, ink: 0x395347 },
];

export function generationColors(generation: number) {
  const count = generations.length;
  const index = ((-generation % count) + count) % count;
  return generations[index];
}

export function cardOutlineColor(generation: number) {
  return generationColors(generation).border;
}

const ink = 0x163831;
const muted = 0x485f59;
const fontFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];
export const displayFontFamily = ['Newsreader Variable', 'Georgia', 'serif'];

function style(fontSize: number, fontWeight: '500' | '600' | '700', lineHeight = 0, family = fontFamily) {
  return new TextStyle({ fontFamily: family, fontSize, fontWeight, lineHeight, fill: 0xffffff });
}

const nameStyle = style(23, '700', 22, displayFontFamily);
const compactNameStyle = style(31, '700', 33, displayFontFamily);
const summaryNameStyle = style(24, '700', 26, displayFontFamily);
const summaryStyle = style(17, '600', 20);
const eventSummaryStyle = style(20, '600', 24);
const storyNameStyle = style(18, '700', 18, displayFontFamily);
const storyLabelStyle = style(10, '700', 12);
const storyValueStyle = style(11, '600', 13);
const detailsStyle = style(14, '500');
const denseDetailsStyle = style(12, '500');
const marriageHeaderHeight = 23;
const marriageLineHeight = 20;
const marriageDetailLineHeight = 18;
const marriageBottomPadding = 9;
const marriageStyle = style(17.5, '600', marriageLineHeight, displayFontFamily);
const marriageDetailStyle = style(13.5, '500', marriageDetailLineHeight);
const compactMarriageStyle = style(18.5, '600', marriageLineHeight);
const compactMarriageDetailStyle = style(15, '600', marriageDetailLineHeight);
const identifierStyle = style(11, '500');
// Use the browser's text shaping for scripts that need it.
const atlasText = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]+$/u;
const crispStyles = new Set<TextStyle>([
  storyNameStyle,
  storyLabelStyle,
  storyValueStyle,
  summaryStyle,
  eventSummaryStyle,
  detailsStyle,
  denseDetailsStyle,
  marriageStyle,
  marriageDetailStyle,
  compactMarriageStyle,
  compactMarriageDetailStyle,
]);

function text(value: string, x: number, y: number, font: TextStyle, color = ink) {
  // Rasterize small/medium detail text at HiDPI resolution so dates, places,
  // and marriage captions stay sharp at 25%-100%+ zoom without atlas mipmap blur.
  const story = font === storyNameStyle || font === storyLabelStyle || font === storyValueStyle;
  const crisp = crispStyles.has(font);
  const label = !crisp && atlasText.test(value)
    ? new BitmapText({ text: value, style: font })
    : new Text({ text: value, style: font, resolution: story ? 3 : 2.5 });
  label.tint = color;
  label.position.set(x, y);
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

function splitAtWidth(value: string, width: number, font: TextStyle, suffix = '') {
  const parts = CanvasTextMetrics.graphemeSegmenter(value);
  let low = 0;
  let high = parts.length;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (measure(parts.slice(0, mid).join('') + suffix, font) <= width) low = mid;
    else high = mid - 1;
  }
  return [parts.slice(0, low).join(''), parts.slice(low).join('')] as const;
}

function singleLine(value: string) {
  return value.slice(0, 512).trim().replace(/\s+/gu, ' ');
}

function ellipsis(value: string, width: number, font: TextStyle) {
  const line = singleLine(value);
  if (measure(line, font) <= width) return line;
  return splitAtWidth(line, width, font, '…')[0].trimEnd() + '…';
}

function wrapName(name: string, width: number, font: TextStyle) {
  const value = name.trim().replace(/\s+/gu, ' ');
  const fullWidth = measure(value, font);
  if (fullWidth <= width) return { lines: [value], scale: 1 };
  const nicknameStart = value.lastIndexOf(' (');
  if (nicknameStart > 0 && value.endsWith(')')) {
    const lines = [value.slice(0, nicknameStart), value.slice(nicknameStart + 1)];
    if (lines.every(line => measure(line, font) <= width)) return { lines, scale: 1 };
  }
  const [prefix, tail] = splitAtWidth(value, Math.max(width, fullWidth / 2), font);
  const boundary = prefix.lastIndexOf(' ');
  const parts = boundary > 0 && tail && !tail.startsWith(' ') && !prefix.endsWith(' ')
    ? [prefix.slice(0, boundary), value.slice(boundary + 1)]
    : [prefix.trimEnd(), tail.trimStart()];
  const lines = parts;
  const scale = Math.min(1, width / Math.max(...lines.map(line => measure(line, font))));
  return { lines, scale };
}

function drawAttachedTab(graphics: Graphics, left: number, top: number, right: number, bottom: number, radius: number) {
  return graphics.moveTo(left, top)
    .lineTo(right, top)
    .lineTo(right, bottom - radius)
    .quadraticCurveTo(right, bottom, right - radius, bottom)
    .lineTo(left + radius, bottom)
    .quadraticCurveTo(left, bottom, left, bottom - radius)
    .closePath();
}

function drawAttachedInnerRule(graphics: Graphics, left: number, top: number, right: number, bottom: number, radius: number) {
  return graphics.moveTo(left, top)
    .lineTo(left, bottom - radius)
    .quadraticCurveTo(left, bottom, left + radius, bottom)
    .lineTo(right - radius, bottom)
    .quadraticCurveTo(right, bottom, right, bottom - radius)
    .lineTo(right, top);
}

function drawInterlockedRings(
  graphics: Graphics,
  cx: number,
  cy: number,
  radius: number,
  fillColor: number,
  primaryColor: number,
  secondaryColor: number,
  strokeWidth = 1.65,
) {
  const offset = radius * 0.68;
  const leftX = cx - offset;
  const rightX = cx + offset;
  graphics.circle(leftX, cy, radius).stroke({ width: strokeWidth, color: primaryColor });
  graphics.circle(rightX, cy, radius).stroke({ width: strokeWidth, color: secondaryColor });
  // Weave the left ring over the right ring at the upper crossing.
  const a0 = -1.25;
  const a1 = -0.38;
  const startX = leftX + radius * Math.cos(a0);
  const startY = cy + radius * Math.sin(a0);
  graphics.moveTo(startX, startY).arc(leftX, cy, radius, a0, a1)
    .stroke({ width: strokeWidth * 2, color: fillColor });
  graphics.moveTo(startX, startY).arc(leftX, cy, radius, a0, a1)
    .stroke({ width: strokeWidth, color: primaryColor });
}

export function marriageCaption(union: Union, maxWidth = 364): MarriageCaption {
  const values = [cardDate(union.marriageDate ?? ''), marriageLocality(union.marriagePlace ?? '')]
    .map(value => value.trim()).filter(Boolean);
  const summary = values.join(' · ') || 'Matrimonio';
  const horizontalPadding = 34;
  const textWidth = maxWidth - horizontalPadding;
  const single = values.length < 2 || measure(summary, marriageStyle) <= textWidth;
  const lines = single
    ? [ellipsis(summary, textWidth, marriageStyle)]
    : [ellipsis(values[0], textWidth, marriageStyle), ellipsis(values[1], textWidth, marriageDetailStyle)];
  const contentWidth = Math.ceil(Math.max(
    measure(lines[0], marriageStyle),
    lines[1] ? measure(lines[1], marriageDetailStyle) : 0,
  ));
  const width = Math.min(maxWidth, Math.max(216, contentWidth + horizontalPadding));
  const textHeight = marriageLineHeight + (lines.length > 1 ? marriageDetailLineHeight : 0);
  return { lines, width, height: marriageHeaderHeight + textHeight + marriageBottomPadding };
}

export function drawMarriageMark(graphics: Graphics, x: number, y: number, color: number, joined: boolean) {
  const highlighted = color === accent;
  const fillColor = highlighted ? 0xffe6df : 0xfffdf9;
  const borderColor = highlighted ? accent : 0xb39766;
  const ringPrimary = highlighted ? accent : 0xb38a3e;
  const ringSecondary = highlighted ? 0xa66150 : 0xc9a050;
  const w = 30;
  const h = 16;
  const top = joined ? y - 1 : y - h / 2;
  const cy = top + h / 2 + (joined ? 0.5 : 0);
  if (joined) {
    drawAttachedTab(graphics, x - w / 2, top, x + w / 2, top + h, 7)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.4 : 1.15, color: borderColor });
  } else {
    graphics.roundRect(x - w / 2, top, w, h, 8)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.4 : 1.15, color: borderColor });
  }
  drawInterlockedRings(graphics, x, cy, 4.1, fillColor, ringPrimary, ringSecondary, 1.35);
}

export function drawMarriageCaption(label: MarriageLabel, color: number, compact: boolean) {
  const { left, right, top, bottom, lines, attached, stemFrom } = label;
  const x = (left + right) / 2;
  const width = right - left;
  const highlighted = color === accent;
  const fillColor = highlighted ? 0xffe6df : 0xfffdf9;
  const borderColor = highlighted ? accent : 0xb39766;
  const ringPrimary = highlighted ? accent : 0xb38a3e;
  const ringSecondary = highlighted ? 0xa66150 : 0xc9a050;
  const innerRuleColor = highlighted ? accent : 0xc9ae7a;
  const base = new Graphics();

  if (stemFrom !== undefined) {
    base.moveTo(x, stemFrom).lineTo(x, top).stroke({ width: 1.4, color });
  }

  if (attached) {
    drawAttachedTab(base, left + 1, top + 1, right + 1, bottom + 3, 12)
      .fill({ color: 0x282520, alpha: 0.065 });
    drawAttachedTab(base, left, top - 2, right, bottom, 12)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.5 : 1.2, color: borderColor, alpha: highlighted ? 0.92 : 0.82 });
    drawAttachedInnerRule(base, left + 4, top + 2, right - 4, bottom - 4, 9)
      .stroke({ width: 0.9, color: innerRuleColor, alpha: highlighted ? 0.32 : 0.42 });
  } else {
    base.roundRect(left + 1, top + 3, width, bottom - top, 11)
      .fill({ color: 0x282520, alpha: 0.06 });
    base.roundRect(left, top, width, bottom - top, 11)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.5 : 1.2, color: borderColor, alpha: highlighted ? 0.92 : 0.82 });
    base.roundRect(left + 3.5, top + 3.5, width - 7, bottom - top - 7, 8)
      .stroke({ width: 0.85, color: innerRuleColor, alpha: highlighted ? 0.3 : 0.38 });
  }

  const ringY = top + 12;
  const ruleGap = 16;
  const ruleLength = Math.min(64, Math.max(0, width / 2 - ruleGap - 18));
  if (!compact && ruleLength >= 10) {
    base.moveTo(x - ruleGap - ruleLength, ringY).lineTo(x - ruleGap, ringY)
      .moveTo(x + ruleGap, ringY).lineTo(x + ruleGap + ruleLength, ringY)
      .stroke({ width: 1, color: ringPrimary, alpha: highlighted ? 0.45 : 0.42 });
    base.circle(x - ruleGap, ringY, 1.3).fill({ color: ringPrimary, alpha: 0.55 });
    base.circle(x + ruleGap, ringY, 1.3).fill({ color: ringPrimary, alpha: 0.55 });
  }
  drawInterlockedRings(base, x, ringY, compact ? 5.5 : 5.1, fillColor, ringPrimary, ringSecondary, compact ? 1.85 : 1.65);

  const availableWidth = width - 22;
  const captions = lines.map((line, index) => {
    const isPrimary = index === 0;
    const y = top + marriageHeaderHeight + (isPrimary ? marriageLineHeight / 2 : marriageLineHeight + marriageDetailLineHeight / 2);
    const font = compact
      ? (isPrimary ? compactMarriageStyle : compactMarriageDetailStyle)
      : (isPrimary ? marriageStyle : marriageDetailStyle);
    const textColor = isPrimary ? (highlighted ? 0x612f31 : ink) : muted;
    const caption = text(line, x, y, font, textColor);
    caption.anchor.set(0.5);
    const fit = Math.min(1, availableWidth / Math.max(1, caption.width));
    if (fit < 1) caption.scale.set(fit);
    return caption;
  });
  return new Container({ children: [base, ...captions] });
}

const portraitSize = 40;

function addPortrait(card: Container, texture: Texture, x: number, y: number, borderColor: number) {
  const frame = new Graphics();
  frame.roundRect(x - 2, y - 2, portraitSize + 4, portraitSize + 4, 7)
    .fill(0xfffdf6)
    .stroke({ width: 1, color: borderColor, alpha: 0.65 });
  const image = new Sprite(texture);
  image.position.set(x, y);
  image.width = image.height = portraitSize;
  const mask = new Graphics().roundRect(x, y, portraitSize, portraitSize, 5).fill(0xffffff);
  image.mask = mask;
  card.addChild(frame, image, mask);
}

function drawBirthMark(graphics: Graphics, cx: number, cy: number, color: number) {
  const r = 3.2;
  graphics.moveTo(cx, cy - r).lineTo(cx, cy + r)
    .moveTo(cx - r, cy).lineTo(cx + r, cy)
    .stroke({ width: 1.15, color, alpha: 0.85 });
  const d = 2.1;
  graphics.moveTo(cx - d, cy - d).lineTo(cx + d, cy + d)
    .moveTo(cx - d, cy + d).lineTo(cx + d, cy - d)
    .stroke({ width: 0.9, color, alpha: 0.65 });
}

function drawDeathMark(graphics: Graphics, cx: number, cy: number, color: number) {
  graphics.moveTo(cx, cy - 3.8).lineTo(cx, cy + 4.2)
    .moveTo(cx - 2.8, cy - 1.1).lineTo(cx + 2.8, cy - 1.1)
    .stroke({ width: 1.2, color, alpha: 0.8 });
}

function drawOrnamentalRule(graphics: Graphics, y: number, halfWidth: number, color: number, dotColor: number) {
  const gap = 6;
  if (halfWidth > gap + 4) {
    graphics.moveTo(-halfWidth, y).lineTo(-gap, y)
      .moveTo(gap, y).lineTo(halfWidth, y)
      .stroke({ width: 0.9, color, alpha: 0.42 });
  }
  graphics.moveTo(0, y - 2.1).lineTo(2.1, y).lineTo(0, y + 2.1).lineTo(-2.1, y).closePath()
    .fill({ color: dotColor, alpha: 0.55 });
}

function drawDashedRoundRect(
  graphics: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  dash = 6.5,
  gap = 4.5,
) {
  const step = dash + gap;
  const drawEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len <= 0) return;
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    for (let pos = 0; pos < len; pos += step) {
      const end = Math.min(pos + dash, len);
      graphics.moveTo(x0 + ux * pos, y0 + uy * pos).lineTo(x0 + ux * end, y0 + uy * end);
    }
  };
  drawEdge(x + r, y, x + w - r, y);
  drawEdge(x + w, y + r, x + w, y + h - r);
  drawEdge(x + w - r, y + h, x + r, y + h);
  drawEdge(x, y + h - r, x, y + r);
  graphics.moveTo(x + w - r, y).arcTo(x + w, y, x + w, y + r, r);
  graphics.moveTo(x + w, y + h - r).arcTo(x + w, y + h, x + w - r, y + h, r);
  graphics.moveTo(x + r, y + h).arcTo(x, y + h, x, y + h - r, r);
  graphics.moveTo(x, y + r).arcTo(x, y, x + r, y, r);
  return graphics;
}

function drawShield(graphics: Graphics, x: number, y: number, color: number, scale = 1) {
  const left = x - 9 * scale;
  const right = x + 9 * scale;
  const top = y - 9 * scale;
  graphics.moveTo(left, top).lineTo(right, top)
    .lineTo(right - scale, y + scale)
    .quadraticCurveTo(x + 7 * scale, y + 7 * scale, x, y + 10 * scale)
    .quadraticCurveTo(x - 7 * scale, y + 7 * scale, left + scale, y + scale)
    .closePath().fill(color).stroke({ width: 0.9, color: 0xa18451 });
  graphics.moveTo(left + scale, y - 2 * scale).lineTo(right - scale, y - 2 * scale)
    .moveTo(x, top + scale).lineTo(x, y + 8 * scale)
    .stroke({ width: 1, color: 0xf1dba4, alpha: 0.85 });
  graphics.circle(x - 4.5 * scale, y - 5.5 * scale, scale)
    .circle(x + 4.5 * scale, y + 1.5 * scale, scale).fill(0xf1dba4);
}

function drawStory(card: Container, shape: Graphics, node: TreeNode, color: number, portrait?: Texture) {
  const titleX = portrait ? -65 : -112;
  const titleWidth = 112 - titleX;
  if (portrait) addPortrait(card, portrait, -113, -61, color);
  const title = wrapName(displayName(node), titleWidth, storyNameStyle);
  title.lines.forEach((line, i) => {
    const label = text(line, titleX, -62 + i * 18, storyNameStyle, ink);
    label.scale.x = title.scale;
    card.addChild(label);
  });
  const alternate = node.alternateNames?.join(' · ');
  const subtitle = [node.occupation, alternate].filter(Boolean).join(' · ');
  if (subtitle && title.lines.length === 1) {
    card.addChild(text(ellipsis(subtitle, titleWidth, storyValueStyle), titleX, -41, storyValueStyle, muted));
  }

  const rows: [string, string][] = [];
  function add(label: string, ...parts: string[]) {
    const value = parts.filter(Boolean).join(' · ');
    if (value) rows.push([label, value]);
  }
  add('Nació', cardDate(node.birth), node.birthPlace);
  if (title.lines.length > 1 && subtitle) add(node.occupation ? 'Profesión' : 'Alias', subtitle);
  const event = node.milestone;
  if (event) add(eventNames[event.kind] ?? event.kind, cardDate(event.date), event.value, event.place);
  add('Falleció', cardDate(node.death), node.deathPlace);
  const lineHeight = rows.length > 3 ? 15 : 19;
  const first = 12 - (rows.length - 1) * lineHeight / 2;
  if (rows.length > 1) {
    shape.moveTo(-111, first).lineTo(-111, first + (rows.length - 1) * lineHeight)
      .stroke({ width: 1, color, alpha: 0.45 });
  }
  const labelWidth = Math.min(75, Math.max(38, ...rows.map(([label]) => measure(label, storyLabelStyle) + 1)));
  const valueX = -104 + labelWidth + 6;
  rows.forEach(([label, value], i) => {
    const cy = first + i * lineHeight;
    shape.circle(-111, cy, 2.4).fill(color);
    card.addChild(text(ellipsis(label, labelWidth, storyLabelStyle), -104, cy - 6, storyLabelStyle, color));
    card.addChild(text(ellipsis(value, 114 - valueX, storyValueStyle), valueX, cy - 6.5, storyValueStyle, ink));
  });
  shape.moveTo(-114, 46).lineTo(114, 46).stroke({ width: 0.8, color, alpha: 0.35 });
  const counts = [
    node.childCount && (node.childCount === 1 ? '1 hijo' : node.childCount + ' hijos'),
    node.sourceCount && (node.sourceCount === 1 ? '1 fuente' : node.sourceCount + ' fuentes'),
    node.noteCount && (node.noteCount === 1 ? '1 nota' : node.noteCount + ' notas'),
  ].filter(Boolean);
  const summary = [node.uncertain ? 'Provisional' : '', ...counts].filter(Boolean).join('   ·   ');
  const footer = text(ellipsis(summary || node.id, 226, storyLabelStyle), 0, 52, storyLabelStyle, color);
  footer.anchor.x = 0.5;
  card.addChild(footer);
}

export function drawPersonCard(node: TreeNode, options: {
  active: boolean; root: boolean; onPath?: boolean; level: CardLevel; compactDetails: boolean;
  branchControls: boolean; portrait?: Texture; collapsed: Readonly<Partial<Record<Direction, string[]>>>;
  outlineWidth?: number;
}) {
  const { active, root, onPath = false, level, branchControls, portrait, collapsed,
    outlineWidth = cardOutlineBaseWidth } = options;
  const documented = !node.uncertain;
  const nameWithNicknames = displayName(node);
  const alternate = node.alternateNames?.join(' · ') ?? '';
  const card = new Container({ x: node.x, y: node.y });
  const palette = generationColors(node.generation);
  const pathAccent = 0xc27b26;
  const frameColor = active ? accent : onPath ? pathAccent : root ? 0x14685c : palette.border;
  const outline = active ? Math.max(outlineWidth * 1.45, 1.8) : onPath ? Math.max(outlineWidth * 1.35, 1.7) : outlineWidth;
  const shape = new Graphics();
  const left = -cardW / 2;
  const top = -cardH / 2;

  shape.roundRect(left + 2, top + 4, cardW, cardH, 12)
    .fill({ color: 0x163e35, alpha: documented ? 0.08 : 0.065 });
  if (active || onPath) {
    const halo = active ? accent : pathAccent;
    shape.roundRect(left - 4, top - 4, cardW + 8, cardH + 8, 16)
      .fill({ color: halo, alpha: active ? 0.13 : 0.11 })
      .stroke({ width: 1, color: halo, alpha: 0.58 });
  }
  shape.roundRect(left, top, cardW, cardH, 12)
    .fill(documented ? palette.fill : 0xfffaf4);
  if (documented) {
    shape.roundRect(left, top, cardW, cardH, 12)
      .stroke({ width: outline, color: frameColor });
    // A generation marker leaves the center clear for names and portraits.
    shape.roundRect(left + 5, -12, 3, 24, 1.5).fill(frameColor);
  } else {
    drawDashedRoundRect(shape, left, top, cardW, cardH, 12)
      .stroke({ width: outline, color: frameColor });
  }

  if (branchControls) {
    for (const [direction, enabled, open, sign] of [
      ['up', node.canUp, node.upFamilies.length > 0, -1],
      ['down', node.canDown, node.downFamilies.length > 0, 1],
    ] as const) {
      if (!enabled) continue;
      const y = (cardH / 2 + 5) * sign;
      const closed = !open || Boolean(collapsed[direction]);
      shape.roundRect(-8, y - 6.5, 16, 13, 6.5)
        .fill(closed ? accent : palette.fill)
        .stroke({ width: 1.2, color: closed ? accent : frameColor });
      const color = closed ? 0xffffff : accent;
      shape.moveTo(-3.2, y).lineTo(3.2, y).stroke({ width: 1.3, color });
      if (closed) shape.moveTo(0, y - 3.2).lineTo(0, y + 3.2).stroke({ width: 1.3, color });
    }
  }
  card.addChild(shape);

  if (level === 'story') {
    drawStory(card, shape, node, active ? accent : palette.ink, portrait);
  } else if (options.compactDetails) {
    // At medium scales, give each event a single line and keep the full name.
    const events = [
      { birth: true, date: node.birth, place: node.birthPlace },
      { birth: false, date: node.death, place: node.deathPlace },
    ].filter(event => event.date || event.place);
    const count = events.length + Number(Boolean(node.occupation));
    const headerHeight = 126 - (count ? 9 + count * 21 : 0);
    const title = fitName(node.name, portrait ? 180 : 226, headerHeight, 26, value => measure(value, summaryNameStyle));
    const titleHeight = Math.max(portrait ? 44 : 0, title.lines.length * 26 * title.scale);
    const top = -(titleHeight + (126 - headerHeight)) / 2;
    if (portrait) addPortrait(card, portrait, -114, top + (titleHeight - portraitSize) / 2, frameColor);
    title.lines.forEach((line, i) => {
      const label = text(line, portrait ? 24 : 0, top + titleHeight / 2 +
        (i - (title.lines.length - 1) / 2) * 26 * title.scale, summaryNameStyle, active ? accent : ink);
      label.anchor.set(0.5);
      label.scale.set(title.scale);
      card.addChild(label);
    });
    let y = top + titleHeight;
    if (count) drawOrnamentalRule(shape, y + 3, 92, frameColor, palette.ink);
    y += 9;
    for (const event of events) {
      const mark = event.birth ? drawBirthMark : drawDeathMark;
      mark(shape, -111, y + 10, palette.ink);
      const value = [cardDate(event.date), marriageLocality(event.place)].filter(Boolean).join(' · ');
      card.addChild(text(ellipsis(value, 214, summaryStyle), -101, y, summaryStyle, ink));
      y += 21;
    }
    if (node.occupation) card.addChild(text(ellipsis(node.occupation, 218, summaryStyle), -101, y, summaryStyle, muted));
  } else if (level === 'details') {
    if (portrait) addPortrait(card, portrait, -116, -59, frameColor);
    const nameWidth = portrait ? 182 : 230;
    const nameX = portrait ? 24 : 0;
    const { lines, scale } = wrapName(nameWithNicknames, nameWidth, nameStyle);
    const nameTop = -60;
    for (const [i, line] of lines.entries()) {
      const name = text(line, nameX, nameTop + i * 21, nameStyle, active ? 0x612f31 : ink);
      name.anchor.x = 0.5;
      name.scale.x = scale;
      card.addChild(name);
    }

    const nameHeight = lines.length * 21;
    if (alternate) {
      const label = text(ellipsis(alternate, nameWidth, detailsStyle), nameX, nameTop + nameHeight, detailsStyle, muted);
      label.anchor.x = 0.5;
      card.addChild(label);
    }

    const headerBottom = nameTop + Math.max(portrait ? 44 : 0, nameHeight + (alternate ? 15 : 0));
    const events = [
      ['birth', cardDate(node.birth), node.birthPlace],
      ['death', cardDate(node.death), node.deathPlace],
    ].filter(([, date, place]) => date || place);
    let y = headerBottom + 7;
    if (events.length || node.occupation) {
      drawOrnamentalRule(shape, headerBottom + 3.5, 96, frameColor, active ? accent : palette.ink);
      y = headerBottom + 9;
    }
    const eventLines = events.reduce((count, [, date, place]) => count + (date && place ? 2 : 1), 0);
    const lineHeight = eventLines ? Math.min(15, (48 - y) / eventLines) : 15;
    const eventStyle = lineHeight < 14 ? denseDetailsStyle : detailsStyle;
    const markColor = active ? accent : palette.ink;
    for (const [kind, date, place] of events) {
      const markY = y + (eventStyle === denseDetailsStyle ? 6.5 : 7.5);
      if (kind === 'birth') drawBirthMark(shape, -112, markY, markColor);
      else drawDeathMark(shape, -112, markY, markColor);
      card.addChild(text(ellipsis(date || place, 214, eventStyle), -101, y, eventStyle));
      y += lineHeight;
      if (date && place) {
        card.addChild(text(ellipsis(place, 214, eventStyle), -101, y, eventStyle, muted));
        y += lineHeight;
      }
    }
    if (node.occupation && y <= 34) {
      card.addChild(text(ellipsis(node.occupation, 228, detailsStyle), -116, y, detailsStyle, muted));
    }
    const identifier = node.id.replace(/^@|@$/g, '');
    const idLabel = text(ellipsis(identifier, documented ? 101 : 186, identifierStyle), -116, 53, identifierStyle, muted);
    idLabel.alpha = 0.78;
    card.addChild(idLabel);
    if (documented) drawShield(shape, 0, 60, frameColor);
    const sex = node.sex === 'M' ? '♂' : node.sex === 'F' ? '♀' : '';
    if (sex) {
      shape.circle(109, 57, 8.5)
        .fill({ color: frameColor, alpha: 0.12 })
        .stroke({ width: 0.9, color: frameColor, alpha: 0.42 });
      const badge = text(sex, 109, 56.5, denseDetailsStyle, markColor);
      badge.anchor.set(0.5);
      card.addChild(badge);
    }
  } else {
    const events = [
      { birth: true, date: node.birth, locality: marriageLocality(node.birthPlace) },
      { birth: false, date: node.death, locality: marriageLocality(node.deathPlace) },
    ].filter(event => event.date || event.locality);
    const eventStep = 26;
    const eventHeight = events.length ? events.length * eventStep + 10 : 0;
    const { lines, scale } = fitName(node.name, 224, cardH - 16 - eventHeight, 33,
      value => measure(value, compactNameStyle), 2);
    const lineHeight = 33 * scale;
    const titleHeight = lines.length * lineHeight;
    const top = -(titleHeight + eventHeight) / 2;
    for (const [i, line] of lines.entries()) {
      const name = text(line, 0, top + (i + 0.5) * lineHeight, compactNameStyle, active ? 0x612f31 : ink);
      name.anchor.set(0.5);
      name.scale.set(scale);
      card.addChild(name);
    }

    if (events.length) {
      drawOrnamentalRule(shape, top + titleHeight + 4, 88, frameColor, palette.ink);
    }
    events.forEach(({ birth, date, locality }, i) => {
      const y = top + titleHeight + 10 + (i + 0.5) * eventStep;
      const mark = birth ? drawBirthMark : drawDeathMark;
      mark(shape, -108, y, active ? accent : palette.ink);

      const maxWidth = 210;
      const font = eventSummaryStyle;
      const full = [cardDate(date), locality].filter(Boolean).join(' · ');
      const short = locality && date ? `${cardDate(life(date, ''))} · ${locality}` : full;
      const value = measure(full, font) > maxWidth / 0.88 ? short : full;
      const label = text(ellipsis(value, maxWidth / 0.88, font), -96, y, font, ink);
      label.anchor.y = 0.5;
      const fit = Math.min(1, maxWidth / Math.max(1, label.width));
      if (fit < 1) label.scale.set(fit);
      card.addChild(label);
    });
  }
  return card;
}
