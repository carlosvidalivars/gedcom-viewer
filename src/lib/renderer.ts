import 'pixi.js/unsafe-eval';
import { Application, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { accent, cardH, cardOutlineBaseWidth, cardOutlineColor, cardW, compactFont, compactLineHeight, compactName,
  compactNameWidth, drawMarriageCaption, drawMarriageMark, drawPersonCard, generationColors, marriageCaption } from './person-card';
import { createPortraitCache } from './portraits';
import { displayName } from './format';
import { buildHybridLayout, drawHybridFan, drawOverviewFan, hitHybridFan } from './hybrid-fan';
import type { HybridFan } from './hybrid-fan';
import type { PortraitSource } from './photo-source';
import { bridgeHalfHeight, routeUnions } from './tree-routing';
import type { Bounds, Connector, MarriageLabel, Point } from './tree-routing';
import type { Branches, Direction, Layout, TreeNode } from './types';

const lineColor = 0x6b563b;
const focusDuration = 700;
const cssColor = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

type Camera = Point & { scale: number };
type Pose = Point & { alpha: number };
type FadingLinks = { connectors: Connector[]; offset: Point; alpha: number };
type FocusTransition = {
  at: number;
  from: Map<string, Pose>;
  leaving: { node: TreeNode; pose: Pose }[];
  links: FadingLinks[];
};
type FocusFrame = { scene: FocusTransition; mix: number; enterAlpha: number; exitAlpha: number };
type LinkGraphics = {
  container: Container; foliage: Graphics; edges: Graphics; active: Graphics; marks: Graphics; captions: Container;
  labels: Map<MarriageLabel, { view: Container; color: number }>;
};

function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
function inside(bounds: Bounds, x: number, y: number, pad = 0) {
  return x >= bounds.left - pad && x <= bounds.right + pad && y >= bounds.top - pad && y <= bounds.bottom + pad;
}
function intersects(a: Bounds, b: Bounds) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

// Card outlines are drawn in world units, so their screen thickness shrinks
// with the camera. Quantize the boosted width to a few steps: it stays just
// under one screen pixel when zooming out without rebuilding cards per frame.
const outlineSteps = [cardOutlineBaseWidth, 2, 3, 4, 6, 8, 12, 16, 24, 32];
function cardOutlineWidth(scale: number) {
  const target = 0.8 / Math.max(scale, 0.00001);
  for (const step of outlineSteps) if (step >= target) return step;
  return outlineSteps[outlineSteps.length - 1];
}

function shift(bounds: Bounds, x: number, y: number): Bounds {
  return { left: bounds.left + x, right: bounds.right + x, top: bounds.top + y, bottom: bounds.bottom + y };
}

function easeInOut(t: number) { return t * t * (3 - 2 * t); }
function easeOut(t: number) { return 1 - (1 - t) ** 3; }
function fadeOut(t: number) { return 1 - easeInOut(clamp(t / 0.64, 0, 1)); }
function fadeIn(t: number) { return easeInOut(clamp((t - 0.22) / 0.78, 0, 1)); }

function nodePose(node: TreeNode, frame: FocusFrame): Pose {
  const from = frame.scene.from.get(node.key);
  if (!from) return { x: node.x, y: node.y, alpha: frame.enterAlpha };
  const t = frame.mix;
  return { x: from.x + (node.x - from.x) * t, y: from.y + (node.y - from.y) * t,
    alpha: from.alpha + (1 - from.alpha) * t };
}

function drawVisibleLine(graphics: Graphics, a: Point, b: Point, view: Bounds, dashed = false) {
  const dash = 6.5;
  const gap = 4.5;
  const step = dash + gap;
  if (a.x === b.x && a.x >= view.left && a.x <= view.right) {
    const top = Math.max(view.top, Math.min(a.y, b.y));
    const bottom = Math.min(view.bottom, Math.max(a.y, b.y));
    if (top < bottom) {
      if (!dashed) graphics.moveTo(a.x, top).lineTo(a.x, bottom);
      else {
        for (let pos = top; pos < bottom; pos += step) {
          graphics.moveTo(a.x, pos).lineTo(a.x, Math.min(pos + dash, bottom));
        }
      }
    }
  } else if (a.y === b.y && a.y >= view.top && a.y <= view.bottom) {
    const left = Math.max(view.left, Math.min(a.x, b.x));
    const right = Math.min(view.right, Math.max(a.x, b.x));
    if (left < right) {
      if (!dashed) graphics.moveTo(left, a.y).lineTo(right, a.y);
      else {
        for (let pos = left; pos < right; pos += step) {
          graphics.moveTo(pos, a.y).lineTo(Math.min(pos + dash, right), a.y);
        }
      }
    }
  }
}

function drawSprigs(graphics: Graphics, a: Point, b: Point, view: Bounds, highlighted: boolean) {
  const horizontal = a.y === b.y;
  const start = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
  const end = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
  const cross = horizontal ? a.y : a.x;
  const viewStart = horizontal ? view.left : view.top;
  const viewEnd = horizontal ? view.right : view.bottom;
  const crossStart = horizontal ? view.top : view.left;
  const crossEnd = horizontal ? view.bottom : view.right;
  if (end - start < 52 || cross < crossStart - 22 || cross > crossEnd + 22) return;

  const pitch = horizontal ? 83 : 67;
  const origin = start + 24;
  const first = Math.max(0, Math.ceil((viewStart - 26 - origin) / pitch));
  const last = Math.min(end - 24, viewEnd + 26);
  for (let index = first, at = origin + first * pitch; at <= last; index++, at += pitch) {
    const direction = index % 2 ? -1 : 1;
    const spread = horizontal ? 7.5 : 17;
    const x = (advance: number, away: number) => horizontal ? at + advance : cross + away * direction;
    const y = (advance: number, away: number) => horizontal ? cross + away * direction : at - advance;
    for (const [offset, side] of [[0, 1], [10, -1]] as const) {
      const w = spread * side;
      graphics.moveTo(x(offset, 0), y(offset, 0))
        .quadraticCurveTo(x(offset + 3, w), y(offset + 3, w), x(offset + 15, w), y(offset + 15, w))
        .quadraticCurveTo(x(offset + 11, 0), y(offset + 11, 0), x(offset, 0), y(offset, 0))
        .closePath().fill({ color: side === 1 ? 0x6e793c : 0x8c8a47, alpha: highlighted ? 0.8 : 0.62 });
      graphics.moveTo(x(offset, 0), y(offset, 0))
        .quadraticCurveTo(x(offset + 6, w * 0.5), y(offset + 6, w * 0.5), x(offset + 11, w * 0.8), y(offset + 11, w * 0.8))
        .stroke({ width: 0.7, color: 0x494e2d, alpha: 0.66 });
    }
  }
}

function linkGraphics(): LinkGraphics {
  const foliage = new Graphics();
  const edges = new Graphics();
  const active = new Graphics();
  const marks = new Graphics();
  const captions = new Container();
  const container = new Container({ children: [foliage, edges, active, marks, captions] });
  return { container, foliage, edges, active, marks, captions, labels: new Map() };
}

function drawLinks(segments: Connector[], bounds: Bounds, selected: string,
  { foliage, edges, active, marks, captions, labels }: LinkGraphics, showCaptions: boolean, showFoliage: boolean) {
  foliage.clear();
  edges.clear();
  active.clear();
  marks.clear();
  for (const segment of segments) {
    if (!intersects(segment.bounds, bounds)) continue;
    const highlighted = segment.members.includes(selected);
    const target = highlighted ? active : edges;
    for (const path of segment.paths) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        drawVisibleLine(target, a, b, bounds);
        if (showFoliage) drawSprigs(foliage, a, b, bounds, highlighted);
      }
    }
    for (const path of segment.dashedPaths) {
      for (let i = 1; i < path.length; i++) drawVisibleLine(target, path[i - 1], path[i], bounds, true);
    }
  }
  edges.stroke({ width: 2.6, color: lineColor, alpha: 0.86 });
  active.stroke({ width: 3.7, color: accent, alpha: 0.95 });
  const visible = new Set<MarriageLabel>();
  for (const { junction, married, joined, members, bridge, marriageLabel, bounds: segmentBounds } of segments) {
    const highlighted = members.includes(selected);
    const color = highlighted ? accent : lineColor;
    if (showCaptions && marriageLabel && intersects(bounds, marriageLabel)) {
      visible.add(marriageLabel);
      const current = labels.get(marriageLabel);
      if (current?.color !== color) {
        current?.view.destroy({ children: true });
        const view = drawMarriageCaption(marriageLabel, color);
        captions.addChild(view);
        labels.set(marriageLabel, { view, color });
      }
    }
    if (bridge && intersects(bounds, segmentBounds)) {
      const palette = generationColors(bridge.generation);
      marks.roundRect(bridge.left - 1, bridge.y - bridgeHalfHeight, bridge.right - bridge.left + 2,
        2 * bridgeHalfHeight, 3).fill(palette.fill).stroke({ width: highlighted ? 2 : 1.5, color });
    }
    if (!inside(bounds, junction.x, junction.y, 18)) continue;
    if (married) {
      if (showCaptions && marriageLabel) continue;
      drawMarriageMark(marks, junction.x, junction.y, color, joined);
    } else marks.circle(junction.x, junction.y, 2.5).fill(color);
  }
  for (const [label, { view }] of labels) {
    if (visible.has(label)) continue;
    view.destroy({ children: true });
    labels.delete(label);
  }
}

