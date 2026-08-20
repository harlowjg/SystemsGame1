import type { Graph } from '../core/Graph';
import { Camera } from '../render/Camera';
import type { RenderState } from '../render/Renderer';
import { findPortAt, layoutPorts } from '../render/ports';
import { getNodeDef } from '../data/nodeDefs';
import type { Vec2 } from '../core/types';
import type { NodeInstance } from '../core/Node';

interface Handlers {
  onChange: () => void;
  onSelectionChange: (nodeId: string | null) => void;
}

const CLICK_MOVE_THRESHOLD = 5; // screen px

type DragMode = 'none' | 'pan' | 'node' | 'wire';

export class InputController {
  private canvas: HTMLCanvasElement;
  private graph: Graph;
  private camera: Camera;
  private state: RenderState;
  private handlers: Handlers;

  private mode: DragMode = 'none';
  private pointerStart: Vec2 = { x: 0, y: 0 };
  private lastScreen: Vec2 = { x: 0, y: 0 };
  private movedPastThreshold = false;
  private draggedNode: NodeInstance | null = null;
  private dragNodeOffset: Vec2 = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement, graph: Graph, camera: Camera, state: RenderState, handlers: Handlers) {
    this.canvas = canvas;
    this.graph = graph;
    this.camera = camera;
    this.state = state;
    this.handlers = handlers;

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
  }

  private screenPosFromEvent(e: PointerEvent | WheelEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private worldPos(screen: Vec2): Vec2 {
    return this.camera.screenToWorld(screen, this.canvas.getBoundingClientRect().width, this.canvas.getBoundingClientRect().height);
  }

  private nodeAtWorld(world: Vec2): NodeInstance | null {
    const nodes = [...this.graph.nodes.values()];
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const def = getNodeDef(node.defId);
      if (world.x >= node.x && world.x <= node.x + def.width && world.y >= node.y && world.y <= node.y + def.height) {
        return node;
      }
    }
    return null;
  }

  private portAtWorld(world: Vec2): { node: NodeInstance; portId: string; kind: string; dir: string } | null {
    const nodes = [...this.graph.nodes.values()];
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const def = getNodeDef(node.defId);
      const localX = world.x - node.x;
      const localY = world.y - node.y;
      if (localX < -20 || localY < -20 || localX > def.width + 20 || localY > def.height + 20) continue;
      const hit = findPortAt(def, localX, localY);
      if (hit) return { node, portId: hit.port.id, kind: hit.port.kind, dir: hit.port.dir };
    }
    return null;
  }

  private wireAtScreen(screen: Vec2): string | null {
    const w = this.canvas.getBoundingClientRect().width;
    const h = this.canvas.getBoundingClientRect().height;
    for (const conn of this.graph.connections.values()) {
      const src = this.graph.nodes.get(conn.fromNode);
      const dst = this.graph.nodes.get(conn.toNode);
      if (!src || !dst) continue;
      const srcLayout = layoutPorts(getNodeDef(src.defId)).find((l) => l.port.id === conn.fromPort);
      const dstLayout = layoutPorts(getNodeDef(dst.defId)).find((l) => l.port.id === conn.toPort);
      if (!srcLayout || !dstLayout) continue;
      const p0 = this.camera.worldToScreen({ x: src.x + srcLayout.x, y: src.y + srcLayout.y }, w, h);
      const p1 = this.camera.worldToScreen({ x: dst.x + dstLayout.x, y: dst.y + dstLayout.y }, w, h);
      const dx = Math.max(40, Math.abs(p1.x - p0.x) * 0.5);
      let closest = Infinity;
      for (let t = 0; t <= 1; t += 0.05) {
        const bx = bezier(p0.x, p0.x + dx, p1.x - dx, p1.x, t);
        const by = bezier(p0.y, p0.y, p1.y, p1.y, t);
        const d = Math.hypot(bx - screen.x, by - screen.y);
        if (d < closest) closest = d;
      }
      if (closest < 8) return conn.id;
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture(e.pointerId);
    const screen = this.screenPosFromEvent(e);
    this.pointerStart = screen;
    this.lastScreen = screen;
    this.movedPastThreshold = false;
    const world = this.worldPos(screen);

    const portHit = this.portAtWorld(world);
    if (portHit && portHit.dir === 'out') {
      this.mode = 'wire';
      this.state.dragWire = { fromNode: portHit.node.id, fromPort: portHit.portId, kind: portHit.kind, cursor: world };
      return;
    }

    const node = this.nodeAtWorld(world);
    if (node) {
      this.mode = 'node';
      this.draggedNode = node;
      this.dragNodeOffset = { x: world.x - node.x, y: world.y - node.y };
      this.state.selectedNodeId = node.id;
      this.state.selectedConnId = null;
      this.handlers.onSelectionChange(node.id);
      return;
    }

    const wireId = this.wireAtScreen(screen);
    if (wireId) {
      this.state.selectedConnId = wireId;
      this.state.selectedNodeId = null;
      this.handlers.onSelectionChange(null);
      this.mode = 'none';
      return;
    }

    this.mode = 'pan';
    this.state.selectedNodeId = null;
    this.state.selectedConnId = null;
    this.handlers.onSelectionChange(null);
  };

  private onPointerMove = (e: PointerEvent) => {
    const screen = this.screenPosFromEvent(e);
    const dx = screen.x - this.lastScreen.x;
    const dy = screen.y - this.lastScreen.y;
    if (Math.hypot(screen.x - this.pointerStart.x, screen.y - this.pointerStart.y) > CLICK_MOVE_THRESHOLD) {
      this.movedPastThreshold = true;
    }
    this.lastScreen = screen;
    const world = this.worldPos(screen);

    if (this.mode === 'pan') {
      this.camera.pan(dx, dy);
    } else if (this.mode === 'node' && this.draggedNode) {
      this.draggedNode.x = world.x - this.dragNodeOffset.x;
      this.draggedNode.y = world.y - this.dragNodeOffset.y;
    } else if (this.mode === 'wire' && this.state.dragWire) {
      this.state.dragWire.cursor = world;
    } else {
      const hover = this.nodeAtWorld(world);
      this.state.hoverNodeId = hover?.id ?? null;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const screen = this.screenPosFromEvent(e);
    const world = this.worldPos(screen);

    if (this.mode === 'wire' && this.state.dragWire) {
      const dragWire = this.state.dragWire;
      const portHit = this.portAtWorld(world);
      if (portHit && portHit.dir === 'in') {
        const conn = this.graph.addConnection(dragWire.fromNode, dragWire.fromPort, portHit.node.id, portHit.portId);
        if (conn) this.handlers.onChange();
      }
      this.state.dragWire = null;
    } else if (this.mode === 'node' && this.draggedNode) {
      if (!this.movedPastThreshold) {
        const def = getNodeDef(this.draggedNode.defId);
        def.onClick?.(this.draggedNode);
      }
      this.handlers.onChange();
    }

    this.mode = 'none';
    this.draggedNode = null;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const screen = this.screenPosFromEvent(e);
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    this.camera.zoomAt(screen, this.canvas.getBoundingClientRect().width, this.canvas.getBoundingClientRect().height, factor);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (this.state.selectedNodeId) {
      this.graph.removeNode(this.state.selectedNodeId);
      this.state.selectedNodeId = null;
      this.handlers.onSelectionChange(null);
      this.handlers.onChange();
    } else if (this.state.selectedConnId) {
      this.graph.removeConnection(this.state.selectedConnId);
      this.state.selectedConnId = null;
      this.handlers.onChange();
    }
  };
}

function bezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}
