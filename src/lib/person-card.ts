import { BitmapText, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { cardDate, displayName, life, marriageLocality } from './format';
import type { MarriageCaption, MarriageLabel } from './tree-routing';
import type { Direction, TreeNode, Union } from './types';

export type Theme = 'dark' | 'light';

export const cardW = 258;
export const cardH = 146;
export const cardOutlineBaseWidth = 1.15;

type GenerationPalette = { fill: number; border: number; ink: number };

export type TreeTheme = {
  accent: number;
  accentBright: number;
  lineColor: number;
  junctionFill: number;
  ink: number;
  secondaryInk: number;
  muted: number;
  activeNameInk: number;
  overviewInkCss: string;
  overviewMutedCss: string;
  shadowColor: number;
  shadowAlpha: number;
  shadowUncertainAlpha: number;
  cardBorderAlpha: number;
  cardWashAlpha: number;
  cardWashActiveAlpha: number;
  specularAlpha: number;
  uncertainBase: number;
  uncertainBaseAlpha: number;
  uncertainTintAlpha: number;
  portraitBg: number;
  idPillFill: number;
  idPillAlpha: number;
  branchBg: number;
  branchOpenIcon: number;
  branchClosedIcon: number;
  crestStroke: number;
  marriageFill: number;
  marriageFillActive: number;
  marriageBorder: number;
  marriageBorderActive: number;
  marriageRingPrimary: number;
  marriageRingSecondary: number;
  marriageRingPrimaryActive: number;
  marriageRingSecondaryActive: number;
  marriageTextActive: number;
  fanBorderAlpha: number;
  fanRimAlpha: number;
  generations: readonly GenerationPalette[];
};

const darkTheme: TreeTheme = {
  accent: 0xdfb15b,
  accentBright: 0xf6d591,
  lineColor: 0x526b8c,
  junctionFill: 0x101826,
  ink: 0xf2eee4,
  secondaryInk: 0xd3dde9,
  muted: 0x8ea2bc,
  activeNameInk: 0xf6d591,
  overviewInkCss: '#f2eee4',
  overviewMutedCss: '#8ea2bc',
  shadowColor: 0x02050b,
  shadowAlpha: 0.42,
  shadowUncertainAlpha: 0.26,
  cardBorderAlpha: 0.55,
  cardWashAlpha: 0.08,
  cardWashActiveAlpha: 0.12,
  specularAlpha: 0.07,
  uncertainBase: 0x0f1623,
  uncertainBaseAlpha: 0.85,
  uncertainTintAlpha: 0.48,
  portraitBg: 0x0d131d,
  idPillFill: 0x0a101a,
  idPillAlpha: 0.55,
  branchBg: 0x162033,
  branchOpenIcon: 0xf6d591,
  branchClosedIcon: 0x101622,
  crestStroke: 0x111927,
  marriageFill: 0x151f31,
  marriageFillActive: 0x242016,
  marriageBorder: 0xcfa352,
  marriageBorderActive: 0xf6d591,
  marriageRingPrimary: 0xdfb15b,
  marriageRingSecondary: 0xf0cd84,
  marriageRingPrimaryActive: 0xf6d591,
  marriageRingSecondaryActive: 0xfce6b3,
  marriageTextActive: 0xf6d591,
  fanBorderAlpha: 0.62,
  fanRimAlpha: 0.55,
  generations: [
    { fill: 0x152236, border: 0x60a5e8, ink: 0xeaf4ff }, // celestial blue
    { fill: 0x191f38, border: 0x818cf8, ink: 0xeeeffe }, // astral indigo
    { fill: 0x221c36, border: 0xb185f0, ink: 0xf4edff }, // amethyst
    { fill: 0x2a1c2e, border: 0xdf7fb1, ink: 0xfdebf4 }, // orchid rose
    { fill: 0x2d1e22, border: 0xe68478, ink: 0xfdeceb }, // ember coral
    { fill: 0x2c221b, border: 0xe6a45c, ink: 0xfdf3e7 }, // burnished amber
    { fill: 0x262418, border: 0xd9bf52, ink: 0xfbf7e4 }, // antique gold
    { fill: 0x1b271e, border: 0x8bc46a, ink: 0xf0f8ea }, // laurel sage
    { fill: 0x142723, border: 0x56c490, ink: 0xe8f9f1 }, // jade emerald
    { fill: 0x14252c, border: 0x52c0c4, ink: 0xe6f8f9 }, // deep cyan
  ],
};

const lightTheme: TreeTheme = {
  accent: 0xb88222,
  accentBright: 0xd49b38,
  lineColor: 0x7a8fa8,
  junctionFill: 0xf7f9fc,
  ink: 0x162033,
  secondaryInk: 0x34455e,
  muted: 0x5d708a,
  activeNameInk: 0x7d530b,
  overviewInkCss: '#162033',
  overviewMutedCss: '#5d708a',
  shadowColor: 0x16243d,
  shadowAlpha: 0.11,
  shadowUncertainAlpha: 0.06,
  cardBorderAlpha: 0.52,
  cardWashAlpha: 0.07,
  cardWashActiveAlpha: 0.11,
  specularAlpha: 0.65,
  uncertainBase: 0xf8fafd,
  uncertainBaseAlpha: 0.9,
  uncertainTintAlpha: 0.45,
  portraitBg: 0xffffff,
  idPillFill: 0xe8eef6,
  idPillAlpha: 0.85,
  branchBg: 0xffffff,
  branchOpenIcon: 0x9c6b16,
  branchClosedIcon: 0xffffff,
  crestStroke: 0xffffff,
  marriageFill: 0xfffcf5,
  marriageFillActive: 0xfff4d9,
  marriageBorder: 0xc28e34,
  marriageBorderActive: 0x9c6b16,
  marriageRingPrimary: 0xb88222,
  marriageRingSecondary: 0xd9a441,
  marriageRingPrimaryActive: 0x9c6b16,
  marriageRingSecondaryActive: 0xc28e34,
  marriageTextActive: 0x7d530b,
  fanBorderAlpha: 0.55,
  fanRimAlpha: 0.72,
  generations: [
    { fill: 0xf5faff, border: 0x3578c7, ink: 0x152b47 }, // cobalt porcelain
    { fill: 0xf6f6ff, border: 0x5562d6, ink: 0x1c2152 }, // periwinkle porcelain
    { fill: 0xfaf5ff, border: 0x8155d6, ink: 0x301b57 }, // amethyst porcelain
    { fill: 0xfff5fa, border: 0xc44b8a, ink: 0x521837 }, // orchid porcelain
    { fill: 0xfff6f5, border: 0xd15a4c, ink: 0x571d17 }, // terracotta rose
    { fill: 0xfff9f2, border: 0xc97b2c, ink: 0x542e0a }, // amber porcelain
    { fill: 0xfffcf2, border: 0xb08b1c, ink: 0x4a3806 }, // ochre gold
    { fill: 0xf6fcf2, border: 0x569135, ink: 0x1f3d10 }, // botanical sage
    { fill: 0xf2fcf7, border: 0x249161, ink: 0x0d3d28 }, // jade porcelain
    { fill: 0xf2fbfc, border: 0x1e8a91, ink: 0x0b3a3d }, // teal porcelain
  ],
};

export function treeTheme(theme: Theme = 'dark'): TreeTheme {
  return theme === 'light' ? lightTheme : darkTheme;
}

export function generationColors(generation: number, theme: Theme = 'dark') {
  const palette = treeTheme(theme).generations;
  const count = palette.length;
  const index = ((-generation % count) + count) % count;
  return palette[index];
}

export function cardOutlineColor(generation: number, theme: Theme = 'dark') {
  return generationColors(generation, theme).border;
}

const sansFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];
const displayFamily = ['Newsreader Variable', 'Georgia', 'serif'];