function drawOverviewLinks(context: CanvasRenderingContext2D, segments: Connector[], bounds: Bounds,
  x: number, y: number, scale: number, alpha: number) {
  if (alpha <= 0) return;
  context.globalAlpha = alpha;
  context.strokeStyle = cssColor(lineColor);
  context.lineWidth = Math.max(0.45, 1.5 * scale);
  for (const dashed of [false, true]) {
    context.save();
    if (dashed) context.setLineDash([Math.max(1.5, 6.5 * scale), Math.max(1, 4.5 * scale)]);
    context.beginPath();
    let any = false;
    for (const segment of segments) {
      if (!intersects(bounds, segment.bounds)) continue;
      const list = dashed ? segment.dashedPaths : segment.paths;
      for (const path of list) {
        any = true;
        context.moveTo(x + path[0].x * scale, y + path[0].y * scale);
        for (let i = 1; i < path.length; i++) {
          context.lineTo(x + path[i].x * scale, y + path[i].y * scale);
        }
      }
    }
    if (any) context.stroke();
    context.restore();
  }
  for (const { bridge, bounds: segmentBounds } of segments) {
    if (!bridge || !intersects(bounds, segmentBounds)) continue;
    context.fillStyle = cssColor(generationColors(bridge.generation).border);
    const bandHeight = Math.max(1, 2 * bridgeHalfHeight * scale);
    context.fillRect(x + bridge.left * scale, y + bridge.y * scale - bandHeight / 2,
      (bridge.right - bridge.left) * scale, bandHeight);
  }
}

