import 'pixi.js/unsafe-eval';
import { bindTreeNavigation, limitPan } from './tree-navigation';
import { canPan, panMargin, type Camera, type PanFrame } from './pan-cache';
import { Application, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { accent, cardH, cardOutlineBaseWidth, cardW, drawMarriageCaption, drawMarriageMark, drawPersonCard, generationColors, marriageCaption } from './person-card';
import { createPortraitCache } from './portraits';
import { onManualPortraitFocusChange } from './portrait-framing';
import { displayName, life } from './format';
import { fitName, overviewFont, paintName, type NameLayout } from './name-layout';
import { compactViewport } from './mobile';
import { generationLabel, preferReadableMobileScale, smartDoubleTapTarget } from './mobile-tree';
import { eventSummaryScale, zoomLevel, zoomLevelWithHysteresis, zoomPresets, type ZoomLevel } from './zoom';
import { buildHybridLayout, createFanView, hitHybridFanWedge } from './hybrid-fan';
import type { FanWedge, HybridFan } from './hybrid-fan';
import type { PortraitSource } from './photo-source';
import { bridgeHalfHeight, routeUnions } from './tree-routing';
import type { Bounds, Connector, MarriageLabel, Point } from './tree-routing';
import type { Branches, Direction, Layout, TreeNode } from './types';

const lineColor = 0x53756b;
const pathLineColor = 0xc27b26;
const focusDuration = 700;
const cssColor = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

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
  container: Container; foliage: Graphics; edges: Graphics; pathEdges: Graphics; active: Graphics; marks: Graphics; captions: Container;
  labels: Map<MarriageLabel, { view: Container; color: number; compact: boolean }>;
  baseSegments?: Connector[]; baseBounds?: Bounds; baseScale?: number; baseFoliage?: boolean;
  baseGeneration: number; overlaySelected?: string; overlayPathKeys?: Set<string>; overlayGeneration: number;
};
type HitResult = { node: TreeNode; direction?: Direction; wedge?: FanWedge };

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
const outlineSteps = [0.45, 0.65, 0.85, cardOutlineBaseWidth, 2, 3, 4, 6, 8, 12, 16, 24, 32];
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
  // Anchor the dash pattern to the connector when the clipping window moves.
  const firstDash = (start: number, clip: number) => start + Math.floor((clip - start) / step) * step;
  if (a.x === b.x && a.x >= view.left && a.x <= view.right) {
    const top = Math.max(view.top, Math.min(a.y, b.y));
    const bottom = Math.min(view.bottom, Math.max(a.y, b.y));
    if (top < bottom) {
      if (!dashed) graphics.moveTo(a.x, top).lineTo(a.x, bottom);
      else {
        for (let pos = firstDash(Math.min(a.y, b.y), top); pos < bottom; pos += step) {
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
        for (let pos = firstDash(Math.min(a.x, b.x), left); pos < right; pos += step) {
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
        .closePath().fill({ color: side === 1 ? 0x4a9078 : 0x78a989, alpha: highlighted ? 0.8 : 0.62 });
      graphics.moveTo(x(offset, 0), y(offset, 0))
        .quadraticCurveTo(x(offset + 6, w * 0.5), y(offset + 6, w * 0.5), x(offset + 11, w * 0.8), y(offset + 11, w * 0.8))
        .stroke({ width: 0.7, color: 0x396859, alpha: 0.66 });
    }
  }
}

function linkGraphics(): LinkGraphics {
  const foliage = new Graphics();
  const edges = new Graphics();
  const pathEdges = new Graphics();
  const active = new Graphics();
  const marks = new Graphics();
  const captions = new Container();
  const container = new Container({ children: [foliage, edges, pathEdges, active, marks, captions] });
  return {
    container, foliage, edges, pathEdges, active, marks, captions, labels: new Map(),
    baseGeneration: 0, overlayGeneration: -1,
  };
}

const linkBandHeight = 512;
type SegmentIndex = { segments: Connector[]; bands: Map<number, Connector[]>; order: Map<Connector, number> };
const segmentIndexes = new WeakMap<Connector[], SegmentIndex>();

function indexSegments(segments: Connector[]): SegmentIndex {
  let index = segmentIndexes.get(segments);
  if (index) return index;
  const bands = new Map<number, Connector[]>();
  const order = new Map<Connector, number>();
  for (const [i, segment] of segments.entries()) {
    order.set(segment, i);
    const label = segment.marriageLabel;
    const top = label ? Math.min(segment.bounds.top, label.top) : segment.bounds.top;
    const bottom = label ? Math.max(segment.bounds.bottom, label.bottom) : segment.bounds.bottom;
    const first = Math.floor(top / linkBandHeight);
    const last = Math.floor(bottom / linkBandHeight);
    for (let band = first; band <= last; band++) {
      const list = bands.get(band);
      if (list) list.push(segment);
      else bands.set(band, [segment]);
    }
  }
  index = { segments, bands, order };
  segmentIndexes.set(segments, index);
  return index;
}

function segmentsInView(index: SegmentIndex, bounds: Bounds) {
  const first = Math.floor(bounds.top / linkBandHeight);
  const last = Math.floor(bounds.bottom / linkBandHeight);
  const seen = new Set<Connector>();
  const result: Connector[] = [];
  for (let band = first; band <= last; band++) {
    const list = index.bands.get(band);
    if (!list) continue;
    for (const segment of list) {
      if (seen.has(segment)) continue;
      seen.add(segment);
      result.push(segment);
    }
  }
  if (result.length > 1) result.sort((a, b) => (index.order.get(a) ?? 0) - (index.order.get(b) ?? 0));
  return result;
}

function segmentOnPath(segment: Connector, pathKeys: Set<string>) {
  if (pathKeys.size < 2) return false;
  let hits = 0;
  for (const key of segment.members) {
    if (pathKeys.has(key) && ++hits >= 2) return true;
  }
  return false;
}

function drawLinks(segments: Connector[], bounds: Bounds, selected: string, pathKeys: Set<string>,
  graphics: LinkGraphics, showFoliage: boolean, scale: number) {
  const { foliage, edges, pathEdges, active, marks, captions, labels } = graphics;
  const index = indexSegments(segments);
  const baseChanged = graphics.baseSegments !== segments || !graphics.baseBounds ||
    graphics.baseBounds.left !== bounds.left || graphics.baseBounds.right !== bounds.right ||
    graphics.baseBounds.top !== bounds.top || graphics.baseBounds.bottom !== bounds.bottom ||
    graphics.baseScale !== scale || graphics.baseFoliage !== showFoliage;
  const overlayChanged = baseChanged || graphics.overlaySelected !== selected ||
    graphics.overlayPathKeys !== pathKeys || graphics.overlayGeneration !== graphics.baseGeneration;
  if (!baseChanged && !overlayChanged) return;
  const candidates = segmentsInView(index, bounds);
  const compact = scale < 0.50;

  // Static base geometry: edges and foliage no longer depend on selection or
  // kinship highlighting, so selecting a person does not rebuild them.
  if (baseChanged) {
    graphics.baseSegments = segments;
    graphics.baseBounds = { ...bounds };
    graphics.baseScale = scale;
    graphics.baseFoliage = showFoliage;
    graphics.baseGeneration++;
    foliage.clear();
    edges.clear();
    for (const segment of candidates) {
      if (!intersects(segment.bounds, bounds)) continue;
      for (const path of segment.paths) {
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1];
          const b = path[i];
          drawVisibleLine(edges, a, b, bounds);
          if (showFoliage) drawSprigs(foliage, a, b, bounds, false);
        }
      }
      for (const path of segment.dashedPaths) {
        for (let i = 1; i < path.length; i++) drawVisibleLine(edges, path[i - 1], path[i], bounds, true);
      }
    }
    edges.stroke({ width: Math.max(2.6, 1 / scale), color: lineColor, alpha: 0.86 });
  }

  // Dynamic overlay: highlighted connectors, path edges, marks and captions.
  if (overlayChanged) {
    graphics.overlaySelected = selected;
    graphics.overlayPathKeys = pathKeys;
    graphics.overlayGeneration = graphics.baseGeneration;
    pathEdges.clear();
    active.clear();
    marks.clear();
    const visible = new Set<MarriageLabel>();
    let hasPathEdges = false;
    for (const segment of candidates) {
      const inView = intersects(segment.bounds, bounds);
      const labelInView = Boolean(segment.marriageLabel && intersects(bounds, segment.marriageLabel));
      if (!inView && !labelInView) continue;
      const highlighted = selected !== '' && segment.memberSet.has(selected);
      const onPath = !highlighted && segmentOnPath(segment, pathKeys);
      if (inView && (highlighted || onPath)) {
        const target = highlighted ? active : pathEdges;
        if (onPath) hasPathEdges = true;
        for (const path of segment.paths) {
          for (let i = 1; i < path.length; i++) drawVisibleLine(target, path[i - 1], path[i], bounds);
        }
        for (const path of segment.dashedPaths) {
          for (let i = 1; i < path.length; i++) drawVisibleLine(target, path[i - 1], path[i], bounds, true);
        }
      }
      const color = highlighted ? accent : onPath ? pathLineColor : lineColor;
      if (labelInView && segment.marriageLabel) {
        const marriageLabel = segment.marriageLabel;
        visible.add(marriageLabel);
        const current = labels.get(marriageLabel);
        if (current?.color !== color || current.compact !== compact) {
          current?.view.destroy({ children: true });
          const view = drawMarriageCaption(marriageLabel, color, compact);
          captions.addChild(view);
          labels.set(marriageLabel, { view, color, compact });
        }
      }
      if (inView && segment.bridge) {
        const { bridge } = segment;
        const palette = generationColors(bridge.generation);
        marks.roundRect(bridge.left - 1, bridge.y - bridgeHalfHeight, bridge.right - bridge.left + 2,
          2 * bridgeHalfHeight, 3).fill(palette.fill).stroke({ width: highlighted || onPath ? 2 : 1.5, color });
      }
      if (inView && inside(bounds, segment.junction.x, segment.junction.y, 18)) {
        if (segment.married) {
          if (!segment.marriageLabel) drawMarriageMark(marks, segment.junction.x, segment.junction.y, color, segment.joined);
        } else marks.circle(segment.junction.x, segment.junction.y, 2.5).fill(color);
      }
    }
    if (hasPathEdges) pathEdges.stroke({ width: Math.max(3.6, 1.55 / scale), color: pathLineColor, alpha: 0.96 });
    active.stroke({ width: Math.max(3.7, 1.65 / scale), color: accent, alpha: 0.95 });
    for (const [label, { view }] of labels) {
      if (visible.has(label)) continue;
      view.destroy({ children: true });
      labels.delete(label);
    }
  }
}