function style(
  fontSize: number,
  fontWeight: '500' | '600' | '700',
  lineHeight = 0,
  fontFamily: string[] = sansFamily,
) {
  return new TextStyle({ fontFamily, fontSize, fontWeight, lineHeight, fill: 0xffffff });
}

const nameStyle = style(20, '600', 22, displayFamily);
const compactNameSize = 23;
export const compactLineHeight = 26;
export const compactNameWidth = 230;
const compactNameStyle = style(compactNameSize, '600', compactLineHeight, displayFamily);
export const compactFont = `600 ${compactNameSize}px "Newsreader Variable", Georgia, serif`;
const detailsStyle = style(13, '500');
const denseDetailsStyle = style(11.5, '500');
const marriageHeaderHeight = 23;
const marriageLineHeight = 20;
const marriageDetailLineHeight = 18;
const marriageBottomPadding = 9;
const marriageStyle = style(15.5, '600', marriageLineHeight, displayFamily);
const marriageDetailStyle = style(12.5, '500', marriageDetailLineHeight);
const identifierStyle = style(10.5, '600');
// Use the browser's text shaping for scripts that need it.
const atlasText = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]+$/u;

function text(value: string, x: number, y: number, font: TextStyle, color: number) {
  const label = atlasText.test(value)
    ? new BitmapText({ text: value, style: font })
    : new Text({ text: value, style: font, resolution: 1.5 });
  label.tint = color;
  label.position.set(x, y);
  return label;
}

