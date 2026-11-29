import { BitmapText, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { cardDate, displayName, life, marriageLocality } from './format';
import type { MarriageCaption, MarriageLabel } from './tree-routing';
import type { Direction, TreeNode, Union } from './types';

export const cardW = 258;
export const cardH = 146;
export const accent = 0x3a5a47;

const generations = [
  { fill: 0xfbf8ec, border: 0x9c9278, ink: 0x5c533c },
  { fill: 0xfaf0e4, border: 0xa68972, ink: 0x6b503c },
  { fill: 0xf8e9e8, border: 0xa58080, ink: 0x6b4a4a },
  { fill: 0xf5eaf2, border: 0x9c8295, ink: 0x614a5b },
  { fill: 0xefecf6, border: 0x8d84a3, ink: 0x554c6b },
  { fill: 0xeaf0f6, border: 0x7b8ea1, ink: 0x45586b },
  { fill: 0xeaf3ec, border: 0x7b9482, ink: 0x445e4b },
  { fill: 0xe9f3f2, border: 0x789492, ink: 0x425e5c },
];

export function generationColors(generation: number) {
  const index = generation <= 0 ? -generation : generation + 4;
  return generations[index % generations.length];
}

const ink = 0x282520;
const muted = 0x5e5a52;
const fontFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];

function style(fontSize: number, fontWeight: '500' | '600' | '700', lineHeight = 0) {
  return new TextStyle({ fontFamily, fontSize, fontWeight, lineHeight, fill: 0xffffff });
}

const nameStyle = style(19, '700', 22);
const compactNameSize = 22;
export const compactLineHeight = 26;
export const compactNameWidth = 232;
const compactNameStyle = style(compactNameSize, '700', compactLineHeight);
export const compactFont = `700 ${compactNameSize}px "Manrope Variable", system-ui, sans-serif`;
const detailsStyle = style(14, '500');
const denseDetailsStyle = style(12, '500');
const marriageHeaderHeight = 23;
const marriageLineHeight = 20;
const marriageDetailLineHeight = 18;
const marriageBottomPadding = 9;
const marriageStyle = style(16, '600', marriageLineHeight);
const marriageDetailStyle = style(13.5, '500', marriageDetailLineHeight);
const identifierStyle = style(11, '500');
// Use the browser's text shaping for scripts that need it.
const atlasText = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]+$/u;

