import type { Graph } from '../core/Graph';
import type { Camera } from './Camera';
import { getNodeDef } from '../data/nodeDefs';
import { layoutPorts, PORT_COLORS, PORT_RADIUS } from './ports';
import type { Vec2 } from '../core/types';

export interface DragWireState {
  fromNode: string;
  fromPort: string;
  kind: string;
  cursor: Vec2; // world space
}

export interface RenderState {
  selectedNodeId: string | null;
  selectedConnId: string | null;
  hoverNodeId: string | null;
  dragWire: DragWireState | null;
  animT: number; // seconds, for flow animation
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  get cssWidth() {
    return this.canvas.getBoundingClientRect().width;
  }
  get cssHeight() {
    return this.canvas.getBoundingClientRect().height;
  }

  draw(graph: Graph, camera: Camera, state: RenderState) {
    const { ctx } = this;
    const w = this.cssWidth;
    const h = this.cssHeight;
    ctx.save();
    ctx.fillStyle = '#14181f';
    ctx.fillRect(0, 0, w, h);

    this.drawGrid(camera, w, h);

    // Wires
    for (const conn of graph.connections.values()) {
      const src = graph.nodes.get(conn.fromNode);
      const dst = graph.nodes.get(conn.toNode);
      if (!src || !dst) continue;
      const srcDef = getNodeDef(src.defId);
      const dstDef = getNodeDef(dst.defId);
      const srcLayout = layoutPorts(srcDef).find((l) => l.port.id === conn.fromPort);
      const dstLayout = layoutPorts(dstDef).find((l) => l.port.id === conn.toPort);
      if (!srcLayout || !dstLayout) continue;
      const p0 = camera.worldToScreen({ x: src.x + srcLayout.x, y: src.y + srcLayout.y }, w, h);
      const p1 = camera.worldToScreen({ x: dst.x + dstLayout.x, y: dst.y + dstLayout.y }, w, h);
      const flowing = (src.rt.out[conn.fromPort] ?? 0) > 1e-4;
      const selected = state.selectedConnId === conn.id;
      this.drawWire(p0, p1, PORT_COLORS[conn.kind] ?? '#888', flowing, selected, state.animT);
    }

    // Drag wire preview
    if (state.dragWire) {
      const src = graph.nodes.get(state.dragWire.fromNode);
      if (src) {
        const srcDef = getNodeDef(src.defId);
        const layout = layoutPorts(srcDef).find((l) => l.port.id === state.dragWire!.fromPort);
        if (layout) {
          const p0 = camera.worldToScreen({ x: src.x + layout.x, y: src.y + layout.y }, w, h);
          const p1 = camera.worldToScreen(state.dragWire.cursor, w, h);
          this.drawWire(p0, p1, PORT_COLORS[state.dragWire.kind] ?? '#888', false, false, state.animT, true);
        }
      }
    }

    // Nodes
    for (const node of graph.nodes.values()) {
      this.drawNode(node, graph, camera, w, h, state);
    }

    ctx.restore();
  }

  private drawGrid(camera: Camera, w: number, h: number) {
    const { ctx } = this;
    const spacing = 48 * camera.scale;
    if (spacing < 8) return;
    const originX = w / 2 - camera.x * camera.scale;
    const originY = h / 2 - camera.y * camera.scale;
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = originX % spacing; x < w; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = originY % spacing; y < h; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }

  private drawWire(p0: Vec2, p1: Vec2, color: string, flowing: boolean, selected: boolean, animT: number, dashed = false) {
    const { ctx } = this;
    const dx = Math.max(40, Math.abs(p1.x - p0.x) * 0.5);
    ctx.save();
    ctx.strokeStyle = selected ? '#ffffff' : color;
    ctx.lineWidth = selected ? 3.5 : flowing ? 2.5 : 1.5;
    ctx.globalAlpha = flowing || dashed ? 1 : 0.5;
    if (dashed) ctx.setLineDash([6, 4]);
    else if (flowing) ctx.setLineDash([8, 6]);
    if (flowing) ctx.lineDashOffset = -animT * 40;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(p0.x + dx, p0.y, p1.x - dx, p1.y, p1.x, p1.y);
    ctx.stroke();
    ctx.restore();
  }

  private drawNode(node: import('../core/Node').NodeInstance, graph: Graph, camera: Camera, w: number, h: number, state: RenderState) {
    const { ctx } = this;
    const def = getNodeDef(node.defId);
    const topLeft = camera.worldToScreen({ x: node.x, y: node.y }, w, h);
    const nw = def.width * camera.scale;
    const nh = def.height * camera.scale;
    const selected = state.selectedNodeId === node.id;
    const hover = state.hoverNodeId === node.id;

    ctx.save();
    ctx.globalAlpha = node.enabled ? 1 : 0.5;

    // body
    const r = 8 * camera.scale;
    roundRect(ctx, topLeft.x, topLeft.y, nw, nh, r);
    ctx.fillStyle = def.color;
    ctx.fill();
    ctx.lineWidth = selected ? 3 : hover ? 2 : 1;
    ctx.strokeStyle = selected ? '#ffffff' : node.durability < 30 ? '#ff5252' : 'rgba(255,255,255,0.35)';
    ctx.stroke();

    // durability bar
    const barH = Math.max(2, 3 * camera.scale);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(topLeft.x, topLeft.y + nh - barH, nw, barH);
    ctx.fillStyle = node.durability > 60 ? '#66bb6a' : node.durability > 30 ? '#ffca28' : '#ef5350';
    ctx.fillRect(topLeft.x, topLeft.y + nh - barH, nw * (node.durability / 100), barH);

    // label
    if (camera.scale > 0.4) {
      ctx.fillStyle = '#fff';
      ctx.font = `${Math.max(9, 12 * camera.scale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.label, topLeft.x + nw / 2, topLeft.y + nh / 2, nw - 8);
    }

    // status glyphs
    if (camera.scale > 0.35) {
      const flags: string[] = [];
      if (node.rt.starvedInput) flags.push('[empty]');
      if (node.rt.blockedOutput) flags.push('[blocked]');
      if (node.rt.lowPower) flags.push('[low pwr]');
      if (flags.length) {
        ctx.font = `${Math.max(8, 10 * camera.scale)}px system-ui, sans-serif`;
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(flags.join(' '), topLeft.x + nw / 2, topLeft.y + nh - barH - 8 * camera.scale, nw - 4);
      }
    }

    ctx.restore();

    // ports
    for (const layout of layoutPorts(def)) {
      const p = camera.worldToScreen({ x: node.x + layout.x, y: node.y + layout.y }, w, h);
      const hasConn = graph.connectionsAt(node.id, layout.port.id).length > 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, PORT_RADIUS * Math.max(0.6, camera.scale), 0, Math.PI * 2);
      ctx.fillStyle = PORT_COLORS[layout.port.kind] ?? '#888';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = hasConn ? '#fff' : 'rgba(255,255,255,0.4)';
      ctx.stroke();
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