function measure(value: string, font: TextStyle) {
  return CanvasTextMetrics.measureText(value, font).width;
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
  const value = singleLine(name);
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
  const lines = parts.map(part => ellipsis(part, width / 0.78, font));
  const scale = Math.min(1, width / Math.max(...lines.map(line => measure(line, font))));
  return { lines, scale };
}

export function compactName(name: string) {
  return wrapName(name, compactNameWidth, compactNameStyle);
}

function drawTopBand(graphics: Graphics, x: number, y: number, w: number, h: number, r: number) {
  const cr = Math.min(r, h);
  return graphics
    .moveTo(x + cr, y)
    .lineTo(x + w - cr, y)
    .quadraticCurveTo(x + w, y, x + w, y + cr)
    .lineTo(x + w, y + h)
    .lineTo(x, y + h)
    .lineTo(x, y + cr)
    .quadraticCurveTo(x, y, x + cr, y)
    .closePath();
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

export function drawMarriageMark(graphics: Graphics, x: number, y: number, highlighted: boolean, joined: boolean, theme: Theme = 'dark') {
  const t = treeTheme(theme);
  const fillColor = highlighted ? t.marriageFillActive : t.marriageFill;
  const borderColor = highlighted ? t.marriageBorderActive : t.marriageBorder;
  const ringPrimary = highlighted ? t.marriageRingPrimaryActive : t.marriageRingPrimary;
  const ringSecondary = highlighted ? t.marriageRingSecondaryActive : t.marriageRingSecondary;
  const w = 32;
  const h = 17;
  const top = joined ? y - 1 : y - h / 2;
  const cy = top + h / 2 + (joined ? 0.5 : 0);
  if (joined) {
    drawAttachedTab(graphics, x - w / 2, top, x + w / 2, top + h, 7.5)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.5 : 1.15, color: borderColor, alpha: highlighted ? 0.95 : 0.82 });
  } else {
    graphics.roundRect(x - w / 2, top, w, h, 8.5)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.5 : 1.15, color: borderColor, alpha: highlighted ? 0.95 : 0.82 });
  }
  drawInterlockedRings(graphics, x, cy, 4.1, fillColor, ringPrimary, ringSecondary, 1.35);
}