function text(value: string, x: number, y: number, font: TextStyle, color = ink) {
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
  const fillColor = highlighted ? 0xeef4ec : 0xfcf6e8;
  const borderColor = highlighted ? accent : 0xb39766;
  const ringPrimary = highlighted ? accent : 0xb38a3e;
  const ringSecondary = highlighted ? 0x4d745c : 0xc9a050;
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

export function drawMarriageCaption(label: MarriageLabel, color: number) {
  const { left, right, top, bottom, lines, attached, stemFrom } = label;
  const x = (left + right) / 2;
  const width = right - left;
  const highlighted = color === accent;
  const fillColor = highlighted ? 0xeef4ec : 0xfcf6e8;
  const borderColor = highlighted ? accent : 0xb39766;
  const ringPrimary = highlighted ? accent : 0xb38a3e;
  const ringSecondary = highlighted ? 0x4d745c : 0xc9a050;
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
  if (ruleLength >= 10) {
    base.moveTo(x - ruleGap - ruleLength, ringY).lineTo(x - ruleGap, ringY)
      .moveTo(x + ruleGap, ringY).lineTo(x + ruleGap + ruleLength, ringY)
      .stroke({ width: 1, color: ringPrimary, alpha: highlighted ? 0.45 : 0.42 });
    base.circle(x - ruleGap, ringY, 1.3).fill({ color: ringPrimary, alpha: 0.55 });
    base.circle(x + ruleGap, ringY, 1.3).fill({ color: ringPrimary, alpha: 0.55 });
  }
  drawInterlockedRings(base, x, ringY, 5.1, fillColor, ringPrimary, ringSecondary, 1.65);

  const captions = lines.map((line, index) => {
    const isPrimary = index === 0;
    const y = top + marriageHeaderHeight + (isPrimary ? marriageLineHeight / 2 : marriageLineHeight + marriageDetailLineHeight / 2);
    const font = isPrimary ? marriageStyle : marriageDetailStyle;
    const textColor = isPrimary ? (highlighted ? 0x243b2e : ink) : muted;
    const caption = text(line, x, y, font, textColor);
    caption.anchor.set(0.5);
    return caption;
  });
  return new Container({ children: [base, ...captions] });
}

const portraitSize = 40;

function addPortrait(card: Container, texture: Texture, x: number, y: number) {
  const image = new Sprite(texture);
  image.position.set(x, y);
  image.width = image.height = portraitSize;
  const mask = new Graphics().roundRect(x, y, portraitSize, portraitSize, 3).fill(0xffffff);
  image.mask = mask;
  card.addChild(image, mask);
}

export function drawPersonCard(node: TreeNode, options: {
  active: boolean; root: boolean; detailed: boolean; lifespan: boolean;
  branchControls: boolean; portrait?: Texture; collapsed: Readonly<Partial<Record<Direction, string[]>>>;
}) {
  const { active, root, detailed, lifespan, branchControls, portrait, collapsed } = options;
  const nameWithNicknames = displayName(node);
  const alternate = node.alternateNames?.join(' · ') ?? '';
  const card = new Container({ x: node.x, y: node.y });
  const palette = generationColors(node.generation);
  const shape = new Graphics();
  shape.roundRect(-cardW / 2 + 1, -cardH / 2 + 3, cardW, cardH, 7)
    .fill({ color: 0x282520, alpha: 0.07 });
  shape.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 7)
    .fill(palette.fill).stroke({ width: active ? 2.5 : 1.25, color: active ? accent : palette.border });
  if (root) shape.roundRect(-cardW / 2 + 4, -cardH / 2 + 4, cardW - 8, cardH - 8, 4)
    .stroke({ width: 1, color: accent, alpha: 0.45 });
  if (branchControls) {
    for (const [direction, enabled, open, sign] of [
      ['up', node.canUp, node.upFamilies.length > 0, -1],
      ['down', node.canDown, node.downFamilies.length > 0, 1],
    ] as const) {
      if (!enabled) continue;
      const y = (cardH / 2 + 5) * sign;
      const closed = !open || Boolean(collapsed[direction]);
      shape.roundRect(-7, y - 6, 14, 12, 3).fill(closed ? accent : palette.fill).stroke({ width: 1.2, color: closed ? accent : palette.border });
      const color = closed ? 0xffffff : accent;
      shape.moveTo(-3, y).lineTo(3, y).stroke({ width: 1.2, color });
      if (closed) shape.moveTo(0, y - 3).lineTo(0, y + 3).stroke({ width: 1.2, color });
    }
  }
  card.addChild(shape);

  if (detailed) {
    if (portrait) addPortrait(card, portrait, -117, -61);
    const nameWidth = portrait ? 186 : 234;
    const nameX = portrait ? 23 : 0;
    const { lines, scale } = wrapName(nameWithNicknames, nameWidth, nameStyle);
    for (const [i, line] of lines.entries()) {
      const name = text(line, nameX, -62 + i * 22, nameStyle);
      name.anchor.x = 0.5;
      name.scale.x = scale;
      card.addChild(name);
    }

    const nameHeight = lines.length * 22;
    if (alternate) {
      const label = text(ellipsis(alternate, nameWidth, detailsStyle), nameX, -62 + nameHeight, detailsStyle, muted);
      label.anchor.x = 0.5;
      card.addChild(label);
    }

    let y = -62 + Math.max(portrait ? 44 : 0, nameHeight + (alternate ? 16 : 0)) + 6;
    const events = [
      ['*', cardDate(node.birth), node.birthPlace],
      ['†', cardDate(node.death), node.deathPlace],
    ].filter(([, date, place]) => date || place);
    const eventLines = events.reduce((count, [, date, place]) => count + (date && place ? 2 : 1), 0);
    const lineHeight = alternate && eventLines ? Math.min(15, (52 - y) / eventLines) : 15;
    const eventStyle = lineHeight < 14 ? denseDetailsStyle : detailsStyle;
    for (const [marker, date, place] of events) {
      card.addChild(text(marker, -117, y, eventStyle, palette.ink));
      card.addChild(text(ellipsis(date || place, 220, eventStyle), -103, y, eventStyle));
      y += lineHeight;
      if (date && place) {
        card.addChild(text(ellipsis(place, 220, eventStyle), -103, y, eventStyle, muted));
        y += lineHeight;
      }
    }
    if (node.occupation && y <= 33) {
      card.addChild(text(ellipsis(node.occupation, 234, detailsStyle), -117, y, detailsStyle, muted));
    }
    const identifier = node.id.replace(/^@|@$/g, '');
    card.addChild(text(ellipsis(identifier, 194, identifierStyle), -117, 55, identifierStyle, muted));
    const sex = node.sex === 'M' ? '♂' : node.sex === 'F' ? '♀' : '';
    if (sex) card.addChild(text(sex, 104, 52, detailsStyle, palette.ink));
  } else {
    const { lines, scale } = compactName(nameWithNicknames);
    const years = lifespan ? life(node.birth, node.death) : '';
    const imageSpace = portrait ? portraitSize + 6 : 0;
    const alternateHeight = alternate ? 18 : 0;
    const top = -(lines.length * compactLineHeight + alternateHeight + (years ? 20 : 0) + imageSpace) / 2 + imageSpace;
    if (portrait) addPortrait(card, portrait, -portraitSize / 2, top - imageSpace);
    for (const [i, line] of lines.entries()) {
      const name = text(line, 0, top + i * compactLineHeight, compactNameStyle);
      name.anchor.x = 0.5;
      name.scale.x = scale;
      card.addChild(name);
    }
    const subtitleTop = top + lines.length * compactLineHeight;
    if (alternate) {
      const label = text(ellipsis(alternate, compactNameWidth, detailsStyle), 0, subtitleTop, detailsStyle, muted);
      label.anchor.x = 0.5;
      card.addChild(label);
    }
    if (years) {
      const line = text(ellipsis(years, compactNameWidth, detailsStyle), 0, subtitleTop + alternateHeight + 4, detailsStyle, muted);
      line.anchor.x = 0.5;
      card.addChild(line);
    }
  }
  return card;
}
