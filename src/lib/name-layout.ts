// Keep surnames intact. Try progressively narrower word groups, and choose
// the largest type that fits both dimensions of the available space.
export function fitName(value: string, width: number, height: number, lineHeight: number,
  measure: (text: string) => number, maxLines = 4) {
  const words = value.trim().split(/\s+/u);
  const widths = words.map(measure);
  const space = measure(' ');
  let best = { lines: [words.join(' ')], scale: 0 };
  const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
  const longest = widths.reduce((a, b) => Math.max(a, b), 0);
  for (let count = 1; count <= Math.min(maxLines, words.length); count++) {
    const vertical = Math.min(1, height / (count * lineHeight));
    if (vertical <= best.scale) break;
    // Find the narrowest line width that fits in this many rows.
    let low = Math.max(longest, total / count);
    let high = total;
    for (let pass = 0; pass < 10 && high - low > 0.1; pass++) {
      const limit = (low + high) / 2;
      let used = 0;
      let rows = 1;
      for (const w of widths) {
        if (used && used + space + w > limit) { rows++; used = 0; }
        used += (used ? space : 0) + w;
      }
      if (rows > count) low = limit;
      else high = limit;
    }
    const lines: string[] = [];
    let used = 0;
    for (const [i, word] of words.entries()) {
      if (!i || used + space + widths[i] > high + 0.01) {
        lines.push(word);
        used = widths[i];
      } else {
        lines[lines.length - 1] += ' ' + word;
        used += space + widths[i];
      }
    }
    const scale = Math.min(vertical, width / Math.max(1, ...lines.map(measure)));
    if (scale > best.scale) best = { lines, scale };
  }
  return best;
}

export const overviewFont = '700 40px "Newsreader Variable", Georgia, serif';
export type NameLayout = ReturnType<typeof fitName>;

export function paintName(context: CanvasRenderingContext2D, layout: NameLayout, x: number, y: number,
  scale: number, ink: string, rotation = 0) {
  context.save();
  context.translate(x, y);
  if (rotation) context.rotate(rotation);
  context.scale(scale * layout.scale, scale * layout.scale);
  context.fillStyle = ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  layout.lines.forEach((line, i) => context.fillText(line, 0, (i - (layout.lines.length - 1) / 2) * 40 + 3));
  context.restore();
}