export function drawMarriageCaption(label: MarriageLabel, highlighted: boolean, theme: Theme = 'dark') {
  const { left, right, top, bottom, lines, attached, stemFrom } = label;
  const x = (left + right) / 2;
  const width = right - left;
  const t = treeTheme(theme);
  const stemColor = highlighted ? t.accent : t.lineColor;
  const fillColor = highlighted ? t.marriageFillActive : t.marriageFill;
  const borderColor = highlighted ? t.marriageBorderActive : t.marriageBorder;
  const ringPrimary = highlighted ? t.marriageRingPrimaryActive : t.marriageRingPrimary;
  const ringSecondary = highlighted ? t.marriageRingSecondaryActive : t.marriageRingSecondary;
  const innerRuleColor = highlighted ? t.marriageBorderActive : t.marriageBorder;
  const base = new Graphics();

  if (stemFrom !== undefined) {
    base.moveTo(x, stemFrom).lineTo(x, top).stroke({ width: 1.5, color: stemColor });
  }

  if (attached) {
    drawAttachedTab(base, left + 1, top + 2, right + 1, bottom + 5, 12)
      .fill({ color: t.shadowColor, alpha: t.shadowAlpha * 0.85 });
    drawAttachedTab(base, left, top - 2, right, bottom, 12)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.6 : 1.2, color: borderColor, alpha: highlighted ? 0.95 : 0.78 });
    drawAttachedInnerRule(base, left + 4, top + 2, right - 4, bottom - 4, 9)
      .stroke({ width: 0.85, color: innerRuleColor, alpha: highlighted ? 0.35 : 0.28 });
  } else {
    base.roundRect(left + 1, top + 4, width, bottom - top, 11)
      .fill({ color: t.shadowColor, alpha: t.shadowAlpha * 0.82 });
    base.roundRect(left, top, width, bottom - top, 11)
      .fill(fillColor)
      .stroke({ width: highlighted ? 1.6 : 1.2, color: borderColor, alpha: highlighted ? 0.95 : 0.78 });
    base.roundRect(left + 3.5, top + 3.5, width - 7, bottom - top - 7, 8)
      .stroke({ width: 0.85, color: innerRuleColor, alpha: highlighted ? 0.32 : 0.25 });
  }

  const ringY = top + 12;
  const ruleGap = 16;
  const ruleLength = Math.min(64, Math.max(0, width / 2 - ruleGap - 18));
  if (ruleLength >= 10) {
    base.moveTo(x - ruleGap - ruleLength, ringY).lineTo(x - ruleGap, ringY)
      .moveTo(x + ruleGap, ringY).lineTo(x + ruleGap + ruleLength, ringY)
      .stroke({ width: 0.9, color: ringPrimary, alpha: highlighted ? 0.5 : 0.38 });
    base.circle(x - ruleGap, ringY, 1.35).fill({ color: ringPrimary, alpha: 0.65 });
    base.circle(x + ruleGap, ringY, 1.35).fill({ color: ringPrimary, alpha: 0.65 });
  }
  drawInterlockedRings(base, x, ringY, 5.1, fillColor, ringPrimary, ringSecondary, 1.65);

  const captions = lines.map((line, index) => {
    const isPrimary = index === 0;
    const y = top + marriageHeaderHeight + (isPrimary ? marriageLineHeight / 2 : marriageLineHeight + marriageDetailLineHeight / 2);
    const font = isPrimary ? marriageStyle : marriageDetailStyle;
    const textColor = isPrimary ? (highlighted ? t.marriageTextActive : t.ink) : t.muted;
    const caption = text(line, x, y, font, textColor);
    caption.anchor.set(0.5);
    return caption;
  });
  return new Container({ children: [base, ...captions] });
}

const portraitSize = 42;

function addPortrait(card: Container, texture: Texture, x: number, y: number, borderColor: number, bgColor: number) {
  const cx = x + portraitSize / 2;
  const cy = y + portraitSize / 2;
  const radius = portraitSize / 2;
  const frame = new Graphics();
  frame.circle(cx, cy, radius + 2.5)
    .fill(bgColor)
    .stroke({ width: 1.5, color: borderColor, alpha: 0.85 });
  const image = new Sprite(texture);
  image.position.set(x, y);
  image.width = image.height = portraitSize;
  const mask = new Graphics().circle(cx, cy, radius).fill(0xffffff);
  image.mask = mask;
  card.addChild(frame, image, mask);
}

