import './style.css';
import { Graph } from './core/Graph';
import { Simulation } from './core/Simulation';
import { Camera } from './render/Camera';
import { Renderer, type RenderState } from './render/Renderer';
import { InputController } from './ui/InputController';
import { NODE_DEFS, PALETTE_ORDER, getNodeDef } from './data/nodeDefs';
import { formatClock } from './systems/TimeSystem';
import { saveToStorage, loadFromStorage, clearStorage, hasSave } from './save';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="topbar">
    <div class="title">SystemsGame</div>
    <div class="stat"><span class="label">Clock</span><span class="value" id="clock">--</span></div>
    <div class="stat"><span class="label">Generation</span><span class="value" id="gen">0 W</span></div>
    <div class="stat"><span class="label">Consumption</span><span class="value" id="cons">0 W</span></div>
    <div class="stat"><span class="label">Net</span><span class="value" id="net">0 W</span></div>
    <div class="spacer"></div>
    <button id="speed-pause">Pause</button>
    <button id="speed-1">1x</button>
    <button id="speed-2">2x</button>
    <button id="speed-4">4x</button>
    <div class="spacer"></div>
    <button id="save-btn">Save</button>
    <button id="load-btn">Load</button>
    <button id="reset-btn">Reset</button>
  </div>
  <div class="body">
    <div class="palette" id="palette"></div>
    <div class="canvas-wrap">
      <canvas id="canvas"></canvas>
      <div class="hint">Drag from an output (right/bottom) dot to an input (left/top) dot to wire. Scroll to zoom, drag empty space to pan, Delete removes selection.</div>
    </div>
    <div class="panel" id="panel"><h2>Nothing selected</h2><div class="empty">Click a node or wire to inspect it.</div></div>
  </div>