function drawOverviewLinks(context: CanvasRenderingContext2D, segments: Connector[], bounds: Bounds,
  x: number, y: number, scale: number, alpha: number) {
  if (alpha <= 0) return;
  context.globalAlpha = alpha;
  context.strokeStyle = cssColor(lineColor);
  context.lineWidth = scale < 0.02 ? 0.6 : 1;
  const visible: Connector[] = [];
  for (const segment of segmentsInView(indexSegments(segments), bounds)) {
    if (intersects(bounds, segment.bounds)) visible.push(segment);
  }
  for (const dashed of [false, true]) {
    context.save();
    if (dashed) context.setLineDash([Math.max(1.5, 6.5 * scale), Math.max(1, 4.5 * scale)]);
    context.beginPath();
    let any = false;
    for (const segment of visible) {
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
  for (const { bridge, married, joined, junction } of visible) {
    if (bridge) {
      context.fillStyle = cssColor(generationColors(bridge.generation).border);
      const bandHeight = Math.max(1, 5 * scale);
      context.fillRect(x + bridge.left * scale, y + bridge.y * scale - bandHeight / 2,
        (bridge.right - bridge.left) * scale, bandHeight);
    }
    if (married && scale >= 0.22) {
      const cx = x + junction.x * scale;
      const cy = y + (junction.y + (joined ? 10 : 0)) * scale;
      context.fillStyle = '#fffdf9';
      context.strokeStyle = '#996924';
      context.beginPath();
      context.roundRect(cx - 16 * scale, cy - 9 * scale, 32 * scale, 18 * scale, 8 * scale);
      context.fill();
      for (const offset of [-3.6, 3.6]) {
        context.beginPath();
        context.arc(cx + offset * scale, cy, 5.4 * scale, 0, 2 * Math.PI);
        context.stroke();
      }
    }
  }
}

export async function createRenderer(host: HTMLElement, actions: {
  select: (node: TreeNode) => void;
  branch: (key: string, direction: Direction) => void;
  zoom: (value: number, level: ZoomLevel) => void;
  emptyTap?: () => void;
}) {
  const application = new Application();
  const resolution = Math.min(window.devicePixelRatio || 1, matchMedia(compactViewport).matches ? 2 : 2.5);
  await Promise.all([
    application.init({ preference: ['webgl', 'canvas'], backgroundAlpha: 0, antialias: true,
      // Pointer handling and spatial hit testing are implemented on the canvas below.
      eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
      autoStart: false, resolution, autoDensity: true }),
    document.fonts.load('700 18px "Manrope Variable"'),
    document.fonts.load('600 18px "Manrope Variable"'),
    document.fonts.load('500 15px "Manrope Variable"'),
    document.fonts.load('700 25px "Newsreader Variable"'),
    document.fonts.load('600 18px "Newsreader Variable"'),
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
  let overviewBitmapW = 1;
  let overviewBitmapH = 1;
  const overviewTexture = new Texture({ source: overviewSource, dynamic: true });
  const overview = new Sprite(overviewTexture);
  const nameLayouts = new WeakMap<TreeNode, NameLayout>();
  const preview = document.createElement('div');
  preview.className = 'tree-preview';
  preview.hidden = true;
  const previewName = document.createElement('strong');
  const previewLife = document.createElement('small');
  preview.append(previewName, previewLife);
  host.appendChild(preview);
  const guidesLayer = document.createElement('div');
  guidesLayer.className = 'generation-guides';
  guidesLayer.setAttribute('aria-hidden', 'true');
  guidesLayer.hidden = true;
  host.appendChild(guidesLayer);
  const guideElements = new Map<number, { el: HTMLSpanElement; y: number }>();
  let rowGenerations: { y: number; generation: number }[] = [];
  let previewNode: TreeNode | undefined;
  let previewWidth = 0;
  let previewHeight = 0;
  let hoverPoint: Point | undefined;
  let canvasRect: DOMRect | undefined;
  const fanLayer = new Container();
  const cards = new Container();
  const world = new Container();
  world.addChild(oldConnections, connections, cards);
  application.stage.addChild(fanLayer, world, overview);
  const views = new Map<string, { container: Container; style: string }>();
  let worldFrame: PanFrame | undefined;
  function refreshWorld() {
    worldFrame = undefined;
    schedule();
  }
  const portraits = createPortraitCache(refreshWorld);
  const stopPortraitFocusSync = onManualPortraitFocusChange(refreshWorld);
  const rows = new Map<number, TreeNode[]>();
  const nodeByKey = new Map<string, TreeNode>();
  let hybridMode = false;
  let rawLayout: Layout | undefined;
  let fan: HybridFan | undefined;
  let fanView: ReturnType<typeof createFanView> | undefined;
  let segments: Connector[] = [];
  let nodes: TreeNode[] = [];
  let treeBounds: Bounds | undefined;
  let overviewFrame: PanFrame & { selected: string; pathSig: string; coversTree: boolean } | undefined;
  let selected = '';
  let selectedNode: TreeNode | undefined;
  let focusKey = '';
  let pathIds = new Set<string>();
  let pathKeys = new Set<string>();
  let pathSig = '';
  let collapsed: Branches = {};
  let camera: Camera = { x: 0, y: 0, scale: 1 };
  let currentLevel: ZoomLevel = zoomLevel(camera.scale);
  let width = 1;
  let height = 1;
  let requested = 0;
  let reportedScale = 0;
  let motion: { from: Camera; to: Camera; at: number; duration: number; easing: typeof easeInOut; swipe?: boolean } | undefined;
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

  function drawFadingLinks(bounds: Bounds, frame: FocusFrame | undefined, showFoliage: boolean) {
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
      drawLinks(connectors, shift(bounds, -offset.x, -offset.y), selected, pathKeys, view, showFoliage, camera.scale);
    }
  }

  function render(now: number, exporting = false) {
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
    const level = zoomLevelWithHysteresis(camera.scale, currentLevel);
    currentLevel = level;
    if (camera.scale !== reportedScale) {
      reportedScale = camera.scale;
      const percent = camera.scale * 100;
      actions.zoom(camera.scale >= 0.1 ? Math.round(percent) : Number(percent.toPrecision(2)), level);
    }
    // Keep the fan in its own render group at all zoom levels, even when
    // the lower tree switches to the overview bitmap.
    const fanBounds = viewport(96);
    fanLayer.visible = Boolean(fan && intersects(fan.bounds, fanBounds));
    if (fan && fanLayer.visible) {
      fanLayer.position.copyFrom(world.position);
      fanLayer.scale.copyFrom(world.scale);
      fanLayer.alpha = changing?.enterAlpha ?? 1;
      if (!fanView) {
        fanView = createFanView(fan, focusKey);
        fanLayer.addChild(fanView.container);
      }
      if (fanView.update(fanBounds, selected, level, cardOutlineWidth(camera.scale), camera.scale, exporting, pathKeys)) schedule();
    }
    const batched = level === 'names';
    overview.visible = batched;
    world.visible = !batched;
    if (batched || changing || !canPan(worldFrame, camera, width, height)) {
      const margin = changing ? 0 : panMargin(width, height, batched);
      const bounds = viewport(margin + 20);
      if (batched) drawOverview(bounds, changing, margin);
      if (!batched || views.size) updateWorld(bounds, changing, level);
      // A transition changes card positions independently of the camera.
      worldFrame = batched || changing ? undefined : { camera: { ...camera }, width, height, margin };
    }
    application.render();
    updatePreview();
    updateGenerationGuides(Boolean(changing));
  }

  function updateGenerationGuides(changing: boolean) {
    if (changing || !matchMedia(compactViewport).matches || rowGenerations.length < 2 || camera.scale < 0.26) {
      guidesLayer.hidden = true;
      return;
    }
    const minY = 56;
    const maxY = height - 74;
    if (maxY <= minY) {
      guidesLayer.hidden = true;
      return;
    }
    const shown = new Set<number>();
    let lastY = -Infinity;
    for (const { y, generation } of rowGenerations) {
      const screenY = Math.round(camera.y + y * camera.scale);
      if (screenY < minY || screenY > maxY || screenY - lastY < 28) continue;
      lastY = screenY;
      shown.add(generation);
      let entry = guideElements.get(generation);
      if (!entry) {
        const el = document.createElement('span');
        el.className = generation === 0 ? 'gen-guide is-focus' : 'gen-guide';
        const dot = document.createElement('i');
        dot.style.background = cssColor(generationColors(generation).border);
        const text = document.createElement('b');
        text.textContent = generationLabel(generation);
        el.append(dot, text);
        guidesLayer.appendChild(el);
        entry = { el, y: NaN };
        guideElements.set(generation, entry);
      }
      entry.el.hidden = false;
      if (entry.y !== screenY) {
        entry.y = screenY;
        entry.el.style.transform = `translate3d(0, ${screenY}px, 0) translateY(-50%)`;
      }
    }
    for (const [generation, entry] of guideElements) {
      if (!shown.has(generation)) entry.el.hidden = true;
    }
    guidesLayer.hidden = shown.size === 0;
  }

  function updateWorld(bounds: Bounds, changing: FocusFrame | undefined, level: ZoomLevel) {
    const branchControls = camera.scale >= 0.63;
    const showFoliage = camera.scale >= 0.82;
    const showPortraits = level === 'details' || level === 'story';
    const compactDetails = level === 'details' && camera.scale < 0.8;
    const outline = cardOutlineWidth(camera.scale);
    const visible = new Set<string>();
    const visiblePortraits = new Set<string>();
    if (level !== 'names') {
      drawFadingLinks(bounds, changing, showFoliage);
      connections.alpha = changing?.enterAlpha ?? 1;
      if (connections.alpha > 0) drawLinks(segments, bounds, selected, pathKeys, links, showFoliage, camera.scale);
      // visit() already accounts for card dimensions and branch controls.
      const cardBounds = changing ? bounds : viewport(panMargin(width, height, false));
      visitFrame(cardBounds, changing, (node, point, alpha) => {
        visible.add(node.key);
        const active = node.key === selected;
        const root = node.key === focusKey;
        const onPath = pathKeys.has(node.key);
        const collapsedFlags = collapsed[node.key] ?? {};
        const portrait = showPortraits && node.portraits
          ? portraits.pick(node.portraits, visiblePortraits, { personId: node.id, crops: node.portraitCrops })
          : undefined;
        const style = [active, root, onPath, level, compactDetails, branchControls, outline, portrait?.uid,
          Object.keys(collapsedFlags).join(',')].join('|');
        let current = views.get(node.key);
        if (current?.style !== style) {
          current?.container.destroy({ children: true });
          const container = drawPersonCard(node, {
            active, root, onPath, level, compactDetails, branchControls, portrait, collapsed: collapsedFlags, outlineWidth: outline,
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
  }

  // This label stays in screen coordinates even when a whole branch fits under the pointer.
  function updatePreview(resolvedHit?: HitResult) {
    const allowPreview = currentLevel === 'names' || currentLevel === 'years';
    const found = allowPreview
      ? (resolvedHit !== undefined ? resolvedHit : (hoverPoint ? hit(hoverPoint) : undefined))
      : undefined;
    const node = found?.node;
    const anchor = node && (found?.wedge?.centroid ?? fan?.byKey.get(node.key)?.centroid ?? node);
    if (!node || !anchor || !inside(viewport(), anchor.x, anchor.y)) {
      preview.hidden = true;
      return;
    }
    const changed = previewNode !== node;
    if (changed) {
      previewName.textContent = displayName(node);
      previewLife.textContent = [life(node.birth, node.death), node.birthPlace].filter(Boolean).join(' · ');
      previewNode = node;
    }
    const wasHidden = preview.hidden;
    preview.hidden = false;
    if (changed || wasHidden || !previewWidth) {
      previewWidth = preview.offsetWidth;
      previewHeight = preview.offsetHeight;
    }
    const cx = camera.x + anchor.x * camera.scale;
    const cy = camera.y + anchor.y * camera.scale;
    const gap = cardH * camera.scale / 2 + 8;
    const left = clamp(cx - previewWidth / 2, 6, width - previewWidth - 6);
    const above = cy - gap - previewHeight;
    const top = above >= 6 ? above : Math.min(cy + gap, height - previewHeight - 6);
    preview.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  function drawOverview(bounds: Bounds, changing: FocusFrame | undefined, margin: number) {
    if (!changing && overviewFrame && overviewFrame.selected === selected && overviewFrame.pathSig === pathSig &&
        overviewFrame.width === width && overviewFrame.height === height) {
      const previous = overviewFrame.camera;
      const factor = camera.scale / previous.scale;
      // Only a complete tree can be zoomed without exposing uncached areas.
      const fitted = overviewFrame.coversTree && (factor === 1 ||
        (camera.scale < 0.14 && factor >= 0.8 && factor <= 1.25));
      if (fitted || canPan(overviewFrame, camera, width, height)) {
        overview.scale.set(factor);
        overview.position.set(camera.x - (previous.x + overviewFrame.margin) * factor,
          camera.y - (previous.y + overviewFrame.margin) * factor);
        return;
      }
    }
    overview.scale.set(1);
    overview.position.set(-margin, -margin);
    const bitmapWidth = width + 2 * margin;
    const bitmapHeight = height + 2 * margin;
    if (bitmapWidth !== overviewBitmapW || bitmapHeight !== overviewBitmapH) {
      overviewSource.resize(bitmapWidth, bitmapHeight);
      overviewBitmapW = bitmapWidth;
      overviewBitmapH = bitmapHeight;
    }
    const context = overviewSource.context2D;
    const x = camera.x + margin;
    const y = camera.y + margin;
    const scale = camera.scale;
    context.setTransform(resolution, 0, 0, resolution, 0, 0);
    context.clearRect(0, 0, bitmapWidth, bitmapHeight);
    const cardWidth = cardW * scale;
    const cardHeight = cardH * scale;
    const tinyCards = cardWidth < 6;
    if (changing) {
      for (const { offset, connectors, alpha } of changing.scene.links) {
        drawOverviewLinks(context, connectors, shift(bounds, -offset.x, -offset.y),
          x + offset.x * scale, y + offset.y * scale, scale, alpha * changing.exitAlpha);
      }
    }
    drawOverviewLinks(context, segments, bounds, x, y, scale, changing?.enterAlpha ?? 1);
    context.font = overviewFont;

    visitFrame(bounds, changing, (node, point, alpha) => {
      const palette = generationColors(node.generation);
      const cx = x + point.x * scale;
      const cy = y + point.y * scale;
      const active = node.key === selected;
      const onPath = !active && pathKeys.has(node.key);
      context.globalAlpha = alpha;
      context.fillStyle = active ? '#164d45' : onPath ? '#f6e1c0' : cssColor(palette.fill);
      if (tinyCards && !active && !onPath) {
        context.fillRect(cx - cardWidth / 2, cy - cardHeight / 2, Math.max(1, cardWidth), Math.max(1, cardHeight));
      } else {
        context.strokeStyle = active ? '#103d38' : onPath ? '#c27b26' : cssColor(palette.border);
        context.lineWidth = Math.min(active || onPath ? 1.6 : 0.9, cardWidth / 10);
        if (node.uncertain) context.setLineDash([3, 2]);
        context.beginPath();
        context.roundRect(cx - cardWidth / 2, cy - cardHeight / 2, cardWidth, cardHeight, 14 * scale);
        context.fill();
        context.stroke();
        if (node.uncertain) context.setLineDash([]);
      }

      if (cardWidth >= 4) {
        let layout = nameLayouts.get(node);
        if (!layout) {
          layout = fitName(node.name, cardW - 18, cardH - 16, 40, value => context.measureText(value).width);
          nameLayouts.set(node, layout);
        }
        paintName(context, layout, cx, cy, scale, active ? '#ffffff' : '#173832');
      }
    });
    context.globalAlpha = 1;
    overviewSource.update();
    const view = viewport();
    const coversTree = Boolean(treeBounds && inside(view, treeBounds.left, treeBounds.top) &&
      inside(view, treeBounds.right, treeBounds.bottom));
    overviewFrame = changing ? undefined : { camera: { ...camera }, width, height, margin, selected, pathSig, coversTree };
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
  function fittedCamera() {
    const box = treeBounds;
    if (!box) return;
    const mobile = matchMedia(compactViewport).matches;
    const padX = mobile ? 28 : 52;
    const top = mobile ? 16 : 24;
    const bottom = mobile ? 76 : 60;
    const scale = clamp(Math.min((width - padX) / (box.right - box.left),
      (height - top - bottom) / (box.bottom - box.top)), 0.00003, 1.15);
    return { scale, x: width / 2 - scale * (box.left + box.right) / 2,
      y: (height + top - bottom) / 2 - scale * (box.top + box.bottom) / 2 };
  }
  function fit(duration = 250) {
    const target = fittedCamera();
    if (target) setCamera(target, duration);
  }
  function zoom(factor: number, x = width / 2, y = height / 2) {
    // Stop before labels become tiny, while always allowing the full tree to fit.
    const minimum = Math.min(eventSummaryScale, fittedCamera()?.scale ?? eventSummaryScale);
    const scale = clamp(camera.scale * factor, Math.min(camera.scale, minimum), 2.8);
    const ratio = scale / camera.scale;
    const target = { scale, x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio };
    setCamera(limitPan(target, treeBounds, width, height), 0);
  }

  function preset(level: ZoomLevel) {
    const scale = level === 'story' ? clamp((width - 32) / cardW, 1, zoomPresets.story) : zoomPresets[level];
    center(selectedNode?.key ?? focusKey, undefined, scale);
  }

  function center(key: string, at?: number, scale = Math.max(0.72, camera.scale), duration?: number) {
    const node = nodeByKey.get(key);
    const target = node ? { x: node.x, y: node.y } : fan?.byKey.get(key)?.centroid;
    if (!target) return;
    setCamera({ scale, x: width / 2 - target.x * scale, y: height / 2 - target.y * scale },
      duration ?? (at === undefined ? 250 : focusDuration), at === undefined ? easeOut : easeInOut, at);
  }

  const listener = new AbortController();
  const options = { signal: listener.signal };
  const getCanvasRect = () => (canvasRect ??= canvas.getBoundingClientRect());
  const invalidateRect = () => { canvasRect = undefined; };
  window.addEventListener('scroll', invalidateRect, { ...options, passive: true, capture: true });
  window.addEventListener('resize', invalidateRect, { ...options, passive: true });
  const point = (event: { clientX: number; clientY: number }) => {
    const bounds = getCanvasRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  function hit(p: Point, touch = false): HitResult | undefined {
    const x = (p.x - camera.x) / camera.scale;
    const y = (p.y - camera.y) / camera.scale;
    const branchHitX = touch ? Math.max(18, 24 / camera.scale) : 10;
    const branchPadOut = touch ? Math.max(18, 28 / camera.scale) : 9;
    const branchPadIn = touch ? Math.min(18, 12 / camera.scale) : 4;
    const pad = touch ? Math.max(cardW / 2, branchHitX) : cardW / 2;
    const bounds = { left: x - (pad - cardW / 2), right: x + (pad - cardW / 2),
      top: y - branchPadOut, bottom: y + branchPadOut };
    let result: HitResult | undefined;
    visitFrame(bounds, focusFrame(performance.now()), (node, point, alpha) => {
      if (alpha < 0.2) return;
      const dy = y - point.y;
      const absDy = Math.abs(dy);
      const dx = Math.abs(x - point.x);
      if (camera.scale >= 0.63 && dx <= branchHitX &&
          absDy >= cardH / 2 - branchPadIn && absDy <= cardH / 2 + 5 + branchPadOut) {
        if (dy < 0 && node.canUp) result = { node, direction: 'up' };
        if (dy > 0 && node.canDown) result = { node, direction: 'down' };
      }
      if (!result && dx <= cardW / 2 && absDy <= cardH / 2) result = { node };
    }, false);
    if (!result && fan) {
      const wedge = hitHybridFanWedge(fan, x, y);
      if (wedge) result = { node: wedge.node, wedge };
    }
    return result;
  }

  const navigation = bindTreeNavigation(canvas, {
    point, zoom,
    stop() {
      invalidateRect();
      const swipe = motion?.swipe;
      motion = undefined;
      return Boolean(swipe);
    },
    pan(dx, dy, duration = 0) {
      if (duration && reducedMotion.matches) return;
      const target = limitPan({ x: camera.x + dx, y: camera.y + dy, scale: camera.scale }, treeBounds, width, height);
      if (duration && target.x === camera.x && target.y === camera.y) return;
      setCamera(target, duration);
      if (motion) motion.swipe = true;
    },
    hover(next, mouse) {
      const found = next && hit(next);
      if (next) canvas.style.cursor = found ? 'pointer' : 'grab';
      hoverPoint = mouse ? next : undefined;
      updatePreview(mouse ? found : undefined);
    },
    doubleTap(next) {
      const found = hit(next, true);
      if (found) return false;
      const fitted = fittedCamera();
      const targetScale = smartDoubleTapTarget(camera.scale, fitted?.scale ?? eventSummaryScale, width, cardW);
      if (targetScale === 'fit') {
        fit(260);
      } else {
        const ratio = targetScale / camera.scale;
        const target = limitPan({
          scale: targetScale,
          x: next.x - (next.x - camera.x) * ratio,
          y: next.y - (next.y - camera.y) * ratio,
        }, treeBounds, width, height);
        setCamera(target, 240);
      }
      return true;
    },
    tap(next, touch) {
      const found = hit(next, touch);
      if (found?.direction) actions.branch(found.node.key, found.direction);
      else if (found) actions.select(found.node);
      else actions.emptyTap?.();
    },
  }, listener.signal);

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
    canvasRect = undefined;
    const fitted = fittedCamera();
    const wasFitted = fitted && !motion && !navigation.active() &&
      Math.abs(camera.scale - fitted.scale) < 0.00001 &&
      Math.abs(camera.x - fitted.x) < 1 && Math.abs(camera.y - fitted.y) < 1;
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
    if (wasFitted) fit(0);
    else if (!motion) camera = limitPan(camera, treeBounds, width, height);
    schedule();
  });
  observer.observe(host);
  width = Math.max(1, host.clientWidth);
  height = Math.max(1, host.clientHeight);
  application.renderer.resize(width, height);
  camera.x = width / 2; camera.y = height / 2;

  function rebuildPathKeys() {
    pathKeys = new Set<string>();
    if (!pathIds.size) return;
    for (const node of nodes) {
      if (pathIds.has(node.id)) pathKeys.add(node.key);
    }
    if (fan) {
      for (const [key, wedge] of fan.byKey) {
        if (pathIds.has(wedge.node.id)) pathKeys.add(key);
      }
    }
  }

  function applyScene(layout: Layout, view: 'fit' | 'focus' | 'keep' = 'fit', anchorKey = selected) {
    rawLayout = layout;
    const hybrid = hybridMode ? buildHybridLayout(layout) : { fan: undefined, lowerLayout: layout };
    const routed = routeUnions(hybrid.lowerLayout, cardW, cardH, marriageCaption);
    const now = performance.now();
    const hasPrevious = nodes.length > 0;
    if (view === 'keep') {
      motion = undefined;
      const node = nodeByKey.get(anchorKey);
      const current = focusFrame(now);
      const before = node && current ? nodePose(node, current) : node;
      const after = routed.nodes.find(node => node.key === anchorKey);
      if (before && after && inside(viewport(), before.x, before.y, cardH / 2 + 14)) {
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
    nodeByKey.clear();
    for (const node of nodes) nodeByKey.set(node.key, node);
    rebuildPathKeys();
    selectedNode = nodeByKey.get(selected) ?? fan?.byKey.get(selected)?.node;
    focusKey = nodes[0]?.key ?? '';
    segments = routed.connectors;
    indexSegments(segments);
    for (const { container } of views.values()) container.destroy({ children: true });
    views.clear();
    hoverPoint = undefined;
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
    for (const { bounds, marriageLabel: label } of segments) {
      box.left = Math.min(box.left, bounds.left, label?.left ?? Infinity);
      box.right = Math.max(box.right, bounds.right, label?.right ?? -Infinity);
      box.top = Math.min(box.top, bounds.top, label?.top ?? Infinity);
      box.bottom = Math.max(box.bottom, bounds.bottom, label?.bottom ?? -Infinity);
    }
    treeBounds = nodes.length ? box : undefined;
    for (const row of rows.values()) row.sort((a, b) => a.x - b.x);
    rowGenerations = [...rows.entries()]
      .map(([y, group]) => ({ y, generation: group[0].generation }))
      .sort((a, b) => a.y - b.y);
    if (view === 'focus') center(focusKey, now);
    if (view === 'fit') {
      const mobile = matchMedia(compactViewport).matches;
      const fitted = mobile ? fittedCamera() : undefined;
      const readable = fitted ? preferReadableMobileScale(fitted.scale, width, cardW, hybridMode) : undefined;
      if (readable !== undefined && focusKey) {
        center(focusKey, undefined, readable, hasPrevious ? 250 : 0);
      } else {
        fit(hasPrevious ? 250 : 0);
      }
    }
    if (view === 'keep') camera = limitPan(camera, treeBounds, width, height);
    refreshWorld();
  }

  return {
    fit, zoom, center, preset,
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
      refreshWorld();
    },
    selection(key: string, flags: Branches) {
      selected = key;
      selectedNode = nodeByKey.get(key) ?? fan?.byKey.get(key)?.node;
      collapsed = flags;
      refreshWorld();
    },
    highlightPath(ids: string[]) {
      const nextSig = ids.join('|');
      if (nextSig === pathSig) return;
      pathSig = nextSig;
      pathIds = new Set(ids);
      rebuildPathKeys();
      overviewFrame = undefined;
      refreshWorld();
    },
    async exportPng(title?: string): Promise<Blob> {
      // Finish progressive labels before extracting the stage, then restore culling.
      if (fan) {
        cancelAnimationFrame(requested);
        render(performance.now(), true);
        schedule();
      } else application.render();
      const extracted = application.renderer.extract.canvas(application.stage) as HTMLCanvasElement;
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(width * resolution));
      out.height = Math.max(1, Math.round(height * resolution));
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('No se pudo preparar la imagen.');
      const grad = ctx.createLinearGradient(0, 0, out.width * 0.4, out.height);
      grad.addColorStop(0, '#f0f5eb');
      grad.addColorStop(0.45, '#fffdf6');
      grad.addColorStop(1, '#faf4e5');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(extracted, 0, 0, out.width, out.height);
      if (title) {
        ctx.save();
        ctx.scale(resolution, resolution);
        ctx.font = '600 12px "Manrope Variable", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(22, 56, 49, 0.55)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`Linaje · ${title}`, width - 16, height - 12);
        ctx.restore();
      }
      return new Promise<Blob>((resolve, reject) => {
        out.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo generar el PNG.')), 'image/png');
      });
    },
    destroy() {
      stopPortraitFocusSync();
      observer.disconnect();
      listener.abort();
      preview.remove();
      guidesLayer.remove();
      cancelAnimationFrame(requested);
      application.destroy({ removeView: true }, { children: true });
      overviewTexture.destroy(true);
      portraits.setSource();
    },
  };
}
