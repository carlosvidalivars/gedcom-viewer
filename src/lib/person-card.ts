import { BitmapText, CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { cardDate, initials, life } from './format';
import type { Direction, TreeNode } from './types';

export const cardW = 258;
export const cardH = 146;
export const accent = 0x42664b;
export const cardFill = 0xfffdf9;
export const activeFill = 0xe8efe0;

const ink = 0x202e25;
const muted = 0x506256;
const fontFamily = ['Manrope Variable', 'system-ui', 'sans-serif'];

function style(fontSize: number, fontWeight: '500' | '700', lineHeight = 0) {
  return new TextStyle({ fontFamily, fontSize, fontWeight, lineHeight, fill: 0xffffff });
}

const nameStyle = style(18, '700', 20);
const compactNameSize = 22;
export const compactLineHeight = 26;
export const compactNameWidth = 232;
const compactNameStyle = style(compactNameSize, '700', compactLineHeight);
export const compactFont = `700 ${compactNameSize}px "Manrope Variable", system-ui, sans-serif`;
const detailsStyle = style(14, '500');
const markerStyle = style(11, '700');
const avatarStyle = style(13, '700');
const selectedNameStyle = style(13, '700');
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

export function drawPersonCard(node: TreeNode, options: {
  active: boolean; root: boolean; detailed: boolean; lifespan: boolean;
  branchControls: boolean; collapsed: Readonly<Partial<Record<Direction, string[]>>>;
}) {
  const { active, root, detailed, lifespan, branchControls, collapsed } = options;
  const card = new Container({ x: node.x, y: node.y });
  const shape = new Graphics();
  shape.roundRect(-cardW / 2, -cardH / 2 + 3, cardW, cardH, 13).fill({ color: ink, alpha: 0.07 });
  shape.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 13)
    .fill(active ? activeFill : cardFill).stroke({ width: active ? 1.8 : 1, color: active ? accent : 0xd4d7c9 });
  if (root) shape.circle(cardW / 2 - 13, -cardH / 2 + 14, 3).fill(accent);
  if (detailed) {
    const avatarColor = node.sex === 'F' ? 0xeee1d5 : node.sex === 'M' ? 0xe0e8df : 0xe9e7df;
    shape.roundRect(-115, -59, 34, 34, 10).fill(active ? accent : avatarColor);
  }
  if (branchControls) {
    for (const [direction, enabled, open, sign] of [
      ['up', node.canUp, node.upFamilies.length > 0, -1],
      ['down', node.canDown, node.downFamilies.length > 0, 1],
    ] as const) {
      if (!enabled) continue;
      const y = (cardH / 2 + 5) * sign;
      const closed = !open || Boolean(collapsed[direction]);
      shape.circle(0, y, 7).fill(closed ? accent : 0xfcfaf4).stroke({ width: 1, color: 0x8e9f8c });
      const color = closed ? 0xffffff : accent;
      shape.moveTo(-3, y).lineTo(3, y).stroke({ width: 1.2, color });
      if (closed) shape.moveTo(0, y - 3).lineTo(0, y + 3).stroke({ width: 1.2, color });
    }
  }
  card.addChild(shape);

  if (detailed) {
    const monogram = text(initials(node.name), -98, -42, avatarStyle, active ? 0xffffff : muted);
    monogram.anchor.set(0.5);
    const { lines, scale } = wrapName(node.name, 184, nameStyle);
    const name = text(lines.join('\n'), -73, -59, nameStyle);
    name.scale.x = scale;
    card.addChild(monogram, name);

    let y = Math.max(-22, -59 + lines.length * 20 + 7);
    for (const [caption, first, second] of [
      ['Nac.', cardDate(node.birth), node.birthPlace],
      ['Fallec.', cardDate(node.death), node.deathPlace],
      ['Prof.', node.occupation, ''],
    ]) {
      if (!first && !second) continue;
      card.addChild(text(caption, -114, y + 1, markerStyle, accent));
      if (first) {
        card.addChild(text(ellipsis(first, 184, detailsStyle), -73, y, detailsStyle));
        y += 15;
      }
      if (second) {
        card.addChild(text(ellipsis(second, 184, detailsStyle), -73, y, detailsStyle, muted));
        y += 15;
      }
    }
  } else {
    const { lines, scale } = compactName(node.name);
    const years = lifespan ? life(node.birth, node.death) : '';
    const top = -(lines.length * compactLineHeight + (years ? 20 : 0)) / 2;
    for (const [i, line] of lines.entries()) {
      const name = text(line, 0, top + i * compactLineHeight, compactNameStyle);
      name.anchor.x = 0.5;
      name.scale.x = scale;
      card.addChild(name);
    }
    if (years) {
      const line = text(ellipsis(years, compactNameWidth, detailsStyle), 0, top + lines.length * compactLineHeight + 4, detailsStyle, muted);
      line.anchor.x = 0.5;
      card.addChild(line);
    }
  }
  return card;
}

export function selectedNameBadge(name: string, maxWidth: number) {
  const label = text(ellipsis(name, maxWidth - 20, selectedNameStyle), 10, 6, selectedNameStyle);
  const width = Math.min(maxWidth, Math.ceil(label.width) + 20);
  const shape = new Graphics().roundRect(0, 0, width, 28, 8)
    .fill(activeFill).stroke({ width: 1, color: accent });
  return { container: new Container({ children: [shape, label] }), width };
}