`;

const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
const paletteEl = document.querySelector<HTMLDivElement>('#palette')!;
const panelEl = document.querySelector<HTMLDivElement>('#panel')!;
const clockEl = document.querySelector<HTMLSpanElement>('#clock')!;
const genEl = document.querySelector<HTMLSpanElement>('#gen')!;
const consEl = document.querySelector<HTMLSpanElement>('#cons')!;
const netEl = document.querySelector<HTMLSpanElement>('#net')!;

function buildStarterScene(): Graph {
  const graph = new Graph();
  const ore = graph.addNode('ore_hematite', -420, -160);
  const proc = graph.addNode('basic_processor', -250, -170);
  const storage = graph.addNode('storage_basic', -60, -170);
  const solar = graph.addNode('solar_panel', -420, 0);
  const sw = graph.addNode('manual_switch', -260, 10);
  const battery = graph.addNode('battery_bank', -110, -5);
  const meter = graph.addNode('power_meter', 60, 5);

  graph.addConnection(ore.id, 'ore', proc.id, 'in');
  graph.addConnection(proc.id, 'out', storage.id, 'in');
  graph.addConnection(solar.id, 'power', sw.id, 'in');
  graph.addConnection(sw.id, 'out', battery.id, 'power_in');
  graph.addConnection(battery.id, 'power_out', meter.id, 'power_in');
  graph.addConnection(meter.id, 'power_out', proc.id, 'power');
  return graph;
}

const existing = hasSave() ? loadFromStorage() : null;
const graph = existing?.graph ?? buildStarterScene();
const sim = new Simulation(graph);
if (existing) sim.time.elapsed = existing.elapsed;

const camera = new Camera();
const renderer = new Renderer(canvas);
const state: RenderState = {
  selectedNodeId: null,
  selectedConnId: null,
  hoverNodeId: null,
  dragWire: null,
  animT: 0,
};

if (import.meta.env.DEV) {
  (window as unknown as { __systemsgame: unknown }).__systemsgame = { graph, sim, camera, state };
}

let dirty = false;
function markDirty() {
  dirty = true;
  renderPanel();
}

new InputController(canvas, graph, camera, state, {
  onChange: markDirty,
  onSelectionChange: () => renderPanel(),
});

// --- Palette -----------------------------------------------------------
const CATEGORY_LABELS: Record<string, string> = {
  ore: 'Ore Deposits',
  generator: 'Power',
  processor: 'Processors',
  storage: 'Storage',
  sensor: 'Sensors',
  widget: 'Widgets',
};

let placeCounter = 0;
for (const category of PALETTE_ORDER) {
  const defsInCat = Object.values(NODE_DEFS).filter((d) => d.category === category);
  if (!defsInCat.length) continue;
  const h3 = document.createElement('h3');
  h3.textContent = CATEGORY_LABELS[category] ?? category;
  paletteEl.appendChild(h3);
  for (const def of defsInCat) {
    const item = document.createElement('div');
    item.className = 'palette-item';
    item.title = def.description ?? '';
    item.innerHTML = `<span class="swatch" style="background:${def.color}"></span>${def.label}`;
    item.addEventListener('click', () => {
      placeCounter++;
      const offset = (placeCounter % 6) * 18;
      const world = camera.screenToWorld(
        { x: renderer.cssWidth / 2 + offset, y: renderer.cssHeight / 2 + offset },
        renderer.cssWidth,
        renderer.cssHeight,
      );
      graph.addNode(def.id, world.x - def.width / 2, world.y - def.height / 2);
      markDirty();
    });
    paletteEl.appendChild(item);
  }
}

// --- Info panel ----------------------------------------------------------
function unitFor(portKind: string, portId: string): string {
  if (portKind === 'power') return 'W';
  if (portKind === 'resource') return 'kg/s';
  if (portId === 'fill') return '%';
  if (portId === 'rate') return 'kg/min';
  return '';
}

function renderPanel() {
  if (state.selectedNodeId) {
    const node = graph.nodes.get(state.selectedNodeId);
    if (!node) {
      panelEl.innerHTML = `<h2>Nothing selected</h2><div class="empty">Click a node or wire to inspect it.</div>`;
      return;
    }
    const def = getNodeDef(node.defId);
    const flags: string[] = [];
    if (node.rt.starvedInput) flags.push('Input empty');
    if (node.rt.blockedOutput) flags.push('Output blocked');
    if (node.rt.lowPower) flags.push('Low power');

    const portRows = def.ports
      .map((p) => {
        const val = p.dir === 'in' ? node.rt.in[p.id] : node.rt.out[p.id];
        return `<div class="row"><span>${p.label} (${p.dir})</span><span>${(val ?? 0).toFixed(2)} ${unitFor(p.kind, p.id)}</span></div>`;
      })
      .join('');

    const stateRows = Object.entries(node.state)
      .map(([k, v]) => `<div class="row"><span>${k}</span><span>${typeof v === 'number' ? v.toFixed(2) : v || '—'}</span></div>`)
      .join('');

    panelEl.innerHTML = `
      <h2>${def.label}</h2>
      <div class="desc">${def.description ?? ''}</div>
      <div class="row"><span>Durability</span><span>${node.durability.toFixed(0)}%</span></div>
      <div class="row"><span>Enabled</span><span>${node.enabled ? 'Yes' : 'No'}</span></div>
      ${flags.map((f) => `<span class="flag">${f}</span>`).join('')}
      <h3 style="margin-top:10px;font-size:11px;color:var(--text-dim);text-transform:uppercase;">Ports</h3>
      ${portRows}
      <h3 style="margin-top:10px;font-size:11px;color:var(--text-dim);text-transform:uppercase;">State</h3>
      ${stateRows}
      <div class="actions">
        <button id="toggle-enabled">${node.enabled ? 'Disable' : 'Enable'}</button>
        <button id="repair-btn">Repair</button>
        <button id="delete-btn">Delete</button>
      </div>
    `;
    panelEl.querySelector('#toggle-enabled')!.addEventListener('click', () => {
      node.enabled = !node.enabled;
      markDirty();
    });
    panelEl.querySelector('#repair-btn')!.addEventListener('click', () => {
      sim.repair(node.id);
      markDirty();
    });
    panelEl.querySelector('#delete-btn')!.addEventListener('click', () => {
      graph.removeNode(node.id);
      state.selectedNodeId = null;
      markDirty();
    });
  } else if (state.selectedConnId) {
    const conn = graph.connections.get(state.selectedConnId);
    if (!conn) {
      panelEl.innerHTML = `<h2>Nothing selected</h2><div class="empty">Click a node or wire to inspect it.</div>`;
      return;
    }
    const src = graph.nodes.get(conn.fromNode);
    const flow = src?.rt.out[conn.fromPort] ?? 0;
    panelEl.innerHTML = `
      <h2>Wire</h2>
      <div class="row"><span>Kind</span><span>${conn.kind}</span></div>
      <div class="row"><span>Flow</span><span>${flow.toFixed(2)} ${unitFor(conn.kind, conn.fromPort)}</span></div>
      <div class="actions"><button id="delete-wire">Delete</button></div>
    `;
    panelEl.querySelector('#delete-wire')!.addEventListener('click', () => {
      graph.removeConnection(conn.id);
      state.selectedConnId = null;
      markDirty();
    });
  } else {
    panelEl.innerHTML = `<h2>Nothing selected</h2><div class="empty">Click a node or wire to inspect it.</div>`;
  }
}

// --- Speed controls --------------------------------------------------------
const speedButtons: Record<string, HTMLButtonElement> = {
  pause: document.querySelector('#speed-pause')!,
  '1': document.querySelector('#speed-1')!,
  '2': document.querySelector('#speed-2')!,
  '4': document.querySelector('#speed-4')!,
};
function setSpeed(speed: number, paused: boolean) {
  sim.time.speed = speed;
  sim.time.paused = paused;
  for (const [key, btn] of Object.entries(speedButtons)) {
    btn.classList.toggle('active', paused ? key === 'pause' : key === String(speed));
  }
}
speedButtons.pause.addEventListener('click', () => setSpeed(sim.time.speed, !sim.time.paused));
speedButtons['1'].addEventListener('click', () => setSpeed(1, false));
speedButtons['2'].addEventListener('click', () => setSpeed(2, false));
speedButtons['4'].addEventListener('click', () => setSpeed(4, false));
setSpeed(1, false);

// --- Save / Load / Reset ----------------------------------------------------
document.querySelector('#save-btn')!.addEventListener('click', () => {
  saveToStorage(graph, sim.time);
  dirty = false;
});
document.querySelector('#load-btn')!.addEventListener('click', () => {
  const loaded = loadFromStorage();
  if (!loaded) return;
  graph.clear();
  for (const n of loaded.graph.nodes.values()) graph.nodes.set(n.id, n);
  for (const c of loaded.graph.connections.values()) graph.connections.set(c.id, c);
  sim.time.elapsed = loaded.elapsed;
  state.selectedNodeId = null;
  state.selectedConnId = null;
  renderPanel();
});
document.querySelector('#reset-btn')!.addEventListener('click', () => {
  if (!confirm('Reset to the starter scenario? This clears your save.')) return;
  clearStorage();
  graph.clear();
  const fresh = buildStarterScene();
  for (const n of fresh.nodes.values()) graph.nodes.set(n.id, n);
  for (const c of fresh.connections.values()) graph.connections.set(c.id, c);
  state.selectedNodeId = null;
  state.selectedConnId = null;
  renderPanel();
  dirty = false;
});

let autosaveTimer = 0;

// --- Main loop ---------------------------------------------------------
let lastT = performance.now();
function frame(now: number) {
  const rawDt = Math.min(0.25, (now - lastT) / 1000);
  lastT = now;

  renderer.resize();
  sim.tick(rawDt);
  state.animT += rawDt;

  let genW = 0;
  let consW = 0;
  for (const node of graph.nodes.values()) {
    const def = getNodeDef(node.defId);
    if (def.category === 'generator' && def.id !== 'battery_bank') {
      for (const p of def.ports) if (p.kind === 'power' && p.dir === 'out') genW += node.rt.out[p.id] ?? 0;
    }
    if (def.category === 'processor') {
      for (const p of def.ports) if (p.kind === 'power' && p.dir === 'in') consW += node.rt.in[p.id] ?? 0;
    }
  }
  clockEl.textContent = formatClock(sim.time);
  genEl.textContent = `${genW.toFixed(0)} W`;
  consEl.textContent = `${consW.toFixed(0)} W`;
  netEl.textContent = `${(genW - consW).toFixed(0)} W`;
  netEl.style.color = genW - consW < 0 ? '#ef5350' : '#e8ecf1';

  renderer.draw(graph, camera, state);

  if (state.selectedNodeId) renderPanel();

  autosaveTimer += rawDt;
  if (autosaveTimer > 5 && dirty) {
    saveToStorage(graph, sim.time);
    dirty = false;
    autosaveTimer = 0;
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('beforeunload', () => {
  saveToStorage(graph, sim.time);
});
