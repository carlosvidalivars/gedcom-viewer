import { BitmapText, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { cardDate, displayName, life, marriageLocality } from './format';
import type { MarriageCaption, MarriageLabel } from './tree-routing';
import type { Direction, TreeNode, Union } from './types';

export const cardW = 258;
export const cardH = 146;
export const accent = 0x304d81;

const generations = [
  { fill: 0xffffdc, border: 0x655e48, ink: 0x514b35 },
  { fill: 0xffebda, border: 0x75604f, ink: 0x644e3e },
  { fill: 0xffdede, border: 0x77585b, ink: 0x68474b },
  { fill: 0xfbe0ee, border: 0x775c6d, ink: 0x664658 },
  { fill: 0xf0e1f9, border: 0x6c5c7b, ink: 0x584669 },
  { fill: 0xe1eafb, border: 0x546781, ink: 0x405774 },
  { fill: 0xe1f0e5, border: 0x5c7564, ink: 0x45644f },
  { fill: 0xe7f4f4, border: 0x5c787a, ink: 0x466468 },
];

export function generationColors(generation: number) {
  const index = generation <= 0 ? -generation : generation + 4;
  return generations[index % generations.length];
}

const ink = 0x212b35;
const muted = 0x4b5565;
const fontFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];

function style(fontSize: number, fontWeight: '500' | '700', lineHeight = 0) {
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
const marriageStyle = style(15, '500', 18);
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

export function marriageCaption(union: Union): MarriageCaption | undefined {
  const values = [cardDate(union.marriageDate ?? ''), marriageLocality(union.marriagePlace ?? '')];
  const lines = values.filter(value => value.trim()).map(value => ellipsis(value, 210, marriageStyle));
  if (!lines.length) return;
  const width = Math.max(...lines.map(line => measure(line, marriageStyle))) + 18;
  return { lines, width: Math.ceil(width), height: lines.length * 18 + 10 };
}

export function drawMarriageCaption(label: MarriageLabel, color: number) {
  const { left, right, top, bottom, lines, stemFrom } = label;
  const x = (left + right) / 2;
  const base = new Graphics();
  if (stemFrom !== undefined) base.moveTo(x, stemFrom).lineTo(x, top).stroke({ width: 1.5, color });
  base.roundRect(left, top, right - left, bottom - top, 4)
    .fill(0xfff8ef).stroke({ width: 1.5, color });
  const captions = lines.map((line, index) => {
    const caption = text(line, x, top + 5 + index * 18, marriageStyle);
    caption.anchor.x = 0.5;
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
  shape.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 4)
    .fill(palette.fill).stroke({ width: active ? 3 : 1.8, color: active ? accent : palette.border });
  if (root) shape.roundRect(-cardW / 2 + 4, -cardH / 2 + 4, cardW - 8, cardH - 8, 2)
    .stroke({ width: 1, color: accent, alpha: 0.4 });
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
