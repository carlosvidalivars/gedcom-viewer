import { BitmapText, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { cardDate, displayName, life, marriageLocality } from './format';
import type { MarriageCaption, MarriageLabel } from './tree-routing';
import type { Direction, TreeNode, Union } from './types';

export const cardW = 258;
export const cardH = 146;
export const accent = 0x3a5a47;
// Each card gets an outline in its own hue, deepened toward the palette ink so
// the contour reads stronger than the old soft border without going black.
export const cardOutlineBaseWidth = 1.05;

function deepen(color: number, target: number, amount = 0.45) {
  const channel = (shift: number) => {
    const from = (color >> shift) & 0xff;
    return Math.round(from + (((target >> shift) & 0xff) - from) * amount);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

const generations = [
  { fill: 0xd9eaf7, border: 0x5c8db8, ink: 0x264c70 }, // sky blue
  { fill: 0xdde2fa, border: 0x6b77bd, ink: 0x333d78 }, // periwinkle
  { fill: 0xe9ddf8, border: 0x896cb8, ink: 0x4b3373 }, // lavender
  { fill: 0xf6dae8, border: 0xb0688f, ink: 0x6b2c4e }, // orchid rose
  { fill: 0xfbdad4, border: 0xc26e62, ink: 0x733228 }, // blush coral
  { fill: 0xfce3c8, border: 0xc48249, ink: 0x734218 }, // warm apricot
  { fill: 0xf8ebbd, border: 0xb5953c, ink: 0x695114 }, // honey gold
  { fill: 0xe4f0c9, border: 0x7e9e4c, ink: 0x40591c }, // meadow sage
  { fill: 0xd4f0dc, border: 0x53996b, ink: 0x215935 }, // mint green
  { fill: 0xd2efee, border: 0x4b9494, ink: 0x1e5757 }, // aqua teal
];

export function generationColors(generation: number) {
  const count = generations.length;
  const index = ((-generation % count) + count) % count;
  return generations[index];
}

export function cardOutlineColor(generation: number) {
  const palette = generationColors(generation);
  return deepen(palette.border, palette.ink);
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

export function drawPersonCard(node: TreeNode, options: {
  active: boolean; root: boolean; detailed: boolean; lifespan: boolean;
  branchControls: boolean; portrait?: Texture; collapsed: Readonly<Partial<Record<Direction, string[]>>>;
  outlineWidth?: number;
}) {
  const { active, root, detailed, lifespan, branchControls, portrait, collapsed,
    outlineWidth = cardOutlineBaseWidth } = options;
  const documented = !node.uncertain;
  const nameWithNicknames = displayName(node);
  const alternate = node.alternateNames?.join(' · ') ?? '';
  const card = new Container({ x: node.x, y: node.y });
  const palette = generationColors(node.generation);
  const frameColor = active ? accent : palette.border;
  // Keep the selection contour a little heavier than the regular one.
  const outline = active ? Math.max(outlineWidth * 1.45, 1.8) : outlineWidth;
  const outlineColor = cardOutlineColor(node.generation);
  const shape = new Graphics();

  if (active) {
    shape.roundRect(-cardW / 2 - 3, -cardH / 2 - 3, cardW + 6, cardH + 6, 13)
      .fill({ color: accent, alpha: 0.14 });
  }
  shape.roundRect(-cardW / 2 + 1, -cardH / 2 + 3, cardW, cardH, 10)
    .fill({ color: 0x282520, alpha: documented ? 0.075 : 0.045 });
  if (documented) {
    shape.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 10)
      .fill(palette.fill)
      .stroke({ width: outline, color: outlineColor });
    shape.roundRect(-cardW / 2 + 4, -cardH / 2 + 4, cardW - 8, cardH - 8, 7)
      .stroke({
        width: root ? 1.15 : 0.85,
        color: root || active ? accent : palette.border,
        alpha: root ? 0.55 : active ? 0.35 : 0.36,
      });
  } else {
    shape.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 10)
      .fill(0xfffdf3);
    shape.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 10)
      .fill({ color: palette.fill, alpha: 0.42 });
    drawDashedRoundRect(shape, -cardW / 2, -cardH / 2, cardW, cardH, 10)
      .stroke({ width: outline, color: outlineColor });
  }
  if (root) {
    // Small botanical diamond crest on the top inner frame for the focal person.
    const ry = -cardH / 2 + 4;
    shape.moveTo(0, ry - 3.2).lineTo(3.6, ry).lineTo(0, ry + 3.2).lineTo(-3.6, ry).closePath()
      .fill(accent);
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

  if (detailed) {
    if (portrait) addPortrait(card, portrait, -116, -59, frameColor);
    const nameWidth = portrait ? 182 : 230;
    const nameX = portrait ? 24 : 0;
    const { lines, scale } = wrapName(nameWithNicknames, nameWidth, nameStyle);
    const nameTop = -60;
    for (const [i, line] of lines.entries()) {
      const name = text(line, nameX, nameTop + i * 21, nameStyle, active ? 0x243b2e : ink);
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
    const idLabel = text(ellipsis(identifier, 186, identifierStyle), -116, 53, identifierStyle, muted);
    idLabel.alpha = 0.78;
    card.addChild(idLabel);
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
    const { lines, scale } = compactName(nameWithNicknames);
    const years = lifespan ? life(node.birth, node.death) : '';
    const imageSpace = portrait ? portraitSize + 8 : 0;
    const alternateHeight = alternate ? 18 : 0;
    const yearsHeight = years ? 24 : 0;
    const top = -(lines.length * compactLineHeight + alternateHeight + yearsHeight + imageSpace) / 2 + imageSpace;
    if (portrait) addPortrait(card, portrait, -portraitSize / 2, top - imageSpace, frameColor);
    for (const [i, line] of lines.entries()) {
      const name = text(line, 0, top + i * compactLineHeight, compactNameStyle, active ? 0x243b2e : ink);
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
      const ruleY = subtitleTop + alternateHeight + 3;
      drawOrnamentalRule(shape, ruleY, 34, frameColor, active ? accent : palette.ink);
      const line = text(ellipsis(years, compactNameWidth, detailsStyle), 0, ruleY + 6, detailsStyle, muted);
      line.anchor.x = 0.5;
      card.addChild(line);
    }
  }
  return card;
}