function drawBirthMark(graphics: Graphics, cx: number, cy: number, color: number) {
  const r = 3.5;
  graphics.moveTo(cx, cy - r).lineTo(cx + 1.1, cy - 1.1)
    .lineTo(cx + r, cy).lineTo(cx + 1.1, cy + 1.1)
    .lineTo(cx, cy + r).lineTo(cx - 1.1, cy + 1.1)
    .lineTo(cx - r, cy).lineTo(cx - 1.1, cy - 1.1)
    .closePath()
    .fill({ color, alpha: 0.9 });
}

function drawDeathMark(graphics: Graphics, cx: number, cy: number, color: number) {
  graphics.moveTo(cx, cy - 4).lineTo(cx, cy + 4.2)
    .moveTo(cx - 2.9, cy - 1.2).lineTo(cx + 2.9, cy - 1.2)
    .stroke({ width: 1.35, color, alpha: 0.85 });
}

function drawDivider(graphics: Graphics, left: number, right: number, y: number, color: number) {
  graphics.circle(left + 2, y, 2).fill({ color, alpha: 0.8 });
  graphics.moveTo(left + 7, y).lineTo(right, y)
    .stroke({ width: 0.9, color, alpha: 0.34 });
}

function drawCenteredDivider(graphics: Graphics, y: number, halfWidth: number, color: number) {
  const gap = 6;
  if (halfWidth > gap + 4) {
    graphics.moveTo(-halfWidth, y).lineTo(-gap, y)
      .moveTo(gap, y).lineTo(halfWidth, y)
      .stroke({ width: 0.9, color, alpha: 0.45 });
  }
  graphics.moveTo(0, y - 2.3).lineTo(2.3, y).lineTo(0, y + 2.3).lineTo(-2.3, y).closePath()
    .fill({ color, alpha: 0.85 });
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

export function drawPersonCard(node: TreeNode, options: {
  active: boolean; root: boolean; detailed: boolean; lifespan: boolean;
  branchControls: boolean; portrait?: Texture; collapsed: Readonly<Partial<Record<Direction, string[]>>>;
  outlineWidth?: number; theme?: Theme;
}) {
  const { active, root, detailed, lifespan, branchControls, portrait, collapsed,
    outlineWidth = cardOutlineBaseWidth, theme = 'dark' } = options;
  const t = treeTheme(theme);
  const documented = !node.uncertain;
  const nameWithNicknames = displayName(node);
  const alternate = node.alternateNames?.join(' · ') ?? '';
  const card = new Container({ x: node.x, y: node.y });
  const palette = generationColors(node.generation, theme);
  const frameColor = active ? t.accent : palette.border;
  const outline = active ? Math.max(outlineWidth * 1.6, 2.0) : outlineWidth;
  const outlineColor = active ? t.accentBright : palette.border;
  const shape = new Graphics();
  const left = -cardW / 2;
  const top = -cardH / 2;
  const radius = 12;

  // Soft golden selection halo
  if (active) {
    shape.roundRect(left - 6, top - 6, cardW + 12, cardH + 12, radius + 5)
      .fill({ color: t.accentBright, alpha: 0.12 });
    shape.roundRect(left - 3, top - 3, cardW + 6, cardH + 6, radius + 2.5)
      .fill({ color: t.accentBright, alpha: 0.2 });
  }

  // Ambient shadow
  shape.roundRect(left + 1, top + 5, cardW, cardH, radius)
    .fill({ color: t.shadowColor, alpha: documented ? t.shadowAlpha : t.shadowUncertainAlpha });

  if (documented) {
    shape.roundRect(left, top, cardW, cardH, radius)
      .fill(palette.fill);
    // Subtle luminous wash in the upper band
    drawTopBand(shape, left + 0.5, top + 0.5, cardW - 1, detailed ? 56 : 44, radius - 0.5)
      .fill({ color: active ? t.accent : palette.border, alpha: active ? t.cardWashActiveAlpha : t.cardWashAlpha });
    // Crisp top generation accent stripe
    drawTopBand(shape, left + 0.5, top + 0.5, cardW - 1, 5, radius - 0.5)
      .fill({ color: active ? t.accent : palette.border, alpha: active ? 0.98 : 0.88 });
    // Subtle inner specular highlight
    shape.roundRect(left + 1, top + 1, cardW - 2, cardH - 2, radius - 1)
      .stroke({ width: 0.8, color: 0xffffff, alpha: t.specularAlpha });
    // Main contour
    shape.roundRect(left, top, cardW, cardH, radius)
      .stroke({ width: outline, color: outlineColor, alpha: active ? 0.96 : t.cardBorderAlpha });
  } else {
    shape.roundRect(left, top, cardW, cardH, radius)
      .fill({ color: t.uncertainBase, alpha: t.uncertainBaseAlpha });
    shape.roundRect(left, top, cardW, cardH, radius)
      .fill({ color: palette.fill, alpha: t.uncertainTintAlpha });
    drawDashedRoundRect(shape, left, top, cardW, cardH, radius)
      .stroke({ width: outline, color: outlineColor, alpha: active ? 0.95 : 0.72 });
  }

  // Focal person (root) celestial pole-star crest & subtle corner brackets
  if (root) {
    const ry = top + 2.5;
    shape.moveTo(0, ry - 4.5).lineTo(4.5, ry).lineTo(0, ry + 4.5).lineTo(-4.5, ry).closePath()
      .fill(t.accentBright)
      .stroke({ width: 1, color: t.crestStroke });
    const corner = 11;
    const inset = 5;
    const bx0 = left + inset;
    const bx1 = left + cardW - inset;
    const by1 = top + cardH - inset;
    shape.moveTo(bx0, by1 - corner).lineTo(bx0, by1).lineTo(bx0 + corner, by1)
      .moveTo(bx1 - corner, by1).lineTo(bx1, by1).lineTo(bx1, by1 - corner)
      .stroke({ width: 1.25, color: t.accent, alpha: 0.72 });
  }

  if (branchControls) {
    for (const [direction, enabled, open, sign] of [
      ['up', node.canUp, node.upFamilies.length > 0, -1],
      ['down', node.canDown, node.downFamilies.length > 0, 1],
    ] as const) {
      if (!enabled) continue;
      const y = (cardH / 2 + 5) * sign;
      const closed = !open || Boolean(collapsed[direction]);
      shape.roundRect(-9, y - 6.5, 18, 13, 6.5)
        .fill(closed ? t.accent : t.branchBg)
        .stroke({ width: 1.25, color: closed ? t.accentBright : frameColor, alpha: closed ? 1 : 0.85 });
      const color = closed ? t.branchClosedIcon : t.branchOpenIcon;
      shape.moveTo(-3.2, y).lineTo(3.2, y).stroke({ width: 1.4, color });
      if (closed) shape.moveTo(0, y - 3.2).lineTo(0, y + 3.2).stroke({ width: 1.4, color });
    }
  }
  card.addChild(shape);

  if (detailed) {
    if (portrait) addPortrait(card, portrait, -114, -56, frameColor, t.portraitBg);
    const nameX = portrait ? -62 : -114;
    const nameWidth = portrait ? 176 : 228;
    const { lines, scale } = wrapName(nameWithNicknames, nameWidth, nameStyle);
    const nameTop = -58;
    for (const [i, line] of lines.entries()) {
      const name = text(line, nameX, nameTop + i * 21, nameStyle, active ? t.activeNameInk : t.ink);
      name.scale.x = scale;
      card.addChild(name);
    }

    const nameHeight = lines.length * 21;
    if (alternate) {
      const label = text(ellipsis(alternate, nameWidth, detailsStyle), nameX, nameTop + nameHeight + 1, detailsStyle, t.muted);
      card.addChild(label);
    }

    const headerBottom = nameTop + Math.max(portrait ? 46 : 0, nameHeight + (alternate ? 15 : 0));
    const events = [
      ['birth', cardDate(node.birth), node.birthPlace],
      ['death', cardDate(node.death), node.deathPlace],
    ].filter(([, date, place]) => date || place);
    let y = headerBottom + 7;
    if (events.length || node.occupation) {
      drawDivider(shape, -114, 114, headerBottom + 3.5, frameColor);
      y = headerBottom + 9;
    }
    const eventLines = events.reduce((count, [, date, place]) => count + (date && place ? 2 : 1), 0);
    const lineHeight = eventLines ? Math.min(15, (47 - y) / eventLines) : 15;
    const eventStyle = lineHeight < 14 ? denseDetailsStyle : detailsStyle;
    const markColor = active ? t.accent : palette.border;
    for (const [kind, date, place] of events) {
      const markY = y + (eventStyle === denseDetailsStyle ? 6 : 7);
      if (kind === 'birth') drawBirthMark(shape, -110, markY, markColor);
      else drawDeathMark(shape, -110, markY, markColor);
      card.addChild(text(ellipsis(date || place, 212, eventStyle), -98, y, eventStyle, t.secondaryInk));
      y += lineHeight;
      if (date && place) {
        card.addChild(text(ellipsis(place, 212, eventStyle), -98, y, eventStyle, t.muted));
        y += lineHeight;
      }
    }
    if (node.occupation && y <= 34) {
      card.addChild(text(ellipsis(node.occupation, 226, detailsStyle), -114, y, detailsStyle, t.muted));
    }

    // Bottom metadata strip: ID pill on left, circular sex emblem on right
    const identifier = ellipsis(node.id.replace(/^@|@$/g, ''), 160, identifierStyle);
    const idWidth = Math.ceil(measure(identifier, identifierStyle)) + 12;
    shape.roundRect(-115, 49, idWidth, 16, 5)
      .fill({ color: t.idPillFill, alpha: t.idPillAlpha })
      .stroke({ width: 0.75, color: palette.border, alpha: 0.25 });
    const idLabel = text(identifier, -109, 51, identifierStyle, t.muted);
    card.addChild(idLabel);

    const sex = node.sex === 'M' ? '♂' : node.sex === 'F' ? '♀' : '';
    if (sex) {
      shape.circle(108, 57, 8.5)
        .fill({ color: frameColor, alpha: 0.14 })
        .stroke({ width: 1, color: frameColor, alpha: 0.52 });
      const badge = text(sex, 108, 56.5, denseDetailsStyle, markColor);
      badge.anchor.set(0.5);
      card.addChild(badge);
    }
  } else {
    const { lines, scale } = compactName(nameWithNicknames);
    const years = lifespan ? life(node.birth, node.death) : '';
    const imageSpace = portrait ? portraitSize + 8 : 0;
    const alternateHeight = alternate ? 17 : 0;
    const yearsHeight = years ? 24 : 0;
    const contentTop = -(lines.length * compactLineHeight + alternateHeight + yearsHeight + imageSpace) / 2 + imageSpace + 2;
    if (portrait) addPortrait(card, portrait, -portraitSize / 2, contentTop - imageSpace, frameColor, t.portraitBg);
    for (const [i, line] of lines.entries()) {
      const name = text(line, 0, contentTop + i * compactLineHeight, compactNameStyle, active ? t.activeNameInk : t.ink);
      name.anchor.x = 0.5;
      name.scale.x = scale;
      card.addChild(name);
    }
    const subtitleTop = contentTop + lines.length * compactLineHeight;
    if (alternate) {
      const label = text(ellipsis(alternate, compactNameWidth, detailsStyle), 0, subtitleTop, detailsStyle, t.muted);
      label.anchor.x = 0.5;
      card.addChild(label);
    }
    if (years) {
      const ruleY = subtitleTop + alternateHeight + 4;
      drawCenteredDivider(shape, ruleY, 34, frameColor);
      const line = text(ellipsis(years, compactNameWidth, detailsStyle), 0, ruleY + 7, detailsStyle, t.secondaryInk);
      line.anchor.x = 0.5;
      card.addChild(line);
    }
  }
  return card;
}
