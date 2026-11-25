import 'pixi.js/unsafe-eval';
import { Application, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { accent, activeFill, cardFill, cardH, cardW, compactFont, compactLineHeight, compactName,
  compactNameWidth, drawPersonCard, selectedNameBadge } from './person-card';
import type { Branches, Direction, Layout, TreeNode, Union } from './types';

const lineColor = 0x929b8b;

type Point = { x: number; y: number };
type Bounds = { left: number; top: number; right: number; bottom: number };
type Connector = { members: string[]; paths: Point[][]; junction: Point; bounds: Bounds; marriage: string };
type Camera = Point & { scale: number };

function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
function inside(bounds: Bounds, x: number, y: number, pad = 0) {
  return x >= bounds.left - pad && x <= bounds.right + pad && y >= bounds.top - pad && y <= bounds.bottom + pad;
}
function intersects(a: Bounds, b: Bounds) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

function connector(union: Union, nodes: TreeNode[], lane: number): Connector {
  const adults = union.adults.map(i => nodes[i]);
  const children = union.children.map(i => nodes[i]);
  const members = adults.length ? adults : children;
  const portOffsets = [0, 10, -10, 20, -20, 30, -30, 40];
  const portOffset = portOffsets[lane % portOffsets.length];
  const middle = (left: number, right: number) => (left + right) / 2;
  const span = (members: TreeNode[]) => {
    let left = Infinity;
    let right = -Infinity;
    for (const node of members) { left = Math.min(left, node.x); right = Math.max(right, node.x); }
    return { left, right };
  };
  const parentSpan = span(members);
  const x = middle(parentSpan.left, parentSpan.right) + (adults.length ? portOffset : 0);
  const parentY = members.reduce((sum, node) => sum + node.y, 0) / members.length;
  const y = adults.length ? parentY + cardH / 2 + 17 + lane * 4
    : Math.min(...children.map(child => child.y)) - cardH / 2 - 17 - lane * 3;
  const paths: Point[][] = [];
  if (adults.length) {
    paths.push([{ x: parentSpan.left + portOffset, y }, { x: parentSpan.right + portOffset, y }]);
    for (const adult of adults) {
      const port = adult.x + portOffset;
      paths.push([{ x: port, y: adult.y + cardH / 2 }, { x: port, y }]);
    }
  }

  const childRows = new Map<number, TreeNode[]>();
  for (const child of children) {
    const row = childRows.get(child.y) ?? [];
    row.push(child);
    childRows.set(child.y, row);
  }
  for (const [rowY, row] of childRows) {
    const bend = rowY - cardH / 2 - 17 - lane * 3;
    const { left, right } = span(row);
    paths.push([{ x, y }, { x, y: bend }]);
    paths.push([{ x: Math.min(left, x), y: bend }, { x: Math.max(right, x), y: bend }]);
    for (const child of row) {
      paths.push([{ x: child.x, y: bend }, { x: child.x, y: child.y - cardH / 2 }]);
    }
  }
  const bounds = { left: x, top: y, right: x, bottom: y };
  for (const path of paths) for (const p of path) {
    bounds.left = Math.min(bounds.left, p.x); bounds.top = Math.min(bounds.top, p.y);
    bounds.right = Math.max(bounds.right, p.x); bounds.bottom = Math.max(bounds.bottom, p.y);
  }
  return { members: [...adults, ...children].map(node => node.id), paths, junction: { x, y }, bounds, marriage: union.marriage };
}

function routeUnions(layout: Layout) {
  type Interval = { union: Union; left: number; right: number; lane: number };
  const corridors = new Map<number, Interval[]>();
  for (const union of layout.unions) {
    let left = Infinity;
    let right = -Infinity;
    for (const i of [...union.adults, ...union.children]) {
      const { x } = layout.nodes[i];
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    const row = union.adults.length
      ? layout.nodes[union.adults[0]].generation : layout.nodes[union.children[0]].generation - 1;
    const intervals = corridors.get(row) ?? [];
    intervals.push({ union, left, right, lane: 0 });
    corridors.set(row, intervals);
  }

  const extra = new Map<number, number>();
  for (const [row, intervals] of corridors) {
    intervals.sort((a, b) => a.left - b.left);
    const byEnd = [...intervals].sort((a, b) => a.right - b.right);
    const free: number[] = [];
    let ended = 0;
    let lanes = 0;
    for (const interval of intervals) {
      while (ended < byEnd.length && byEnd[ended].right + 42 < interval.left) {
        free.push(byEnd[ended++].lane);
      }
      interval.lane = free.pop() ?? lanes++;
    }
    // The adult bus and child bus approach each other by four and three pixels per lane.
    extra.set(row, Math.max(0, lanes - 8) * 7);
  }

  let firstRow = 0;
  let lastRow = 0;
  for (const node of layout.nodes) {
    firstRow = Math.min(firstRow, node.generation);
    lastRow = Math.max(lastRow, node.generation);
  }
  const offsets = new Map<number, number>([[0, 0]]);
  for (let row = 1; row <= lastRow; row++) {
    offsets.set(row, offsets.get(row - 1)! + (extra.get(row - 1) ?? 0));
  }
  for (let row = -1; row >= firstRow; row--) {
    offsets.set(row, offsets.get(row + 1)! - (extra.get(row) ?? 0));
  }
  const nodes = layout.nodes.map(node => ({ ...node, y: node.y + offsets.get(node.generation)! }));
  const connectors = [...corridors.values()].flatMap(intervals =>
    intervals.map(({ union, lane }) => connector(union, nodes, lane)));
  return { nodes, connectors };
}

function drawVisibleLine(graphics: Graphics, a: Point, b: Point, view: Bounds) {
  if (a.x === b.x && a.x >= view.left && a.x <= view.right) {
    const top = Math.max(view.top, Math.min(a.y, b.y));
    const bottom = Math.min(view.bottom, Math.max(a.y, b.y));
    if (top < bottom) graphics.moveTo(a.x, top).lineTo(a.x, bottom);
  } else if (a.y === b.y && a.y >= view.top && a.y <= view.bottom) {
    const left = Math.max(view.left, Math.min(a.x, b.x));
    const right = Math.min(view.right, Math.max(a.x, b.x));
    if (left < right) graphics.moveTo(left, a.y).lineTo(right, a.y);
  }
}

export async function createRenderer(host: HTMLElement, actions: {
  select: (id: string) => void;
  branch: (id: string, direction: Direction) => void;
  zoom: (value: number) => void;
}) {
  const application = new Application();
  const resolution = Math.min(window.devicePixelRatio, 2);
  await Promise.all([
    application.init({ preference: ['webgl', 'canvas'], backgroundAlpha: 0, antialias: true,
      autoStart: false, resolution, autoDensity: true }),
    document.fonts.load('700 18px "Manrope Variable"'),
    document.fonts.load('500 14px "Manrope Variable"'),
  ]);
  const canvas = application.canvas;
  canvas.setAttribute('aria-label', 'Árbol genealógico interactivo');
  canvas.setAttribute('role', 'img');
  host.appendChild(canvas);
  const edges = new Graphics();
  const activeEdges = new Graphics();
  const overviewSource = new CanvasSource({ width: 1, height: 1, resolution, transparent: true });
  const overviewTexture = new Texture({ source: overviewSource, dynamic: true });
  const overview = new Sprite(overviewTexture);
  const overviewNames = new Map<string, ReturnType<typeof compactName>>();
  const cards = new Container();
  const world = new Container();
  world.addChild(edges, activeEdges, cards);
  const labels = new Container();
  application.stage.addChild(world, overview, labels);
  const views = new Map<string, { container: Container; style: string }>();
  const rows = new Map<number, TreeNode[]>();
  let segments: Connector[] = [];
  let nodes: TreeNode[] = [];
  let treeBounds: Bounds | undefined;
  let overviewFrame: { camera: Camera; width: number; height: number; selected: string; coversTree: boolean } | undefined;
  let selected = '';
  let badge: (ReturnType<typeof selectedNameBadge> & { name: string; maxWidth: number }) | undefined;
  let selectedNode: TreeNode | undefined;
  let focus = '';
  let collapsed: Branches = {};
  let camera: Camera = { x: 0, y: 0, scale: 1 };
  let width = 1;
  let height = 1;
  let requested = 0;
  let motion: { from: Camera; to: Camera; at: number; duration: number } | undefined;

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

  function render(now: number) {
    requested = 0;
    if (motion) {
      const fraction = clamp((now - motion.at) / motion.duration, 0, 1);
      const t = 1 - (1 - fraction) ** 3;
      const { from, to } = motion;
      camera = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
        scale: from.scale + (to.scale - from.scale) * t };
      if (fraction === 1) motion = undefined;
      else schedule();
    }
    world.position.set(camera.x, camera.y);
    world.scale.set(camera.scale);
    actions.zoom(camera.scale >= 0.1 ? Math.round(camera.scale * 100) : Number((camera.scale * 100).toPrecision(2)));
    const bounds = viewport(20);
    edges.clear();
    activeEdges.clear();
    const batched = camera.scale < 0.14;
    overview.visible = batched;
    world.visible = !batched;
    const detailed = camera.scale >= 0.52;
    const lifespan = camera.scale >= 0.3 && !detailed;
    const branchControls = camera.scale >= 0.63;
    const visible = new Set<string>();
    if (batched) drawOverview(bounds);
    else {
      for (const segment of segments) {
        if (!intersects(segment.bounds, bounds)) continue;
        const target = segment.members.includes(selected) ? activeEdges : edges;
        for (const path of segment.paths) {
          for (let i = 1; i < path.length; i++) drawVisibleLine(target, path[i - 1], path[i], bounds);
        }
      }
      edges.stroke({ width: 1.35, color: lineColor, alpha: 0.7 });
      activeEdges.stroke({ width: 2.2, color: accent, alpha: 0.95 });
      for (const { junction, marriage, members } of segments) {
        if (!inside(bounds, junction.x, junction.y)) continue;
        const active = members.includes(selected);
        const target = active ? activeEdges : edges;
        target.circle(junction.x, junction.y, marriage ? 4 : 2.8).fill(active || marriage ? accent : lineColor);
      }
      visit(bounds, node => {
        visible.add(node.id);
        const active = node.id === selected;
        const root = node.id === focus;
        const collapsedFlags = collapsed[node.id] ?? {};
        const style = [active, root, detailed, lifespan, branchControls,
          Object.keys(collapsedFlags).join(',')].join('|');
        const current = views.get(node.id);
        if (current?.style === style) return;
        current?.container.destroy({ children: true });
        const container = drawPersonCard(node, {
          active, root, detailed, lifespan, branchControls, collapsed: collapsedFlags,
        });
        cards.addChild(container);
        views.set(node.id, { container, style });
      });
    }
    for (const [id, view] of views) {
      if (!visible.has(id)) {
        view.container.destroy({ children: true });
        views.delete(id);
      }
    }
    updateSelectedLabel();
    application.render();
  }

  function drawOverview(bounds: Bounds) {
    // Retain a fitted overview while changing the camera. A complete snapshot
    // can be transformed without rerasterizing thousands of subpixel labels.
    if (overviewFrame?.coversTree && overviewFrame.selected === selected &&
        overviewFrame.width === width && overviewFrame.height === height) {
      const previous = overviewFrame.camera;
      const factor = camera.scale / previous.scale;
      if (factor >= 0.5 && factor <= 2) {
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
    const cssColor = (color: number) => `#${color.toString(16)}`;
    context.fillStyle = cssColor(cardFill);
    visit(bounds, node => {
      context.fillRect(x + node.x * scale - cardWidth / 2, y + node.y * scale - cardHeight / 2, cardWidth, cardHeight);
    });
    if (selectedNode && inside(bounds, selectedNode.x, selectedNode.y)) {
      context.fillStyle = cssColor(activeFill);
      context.strokeStyle = cssColor(accent);
      const left = x + selectedNode.x * scale - cardWidth / 2;
      const top = y + selectedNode.y * scale - cardHeight / 2;
      context.fillRect(left, top, cardWidth, cardHeight);
      context.strokeRect(left, top, cardWidth, cardHeight);
    }

    context.setTransform(resolution * scale, 0, 0, resolution * scale, resolution * x, resolution * y);
    context.fillStyle = '#202e25';
    context.font = compactFont;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    visit(bounds, node => {
      let layout = overviewNames.get(node.name);
      if (!layout) {
        layout = compactName(node.name);
        overviewNames.set(node.name, layout);
      }
      const { lines } = layout;
      const top = node.y - (lines.length - 1) * compactLineHeight / 2;
      for (const [index, line] of lines.entries()) {
        context.fillText(line, node.x, top + index * compactLineHeight, compactNameWidth);
      }
    });
    overviewSource.update();
    const view = viewport();
    const coversTree = Boolean(treeBounds && inside(view, treeBounds.left, treeBounds.top) &&
      inside(view, treeBounds.right, treeBounds.bottom));
    overviewFrame = { camera: { ...camera }, width, height, selected, coversTree };
  }

  function updateSelectedLabel() {
    const node = selectedNode;
    const view = viewport();
    const show = node && camera.scale < 0.32 && width > 50 && height > 50 && inside(view, node.x, node.y);
    if (!show) {
      if (badge) badge.container.visible = false;
      return;
    }
    const maxWidth = Math.min(310, width - 20);
    if (!badge || badge.name !== node.name || badge.maxWidth !== maxWidth) {
      badge?.container.destroy({ children: true });
      badge = { ...selectedNameBadge(node.name, maxWidth), name: node.name, maxWidth };
      labels.addChild(badge.container);
    }
    const x = camera.x + node.x * camera.scale;
    const y = camera.y + (node.y + cardH / 2) * camera.scale;
    badge.container.visible = true;
    badge.container.position.set(clamp(x - badge.width / 2, 8, width - badge.width - 8),
      clamp(y + 8, 8, height - 36));
  }

  function schedule() {
    if (!requested) requested = requestAnimationFrame(render);
  }
  function setCamera(to: Camera, duration = 250) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) duration = 0;
    if (duration) motion = { from: { ...camera }, to, at: performance.now(), duration };
    else { motion = undefined; camera = to; }
    schedule();
  }
  function fit(duration = 250) {
    const box = treeBounds;
    if (!box) return;
    const scale = clamp(Math.min((width - 52) / (box.right - box.left), (height - 122) / (box.bottom - box.top)), 0.00003, 1.15);
    setCamera({ scale, x: width / 2 - scale * (box.left + box.right) / 2,
      y: height / 2 - scale * (box.top + box.bottom) / 2 }, duration);
  }
  function zoom(factor: number, x = width / 2, y = height / 2) {
    const scale = clamp(camera.scale * factor, 0.00003, 2.8);
    const ratio = scale / camera.scale;
    setCamera({ scale, x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio }, 0);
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
    visit(bounds, node => {
      const dy = y - node.y;
      const dx = Math.abs(x - node.x);
      if (camera.scale >= 0.63 && dx <= 10 && Math.abs(Math.abs(dy) - (cardH / 2 + 5)) <= 9) {
        if (dy < 0 && node.canUp) result = { node, direction: 'up' };
        if (dy > 0 && node.canDown) result = { node, direction: 'down' };
      }
      if (!result && dx <= cardW / 2 && Math.abs(dy) <= cardH / 2) result = { node };
    });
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
    if (found?.direction) actions.branch(found.node.id, found.direction);
    else if (found) actions.select(found.node.id);
  }, options);
  canvas.addEventListener('pointercancel', event => {
    pointers.delete(event.pointerId);
    if (!pointers.size) canvas.style.cursor = 'grab';
  }, options);

  const observer = new ResizeObserver(() => {
    const nextWidth = Math.max(1, host.clientWidth);
    const nextHeight = Math.max(1, host.clientHeight);
    camera.x += (nextWidth - width) / 2;
    camera.y += (nextHeight - height) / 2;
    motion = undefined;
    width = nextWidth; height = nextHeight;
    application.renderer.resize(width, height);
    schedule();
  });
  observer.observe(host);
  width = Math.max(1, host.clientWidth);
  height = Math.max(1, host.clientHeight);
  application.renderer.resize(width, height);
  camera.x = width / 2; camera.y = height / 2;

  return {
    fit, zoom,
    center(id: string) {
      const node = nodes.find(n => n.id === id);
      if (node) setCamera({ scale: Math.max(0.72, camera.scale), x: width / 2 - node.x * Math.max(0.72, camera.scale),
        y: height / 2 - node.y * Math.max(0.72, camera.scale) });
    },
    scene(layout: Layout, root: string, preserveSelection = false) {
      const routed = routeUnions(layout);
      if (preserveSelection) {
        const before = nodes.find(node => node.id === selected);
        const after = routed.nodes.find(node => node.id === selected);
        if (before && after && inside(viewport(), before.x, before.y)) {
          motion = undefined;
          camera.x += (before.x - after.x) * camera.scale;
          camera.y += (before.y - after.y) * camera.scale;
        }
      }
      nodes = routed.nodes;
      selectedNode = nodes.find(node => node.id === selected);
      focus = root;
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
      treeBounds = nodes.length ? box : undefined;
      for (const row of rows.values()) row.sort((a, b) => a.x - b.x);
      schedule();
    },
    selection(id: string, flags: Branches) {
      selected = id;
      selectedNode = nodes.find(node => node.id === id);
      collapsed = flags;
      schedule();
    },
    destroy() {
      observer.disconnect();
      listener.abort();
      cancelAnimationFrame(requested);
      application.destroy({ removeView: true }, { children: true });
      overviewTexture.destroy(true);
    },
  };
}