export async function createRenderer(host: HTMLElement, actions: {
  select: (node: TreeNode) => void;
  branch: (key: string, direction: Direction) => void;
  zoom: (value: number) => void;
}) {
  const application = new Application();
  const resolution = Math.min(window.devicePixelRatio, 2);
  await Promise.all([
    application.init({ preference: ['webgl', 'canvas'], backgroundAlpha: 0, antialias: true,
      autoStart: false, resolution, autoDensity: true }),
    document.fonts.load('700 18px "Manrope Variable"'),
    document.fonts.load('500 15px "Manrope Variable"'),
    document.fonts.load('700 25px "Newsreader Variable"'),
  ]);
  const canvas = application.canvas;
  canvas.setAttribute('aria-label', 'Árbol genealógico interactivo');
  canvas.setAttribute('role', 'img');
  host.appendChild(canvas);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const links = linkGraphics();
  const connections = links.container;
  const oldConnections = new Container();
  const linkLayers: LinkGraphics[] = [];
  const overviewSource = new CanvasSource({ width: 1, height: 1, resolution, transparent: true });
  const overviewTexture = new Texture({ source: overviewSource, dynamic: true });
  const overview = new Sprite(overviewTexture);
  const overviewNames = new Map<string, ReturnType<typeof compactName>>();
  const fanLayer = new Container();
  const cards = new Container();
  const world = new Container();
  world.addChild(oldConnections, connections, fanLayer, cards);
  application.stage.addChild(world, overview);
  const views = new Map<string, { container: Container; style: string }>();
  const portraits = createPortraitCache(schedule);
  const rows = new Map<number, TreeNode[]>();
  let hybridMode = false;
  let rawLayout: Layout | undefined;
  let fan: HybridFan | undefined;
  let fanView: { container: Container; style: string } | undefined;
  let segments: Connector[] = [];
  let nodes: TreeNode[] = [];
  let treeBounds: Bounds | undefined;
  let overviewFrame: { camera: Camera; width: number; height: number; selected: string; coversTree: boolean } | undefined;
  let selected = '';
  let selectedNode: TreeNode | undefined;
  let focusKey = '';
  let collapsed: Branches = {};
  let camera: Camera = { x: 0, y: 0, scale: 1 };
  let width = 1;
  let height = 1;
  let requested = 0;
  let motion: { from: Camera; to: Camera; at: number; duration: number; easing: typeof easeInOut } | undefined;
  let transition: FocusTransition | undefined;

  function viewport(padding = 0): Bounds {
    return { left: (-camera.x - padding) / camera.scale, top: (-camera.y - padding) / camera.scale,
      right: (width - camera.x + padding) / camera.scale, bottom: (height - camera.y + padding) / camera.scale };
  }

  function visit(bounds: Bounds, onNode: (node: TreeNode) => void) {
    for (const [y, row] of rows) {
      if (y < bounds.top - cardH / 2 - 16 || y > bounds.bottom + cardH / 2 + 16) continue;
      let low = 0;
      let high = row.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (row[mid].x < bounds.left - cardW / 2) low = mid + 1;
        else high = mid;
      }
      for (let i = low; i < row.length && row[i].x <= bounds.right + cardW / 2; i++) onNode(row[i]);
    }
  }

  function focusFrame(now: number): FocusFrame | undefined {
    if (!transition || reducedMotion.matches) return;
    const progress = clamp((now - transition.at) / focusDuration, 0, 1);
    if (progress < 1) return { scene: transition, mix: easeInOut(progress),
      enterAlpha: fadeIn(progress), exitAlpha: fadeOut(progress) };
  }

  function visitFrame(bounds: Bounds, frame: FocusFrame | undefined,
    onNode: (node: TreeNode, point: Point, alpha: number) => void, includeLeaving = true) {
    if (!frame) {
      visit(bounds, node => onNode(node, node, 1));
      return;
    }
    if (includeLeaving && frame.exitAlpha > 0) {
      for (const { node, pose } of frame.scene.leaving) {
        if (inside(bounds, pose.x, pose.y, cardW / 2)) onNode(node, pose, pose.alpha * frame.exitAlpha);
      }
    }
    // The final rows are a spatial index only once the cards stop moving.
    for (const node of nodes) {
      const pose = nodePose(node, frame);
      if (pose.alpha > 0 && inside(bounds, pose.x, pose.y, cardW / 2)) onNode(node, pose, pose.alpha);
    }
  }

  function drawFadingLinks(bounds: Bounds, frame: FocusFrame | undefined, showCaptions: boolean, showFoliage: boolean) {
    const opacity = frame?.exitAlpha ?? 0;
    const layers = frame && opacity > 0 ? frame.scene.links : [];
    while (linkLayers.length > layers.length) linkLayers.pop()?.container.destroy({ children: true });
    for (const [index, layer] of layers.entries()) {
      let view = linkLayers[index];
      if (!view) {
        view = linkGraphics();
        linkLayers.push(view);
        oldConnections.addChild(view.container);
      }
      const { offset, connectors, alpha } = layer;
      view.container.position.set(offset.x, offset.y);
      view.container.alpha = alpha * opacity;
      drawLinks(connectors, shift(bounds, -offset.x, -offset.y), selected, view, showCaptions, showFoliage);
    }
  }

  function render(now: number) {
    requested = 0;
    if (motion) {
      const fraction = reducedMotion.matches ? 1 : clamp((now - motion.at) / motion.duration, 0, 1);
      const t = motion.easing(fraction);
      const { from, to } = motion;
      camera = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
        scale: from.scale + (to.scale - from.scale) * t };
      if (fraction === 1) motion = undefined;
      else schedule();
    }
    const changing = focusFrame(now);
    if (changing) schedule();
    else transition = undefined;
    world.position.set(camera.x, camera.y);
    world.scale.set(camera.scale);
    actions.zoom(camera.scale >= 0.1 ? Math.round(camera.scale * 100) : Number((camera.scale * 100).toPrecision(2)));
    const bounds = viewport(20);
    const batched = camera.scale < 0.14;
    overview.visible = batched;
    world.visible = !batched;
    const detailed = camera.scale >= 0.63;
    const showCaptions = camera.scale >= 0.30;
    const showFoliage = camera.scale >= 0.22;
    const lifespan = camera.scale >= 0.3 && !detailed;
    const branchControls = camera.scale >= 0.63;
    const showPortraits = camera.scale >= 0.25;
    const outline = cardOutlineWidth(camera.scale);
    const visible = new Set<string>();
    const visiblePortraits = new Set<string>();
    if (batched) drawOverview(bounds, changing);
    else {
      drawFadingLinks(bounds, changing, showCaptions, showFoliage);
      connections.alpha = changing?.enterAlpha ?? 1;
      if (connections.alpha > 0) drawLinks(segments, bounds, selected, links, showCaptions, showFoliage);
      if (fan) {
        const fanDetails = camera.scale >= 0.32;
        const fanStyle = `${selected}|${focusKey}|${fanDetails}|${outline}`;
        if (fanView?.style !== fanStyle) {
          fanView?.container.destroy({ children: true });
          const container = drawHybridFan(fan, selected, focusKey, fanDetails, outline);
          fanLayer.addChild(container);
          fanView = { container, style: fanStyle };
        }
        fanLayer.visible = true;
        fanLayer.alpha = changing?.enterAlpha ?? 1;
      } else {
        if (fanView) {
          fanView.container.destroy({ children: true });
          fanView = undefined;
        }
        fanLayer.visible = false;
      }
      visitFrame(bounds, changing, (node, point, alpha) => {
        visible.add(node.key);
        const active = node.key === selected;
        const root = node.key === focusKey;
        const collapsedFlags = collapsed[node.key] ?? {};
        const portrait = showPortraits && node.portraits ? portraits.pick(node.portraits, visiblePortraits) : undefined;
        const style = [active, root, detailed, lifespan, branchControls, outline, portrait?.uid,
          Object.keys(collapsedFlags).join(',')].join('|');
        let current = views.get(node.key);
        if (current?.style !== style) {
          current?.container.destroy({ children: true });
          const container = drawPersonCard(node, {
            active, root, detailed, lifespan, branchControls, portrait, collapsed: collapsedFlags, outlineWidth: outline,
          });
          cards.addChild(container);
          current = { container, style };
          views.set(node.key, current);
        }
        current.container.position.set(point.x, point.y);
        current.container.alpha = alpha;
      });
    }
    for (const [id, view] of views) {
      if (!visible.has(id)) {
        view.container.destroy({ children: true });
        views.delete(id);
      }
    }
    portraits.update(visiblePortraits);
    application.render();
  }

  function drawOverview(bounds: Bounds, changing: FocusFrame | undefined) {
    // Retain a fitted overview while changing the camera. A complete snapshot
    // can be transformed without rerasterizing thousands of subpixel labels.
    if (!changing && overviewFrame?.coversTree && overviewFrame.selected === selected &&
        overviewFrame.width === width && overviewFrame.height === height) {
      const previous = overviewFrame.camera;
      const factor = camera.scale / previous.scale;
      // A tight range keeps the rasterized outlines from thinning or blurring
      // while the bitmap is reused during a zoom.
      if (factor >= 0.8 && factor <= 1.25) {
        overview.scale.set(factor);
        overview.position.set(camera.x - previous.x * factor, camera.y - previous.y * factor);
        return;
      }
    }
    overview.scale.set(1);
    overview.position.set(0);
    overviewSource.resize(width, height);
    const context = overviewSource.context2D;
    const { x, y, scale } = camera;
    context.setTransform(resolution, 0, 0, resolution, 0, 0);
    context.clearRect(0, 0, width, height);
    const cardWidth = Math.max(0.8, cardW * scale);
    const cardHeight = Math.max(0.8, cardH * scale);
    if (changing) {
      for (const { offset, connectors, alpha } of changing.scene.links) {
        drawOverviewLinks(context, connectors, shift(bounds, -offset.x, -offset.y),
          x + offset.x * scale, y + offset.y * scale, scale, alpha * changing.exitAlpha);
      }
    }
    drawOverviewLinks(context, segments, bounds, x, y, scale, changing?.enterAlpha ?? 1);
    if (fan) drawOverviewFan(context, fan, selected, x, y, scale);

    let generation: number | undefined;
    context.lineWidth = 0.85;
    visitFrame(bounds, changing, (node, point, alpha) => {
      if (generation !== node.generation) {
        generation = node.generation;
        context.fillStyle = cssColor(generationColors(generation).fill);
        context.strokeStyle = cssColor(cardOutlineColor(generation));
      }
      const left = x + point.x * scale - cardWidth / 2;
      const top = y + point.y * scale - cardHeight / 2;
      context.globalAlpha = node.uncertain ? alpha * 0.45 : alpha;
      context.fillRect(left, top, cardWidth, cardHeight);
      context.strokeRect(left, top, cardWidth, cardHeight);
    });
    if (selectedNode && !fan?.byKey.has(selectedNode.key)) {
      const pose = changing ? nodePose(selectedNode, changing) : { ...selectedNode, alpha: 1 };
      if (inside(bounds, pose.x, pose.y)) {
        context.globalAlpha = pose.alpha;
        context.strokeStyle = cssColor(accent);
        const left = x + pose.x * scale - cardWidth / 2;
        const top = y + pose.y * scale - cardHeight / 2;
        context.strokeRect(left, top, cardWidth, cardHeight);
      }
    }

    context.setTransform(resolution * scale, 0, 0, resolution * scale, resolution * x, resolution * y);
    context.fillStyle = '#30271e';
    context.font = compactFont;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    visitFrame(bounds, changing, (node, point, alpha) => {
      context.globalAlpha = alpha;
      const name = displayName(node);
      let layout = overviewNames.get(name);
      if (!layout) {
        layout = compactName(name);
        overviewNames.set(name, layout);
      }
      const { lines } = layout;
      const alternate = node.alternateNames?.join(' · ');
      const top = point.y - (lines.length - 1) * compactLineHeight / 2 - (alternate ? 9 : 0);
      for (const [index, line] of lines.entries()) {
        context.fillText(line, point.x, top + index * compactLineHeight, compactNameWidth);
      }
      if (alternate) {
        context.font = '500 14px "Manrope Variable", system-ui, sans-serif';
        context.fillStyle = '#5e5a52';
        context.fillText(alternate, point.x, top + (lines.length - 1) * compactLineHeight + 21, compactNameWidth);
        context.font = compactFont;
        context.fillStyle = '#30271e';
      }
    });
    context.globalAlpha = 1;
    overviewSource.update();
    const view = viewport();
    const coversTree = Boolean(treeBounds && inside(view, treeBounds.left, treeBounds.top) &&
      inside(view, treeBounds.right, treeBounds.bottom));
    overviewFrame = changing ? undefined : { camera: { ...camera }, width, height, selected, coversTree };
  }

  function schedule() {
    if (!requested) requested = requestAnimationFrame(render);
  }
  function setCamera(to: Camera, duration = 250, easing = easeOut, at = performance.now()) {
    if (reducedMotion.matches) duration = 0;
    if (duration) motion = { from: { ...camera }, to, at, duration, easing };
    else { motion = undefined; camera = to; }
    schedule();
  }
  function fit(duration = 250) {
    const box = treeBounds;
    if (!box) return;
    const mobile = matchMedia('(max-width: 680px)').matches;
    const padX = mobile ? 28 : 52;
    const top = mobile ? 16 : width <= 660 ? 119 : 68;
    const bottom = mobile ? 64 : 60;
    const scale = clamp(Math.min((width - padX) / (box.right - box.left),
      (height - top - bottom) / (box.bottom - box.top)), 0.00003, 1.15);
    setCamera({ scale, x: width / 2 - scale * (box.left + box.right) / 2,
      y: (height + top - bottom) / 2 - scale * (box.top + box.bottom) / 2 }, duration);
  }
  function zoom(factor: number, x = width / 2, y = height / 2) {
    const scale = clamp(camera.scale * factor, 0.00003, 2.8);
    const ratio = scale / camera.scale;
    setCamera({ scale, x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio }, 0);
  }

  function center(key: string, at?: number) {
    const node = nodes.find(n => n.key === key);
    const target = node ? { x: node.x, y: node.y } : fan?.byKey.get(key)?.centroid;
    if (!target) return;
    const scale = Math.max(0.72, camera.scale);
    setCamera({ scale, x: width / 2 - target.x * scale, y: height / 2 - target.y * scale },
      at === undefined ? 250 : focusDuration, at === undefined ? easeOut : easeInOut, at);
  }

  const listener = new AbortController();
  const options = { signal: listener.signal };
  const point = (event: PointerEvent | WheelEvent) => {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const pointers = new Map<number, Point>();
  let drag = 0;

  function hit(p: Point) {
    const x = (p.x - camera.x) / camera.scale;
    const y = (p.y - camera.y) / camera.scale;
    const bounds = { left: x, right: x, top: y, bottom: y };
    let result: { node: TreeNode; direction?: Direction } | undefined;
    visitFrame(bounds, focusFrame(performance.now()), (node, point, alpha) => {
      if (alpha < 0.2) return;
      const dy = y - point.y;
      const dx = Math.abs(x - point.x);
      if (camera.scale >= 0.63 && dx <= 10 && Math.abs(Math.abs(dy) - (cardH / 2 + 5)) <= 9) {
        if (dy < 0 && node.canUp) result = { node, direction: 'up' };
        if (dy > 0 && node.canDown) result = { node, direction: 'down' };
      }
      if (!result && dx <= cardW / 2 && Math.abs(dy) <= cardH / 2) result = { node };
    }, false);
    if (!result && fan) {
      const wedgeNode = hitHybridFan(fan, x, y);
      if (wedgeNode) result = { node: wedgeNode };
    }
    return result;
  }

  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const { x, y } = point(event);
    zoom(Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.032 : 0.002)), x, y);
  }, { ...options, passive: false });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    if (!pointers.size) drag = 0;
    pointers.set(event.pointerId, point(event));
    motion = undefined;
    canvas.style.cursor = 'grabbing';
  }, options);
  canvas.addEventListener('pointermove', event => {
    const next = point(event);
    const before = pointers.get(event.pointerId);
    if (!before) { if (!pointers.size) canvas.style.cursor = hit(next) ? 'pointer' : 'grab'; return; }
    drag += Math.abs(next.x - before.x) + Math.abs(next.y - before.y);
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const previousDistance = Math.hypot(before.x - other.x, before.y - other.y);
      const nextDistance = Math.hypot(next.x - other.x, next.y - other.y);
      if (previousDistance > 1) zoom(nextDistance / previousDistance, (before.x + other.x) / 2, (before.y + other.y) / 2);
      camera.x += (next.x - before.x) / 2;
      camera.y += (next.y - before.y) / 2;
      drag = Math.max(drag, 6);
    } else if (drag >= 5) {
      camera.x += next.x - before.x;
      camera.y += next.y - before.y;
    }
    pointers.set(event.pointerId, next);
    schedule();
  }, options);
  canvas.addEventListener('pointerup', event => {
    if (!pointers.delete(event.pointerId)) return;
    canvas.style.cursor = pointers.size ? 'grabbing' : 'grab';
    const found = !pointers.size && drag < 5 ? hit(point(event)) : undefined;
    if (found?.direction) actions.branch(found.node.key, found.direction);
    else if (found) actions.select(found.node);
  }, options);
  canvas.addEventListener('pointercancel', event => {
    pointers.delete(event.pointerId);
    if (!pointers.size) canvas.style.cursor = 'grab';
  }, options);

  function beginFocus(nextNodes: TreeNode[], now: number): FocusTransition {
    const current = focusFrame(now);
    const previous = new Map<string, { node: TreeNode; pose: Pose }>();
    if (current && current.exitAlpha > 0) {
      for (const { node, pose } of current.scene.leaving) {
        previous.set(node.key, { node, pose: { ...pose, alpha: pose.alpha * current.exitAlpha } });
      }
    }
    for (const node of nodes) {
      previous.set(node.key, { node, pose: current ? nodePose(node, current) : { x: node.x, y: node.y, alpha: 1 } });
    }

    const matches = new Map<string, string>();
    const used = new Set<string>();
    function match(key: string, prior: string) {
      matches.set(key, prior);
      used.add(prior);
    }

    const root = nextNodes[0];
    const clicked = previous.get(selected);
    if (clicked?.node.id === root.id) match(root.key, clicked.node.key);
    for (const node of nextNodes) {
      if (!matches.has(node.key) && previous.has(node.key) && !used.has(node.key)) match(node.key, node.key);
    }
    const unmatched = new Map<string, string[]>();
    for (const [key, { node }] of previous) {
      if (used.has(key)) continue;
      const keys = unmatched.get(node.id) ?? [];
      keys.push(key);
      unmatched.set(node.id, keys);
    }
    for (const node of nextNodes) {
      if (matches.has(node.key)) continue;
      const key = unmatched.get(node.id)?.pop();
      if (key !== undefined) match(node.key, key);
    }

    const anchor = nextNodes.find(node => matches.get(node.key) === focusKey);
    const target = matches.has(root.key) ? root : anchor ?? nextNodes.find(node => matches.has(node.key));
    const source = target && previous.get(matches.get(target.key)!)?.pose;
    const offset = source && target ? { x: target.x - source.x, y: target.y - source.y } : { x: 0, y: 0 };
    const bounds = viewport(20);
    const incoming = new Set(nextNodes.map(node => node.key));
    const from = new Map<string, Pose>();
    const leaving: FocusTransition['leaving'] = [];
    const shifted = (pose: Pose) => ({ x: pose.x + offset.x, y: pose.y + offset.y, alpha: pose.alpha });
    for (const [key, prior] of matches) from.set(key, shifted(previous.get(prior)!.pose));
    for (const [key, { node, pose }] of previous) {
      if (!used.has(key) && !incoming.has(key) && pose.alpha > 0 && inside(bounds, pose.x, pose.y, cardW / 2)) {
        leaving.push({ node, pose: shifted(pose) });
      }
    }
    // Rebase the camera so the new focal person starts at the same screen position.
    camera.x -= offset.x * camera.scale;
    camera.y -= offset.y * camera.scale;
    const outgoing: FadingLinks[] = [];
    if (current) {
      // Keep links from both scenes when a new focus interrupts the crossfade.
      for (const layer of current.scene.links) {
        const alpha = layer.alpha * current.exitAlpha;
        if (alpha > 0.01) outgoing.push({ connectors: layer.connectors, alpha,
          offset: { x: layer.offset.x + offset.x, y: layer.offset.y + offset.y } });
      }
    }
    const alpha = current?.enterAlpha ?? 1;
    if (alpha > 0.01) outgoing.push({ connectors: segments, offset, alpha });
    return { at: now, from, leaving, links: outgoing };
  }

  const observer = new ResizeObserver(() => {
    const nextWidth = Math.max(1, host.clientWidth);
    const nextHeight = Math.max(1, host.clientHeight);
    const x = (nextWidth - width) / 2;
    const y = (nextHeight - height) / 2;
    camera.x += x;
    camera.y += y;
    if (motion) {
      motion.from.x += x;
      motion.from.y += y;
      motion.to.x += x;
      motion.to.y += y;
    }
    width = nextWidth; height = nextHeight;
    application.renderer.resize(width, height);
    schedule();
  });
  observer.observe(host);
  width = Math.max(1, host.clientWidth);
  height = Math.max(1, host.clientHeight);
  application.renderer.resize(width, height);
  camera.x = width / 2; camera.y = height / 2;

  function applyScene(layout: Layout, view: 'fit' | 'focus' | 'keep' = 'fit') {
    rawLayout = layout;
    const hybrid = hybridMode ? buildHybridLayout(layout) : { fan: undefined, lowerLayout: layout };
    const routed = routeUnions(hybrid.lowerLayout, cardW, cardH, marriageCaption);
    const now = performance.now();
    const hasPrevious = nodes.length > 0;
    if (view === 'keep') {
      const node = nodes.find(node => node.key === selected);
      const current = focusFrame(now);
      const before = node && current ? nodePose(node, current) : node;
      const after = routed.nodes.find(node => node.key === selected);
      if (before && after && inside(viewport(), before.x, before.y)) {
        motion = undefined;
        camera.x += (before.x - after.x) * camera.scale;
        camera.y += (before.y - after.y) * camera.scale;
      }
    }
    transition = view === 'focus' && hasPrevious && !reducedMotion.matches
      ? beginFocus(routed.nodes, now) : undefined;
    fan = hybrid.fan;
    if (fanView) {
      fanView.container.destroy({ children: true });
      fanView = undefined;
    }
    nodes = routed.nodes;
    selectedNode = nodes.find(node => node.key === selected) ?? fan?.byKey.get(selected)?.node;
    focusKey = nodes[0]?.key ?? '';
    segments = routed.connectors;
    for (const { container } of views.values()) container.destroy({ children: true });
    views.clear();
    overviewNames.clear();
    overviewFrame = undefined;
    rows.clear();
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const node of nodes) {
      box.left = Math.min(box.left, node.x - cardW / 2);
      box.right = Math.max(box.right, node.x + cardW / 2);
      box.top = Math.min(box.top, node.y - cardH / 2);
      box.bottom = Math.max(box.bottom, node.y + cardH / 2);
      const row = rows.get(node.y) ?? [];
      row.push(node);
      rows.set(node.y, row);
    }
    if (fan) {
      box.left = Math.min(box.left, fan.bounds.left);
      box.right = Math.max(box.right, fan.bounds.right);
      box.top = Math.min(box.top, fan.bounds.top);
      box.bottom = Math.max(box.bottom, fan.bounds.bottom);
    }
    for (const { marriageLabel: label } of segments) {
      if (!label) continue;
      box.left = Math.min(box.left, label.left);
      box.right = Math.max(box.right, label.right);
      box.top = Math.min(box.top, label.top);
      box.bottom = Math.max(box.bottom, label.bottom);
    }
    treeBounds = nodes.length ? box : undefined;
    for (const row of rows.values()) row.sort((a, b) => a.x - b.x);
    if (view === 'focus') center(focusKey, now);
    if (view === 'fit') fit(hasPrevious ? 250 : 0);
    schedule();
  }

  return {
    fit, zoom, center,
    scene: applyScene,
    setHybrid(enabled: boolean) {
      if (hybridMode === enabled) return;
      hybridMode = enabled;
      if (rawLayout) applyScene(rawLayout, 'fit');
    },
    photoSource(source: PortraitSource) {
      for (const { container } of views.values()) container.destroy({ children: true });
      views.clear();
      portraits.setSource(source);
      schedule();
    },
    selection(key: string, flags: Branches) {
      selected = key;
      selectedNode = nodes.find(node => node.key === key) ?? fan?.byKey.get(key)?.node;
      collapsed = flags;
      schedule();
    },
    destroy() {
      observer.disconnect();
      listener.abort();
      cancelAnimationFrame(requested);
      application.destroy({ removeView: true }, { children: true });
      overviewTexture.destroy(true);
      portraits.setSource();
    },
  };
}
