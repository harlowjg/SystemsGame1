import type { NodeDef, NodeInstance, SimContext } from '../core/Node';
import { ORES, primaryElement } from './ores';

const defs: Record<string, NodeDef> = {};
function register(def: NodeDef) {
  defs[def.id] = def;
}

// ---------------------------------------------------------------------------
// Ore sources
// ---------------------------------------------------------------------------
function makeOreSourceDef(oreId: string, rateKgPerMin: number): NodeDef {
  return {
    id: `ore_${oreId.toLowerCase().replace(/\s+/g, '_')}`,
    label: `${oreId} Deposit`,
    category: 'ore',
    width: 120,
    height: 70,
    color: '#8a6d3b',
    degrades: true,
    ports: [{ id: 'ore', kind: 'resource', dir: 'out', label: oreId }],
    initialState: { oreId, rateKgPerMin },
    update(node: NodeInstance, ctx: SimContext) {
      const eff = node.durability / 100;
      const rate = ((node.state.rateKgPerMin as number) / 60) * ctx.dt * eff;
      node.rt.out['ore'] = rate;
      node.rt.outType['ore'] = node.state.oreId as string;
      node.rt.starvedInput = false;
      node.rt.lowPower = false;
    },
  };
}
for (const oreId of Object.keys(ORES)) {
  register(makeOreSourceDef(oreId, 30));
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------
register({
  id: 'solar_panel',
  label: 'Solar Panel',
  category: 'generator',
  width: 120,
  height: 70,
  color: '#2e7d32',
  degrades: true,
  ports: [{ id: 'power', kind: 'power', dir: 'out', label: '12V/8A' }],
  initialState: { ratedW: 96 },
  description: '12V, 8A = 96W. Only produces power in daylight.',
  update(node, ctx) {
    const sun = Math.min(1, Math.max(0, ctx.time.sunIntensity));
    const eff = node.durability / 100;
    node.rt.out['power'] = (node.state.ratedW as number) * sun * eff;
    node.rt.starvedInput = false;
    node.rt.lowPower = false;
  },
});

register({
  id: 'battery_bank',
  label: 'Battery Bank',
  category: 'generator',
  width: 130,
  height: 80,
  color: '#455a64',
  degrades: true,
  ports: [
    { id: 'power_in', kind: 'power', dir: 'in', label: 'Charge' },
    { id: 'power_out', kind: 'power', dir: 'out', label: 'Discharge' },
  ],
  initialState: { capacityKWh: 9.6, storedKWh: 4.8, maxChargeW: 2000, maxDischargeW: 2000 },
  description: '48V, 200Ah = 9.6kWh storage.',
  getInputCapacity(node, portId, ctx) {
    if (portId !== 'power_in') return Infinity;
    const capacity = node.state.capacityKWh as number;
    const stored = node.state.storedKWh as number;
    const remainingW = ctx.dt > 0 ? ((capacity - stored) * 3600 * 1000) / ctx.dt : Infinity;
    return Math.max(0, Math.min(node.state.maxChargeW as number, remainingW));
  },
  onOutputSent(node, portId, actual, ctx) {
    if (portId !== 'power_out') return;
    const usedKWh = (actual * ctx.dt) / 3600 / 1000;
    node.state.storedKWh = Math.max(0, (node.state.storedKWh as number) - usedKWh);
  },
  update(node, ctx) {
    const capacity = node.state.capacityKWh as number;
    let stored = node.state.storedKWh as number;
    const incomingW = node.rt.in['power_in'] ?? 0;
    const chargeW = Math.min(incomingW, node.state.maxChargeW as number);
    stored = Math.min(capacity, stored + (chargeW * ctx.dt) / 3600 / 1000);
    node.state.storedKWh = stored;

    const maxDischargeW = node.state.maxDischargeW as number;
    const availableAsW = ctx.dt > 0 ? (stored * 3600 * 1000) / ctx.dt : 0;
    node.rt.out['power_out'] = Math.max(0, Math.min(maxDischargeW, availableAsW));
    node.rt.starvedInput = incomingW <= 0 && stored <= 0.001;
    node.rt.lowPower = false;
  },
});

// ---------------------------------------------------------------------------
// Processors
// ---------------------------------------------------------------------------
register({
  id: 'basic_processor',
  label: 'Basic Processor',
  category: 'processor',
  width: 140,
  height: 90,
  color: '#5d4037',
  degrades: true,
  ports: [
    { id: 'power', kind: 'power', dir: 'in', label: 'Power' },
    { id: 'in', kind: 'resource', dir: 'in', label: 'Ore' },
    { id: 'out', kind: 'resource', dir: 'out', label: 'Element' },
  ],
  initialState: { requiredPowerW: 1000, throughputKgPerMin: 30, efficiency: 0.7 },
  description: 'Extracts the primary element from ore at ~70% efficiency.',
  getInputCapacity(node, portId, ctx) {
    if (portId === 'power') return node.state.requiredPowerW as number;
    if (portId === 'in') return ((node.state.throughputKgPerMin as number) / 60) * ctx.dt;
    return Infinity;
  },
  update(node) {
    const requiredPower = node.state.requiredPowerW as number;
    const availablePower = node.rt.in['power'] ?? 0;
    const powerFrac = requiredPower > 0 ? Math.min(1, availablePower / requiredPower) : 1;
    node.rt.lowPower = powerFrac < 0.999;

    const incoming = node.rt.in['in'] ?? 0;
    const incomingType = node.rt.inType['in'];
    node.rt.starvedInput = incoming <= 0;

    const durEff = node.durability / 100;
    const consumed = incoming * powerFrac * durEff;
    let produced = 0;
    let outType: string | undefined;
    if (incomingType && ORES[incomingType]) {
      outType = primaryElement(incomingType);
      produced = consumed * (node.state.efficiency as number);
    }
    node.rt.out['out'] = produced;
    node.rt.outType['out'] = outType;
  },
});

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------
register({
  id: 'storage_basic',
  label: 'Storage Silo',
  category: 'storage',
  width: 110,
  height: 90,
  color: '#37474f',
  degrades: false,
  ports: [
    { id: 'in', kind: 'resource', dir: 'in', label: 'In' },
    { id: 'out', kind: 'resource', dir: 'out', label: 'Out' },
    { id: 'fill', kind: 'data', dir: 'out', label: 'Fill %' },
  ],
  initialState: { capacityKg: 1000, amountKg: 0, resourceType: '', maxFlowKgPerMin: 60 },
  description: '1,000kg capacity. Locks to the first resource stored.',
  getInputCapacity(node, portId, ctx) {
    if (portId !== 'in') return Infinity;
    const remaining = (node.state.capacityKg as number) - (node.state.amountKg as number);
    return Math.max(0, Math.min(remaining, ((node.state.maxFlowKgPerMin as number) / 60) * ctx.dt));
  },
  onOutputSent(node, portId, actual) {
    if (portId !== 'out') return;
    const amount = Math.max(0, (node.state.amountKg as number) - actual);
    node.state.amountKg = amount;
    if (amount <= 0.0001) node.state.resourceType = '';
  },
  update(node, ctx) {
    const incoming = node.rt.in['in'] ?? 0;
    const incomingType = node.rt.inType['in'];
    let amount = node.state.amountKg as number;
    let resType = node.state.resourceType as string;
    if (incoming > 0 && incomingType) {
      if (!resType) {
        resType = incomingType;
        node.state.resourceType = resType;
      }
      if (resType === incomingType) {
        amount = Math.min(node.state.capacityKg as number, amount + incoming);
      }
    }
    node.state.amountKg = amount;

    const maxOut = ((node.state.maxFlowKgPerMin as number) / 60) * ctx.dt;
    node.rt.out['out'] = Math.min(amount, maxOut);
    node.rt.outType['out'] = resType || undefined;
    node.rt.out['fill'] = node.state.capacityKg ? (amount / (node.state.capacityKg as number)) * 100 : 0;
    node.rt.starvedInput = false;
    node.rt.lowPower = false;
  },
});

// ---------------------------------------------------------------------------
// Sensors
// ---------------------------------------------------------------------------
register({
  id: 'power_meter',
  label: 'Power Meter',
  category: 'sensor',
  width: 110,
  height: 70,
  color: '#f9a825',
  degrades: false,
  ports: [
    { id: 'power_in', kind: 'power', dir: 'in', label: 'In' },
    { id: 'power_out', kind: 'power', dir: 'out', label: 'Out' },
    { id: 'watts', kind: 'data', dir: 'out', label: 'Watts' },
  ],
  initialState: {},
  description: 'Inline meter — passes power through, reports watts.',
  update(node) {
    const w = node.rt.in['power_in'] ?? 0;
    node.rt.out['power_out'] = w;
    node.rt.out['watts'] = w;
  },
});

register({
  id: 'flow_meter',
  label: 'Flow Meter',
  category: 'sensor',
  width: 110,
  height: 70,
  color: '#f9a825',
  degrades: false,
  ports: [
    { id: 'res_in', kind: 'resource', dir: 'in', label: 'In' },
    { id: 'res_out', kind: 'resource', dir: 'out', label: 'Out' },
    { id: 'rate', kind: 'data', dir: 'out', label: 'kg/min' },
  ],
  initialState: {},
  description: 'Inline meter — passes resources through, reports kg/min.',
  update(node, ctx) {
    const amt = node.rt.in['res_in'] ?? 0;
    const type = node.rt.inType['res_in'];
    node.rt.out['res_out'] = amt;
    node.rt.outType['res_out'] = type;
    node.rt.out['rate'] = ctx.dt > 0 ? (amt / ctx.dt) * 60 : 0;
  },
});

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------
register({
  id: 'manual_switch',
  label: 'Manual Switch',
  category: 'widget',
  width: 100,
  height: 60,
  color: '#6a1b9a',
  degrades: false,
  ports: [
    { id: 'in', kind: 'power', dir: 'in', label: 'In' },
    { id: 'out', kind: 'power', dir: 'out', label: 'Out' },
  ],
  initialState: { on: 1 },
  description: 'Click to toggle. Gates power manually.',
  onClick(node) {
    node.state.on = node.state.on ? 0 : 1;
  },
  update(node) {
    const w = node.rt.in['in'] ?? 0;
    node.rt.out['out'] = node.state.on ? w : 0;
  },
});

export const NODE_DEFS = defs;

export function getNodeDef(id: string): NodeDef {
  const def = defs[id];
  if (!def) throw new Error(`Unknown node def: ${id}`);
  return def;
}

export const PALETTE_ORDER: NodeDef['category'][] = ['ore', 'generator', 'processor', 'storage', 'sensor', 'widget'];
