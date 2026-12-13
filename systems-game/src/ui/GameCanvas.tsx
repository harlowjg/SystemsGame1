// Game Canvas - Main rendering component

import { useRef, useEffect, useState, forwardRef, useImperativeHandle } from 'react';
import type { ForwardedRef } from 'react';
import { GameEngine } from '../core/GameEngine';
import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

interface GameCanvasProps {
  engine: GameEngine;
  selectedNodeId: string | null;
  onNodeSelect: (nodeId: string | null) => void;
}

export interface GameCanvasHandle {
  getViewCenter: () => Vector2;
}

interface ConnectionDrag {
  fromNodeId: string;
  fromPortId: string;
  currentPos: Vector2;
}

interface ChannelSelectorState {
  connectionId: string;
  position: Vector2;
  dataChannels: DataChannel[];
  controlChannels: ControlChannel[];
  selectedDataChannel: string | undefined;
  selectedControlChannel: string | undefined;
}

const NODE_SIZE = 90;
const PORT_RADIUS = 6;

export const GameCanvas = forwardRef(({ engine, selectedNodeId, onNodeSelect }: GameCanvasProps, ref: ForwardedRef<GameCanvasHandle>) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [draggingNode, setDraggingNode] = useState<{ nodeId: string; offset: Vector2 } | null>(null);
  const [draggingConnection, setDraggingConnection] = useState<ConnectionDrag | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [channelSelector, setChannelSelector] = useState<ChannelSelectorState | null>(null);
  const [camera, setCamera] = useState<Vector2>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);

  // Refs for use in event listeners (avoid stale closures)
  const cameraRef = useRef<Vector2>({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ screenX: 0, screenY: 0, camX: 0, camY: 0 });

  // Keep refs in sync
  cameraRef.current = camera;
  zoomRef.current = zoom;
  isPanningRef.current = isPanning;

  // Expose view center to parent
  useImperativeHandle(ref, () => ({
    getViewCenter: () => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 400, y: 300 };
      return {
        x: (canvas.width / 2 - cameraRef.current.x) / zoomRef.current,
        y: (canvas.height / 2 - cameraRef.current.y) / zoomRef.current,
      };
    }
  }));

  // Refs for render state (avoids React re-renders every frame)
  const selectedNodeIdRef = useRef<string | null>(null);
  const selectedConnectionIdRef = useRef<string | null>(null);
  const draggingConnectionRef = useRef<ConnectionDrag | null>(null);

  selectedNodeIdRef.current = selectedNodeId;
  selectedConnectionIdRef.current = selectedConnectionId;
  draggingConnectionRef.current = draggingConnection;

  // Combined game update + canvas render loop (no React setState each frame)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;

    const loop = () => {
      engine.update();

      // Render canvas
      ctx.fillStyle = '#1a1a2e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(cameraRef.current.x, cameraRef.current.y);
      ctx.scale(zoomRef.current, zoomRef.current);

      renderConnections(ctx, engine, selectedConnectionIdRef.current);

      if (draggingConnectionRef.current) {
        renderDraggingConnection(ctx, draggingConnectionRef.current, engine);
      }

      engine.getAllNodes().forEach(node => {
        renderNode(ctx, node, engine, node.getId() === selectedNodeIdRef.current);
      });

      ctx.restore();

      animationFrameId = requestAnimationFrame(loop);
    };

    animationFrameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationFrameId);
  }, [engine]);

  // Resize canvas to fill container
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        canvas.width = entry.contentRect.width;
        canvas.height = entry.contentRect.height;
      }
    });
    observer.observe(container);
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    return () => observer.disconnect();
  }, []);

  // Wheel zoom toward cursor
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // World position under cursor before zoom
      const worldX = (mouseX - cameraRef.current.x) / zoomRef.current;
      const worldY = (mouseY - cameraRef.current.y) / zoomRef.current;

      const factor = e.deltaY < 0 ? 1.1 : 0.909;
      const newZoom = Math.max(0.15, Math.min(4, zoomRef.current * factor));

      // Adjust camera so world point stays under cursor
      const newCamX = mouseX - worldX * newZoom;
      const newCamY = mouseY - worldY * newZoom;

      zoomRef.current = newZoom;
      cameraRef.current = { x: newCamX, y: newCamY };
      setZoom(newZoom);
      setCamera({ x: newCamX, y: newCamY });
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  // Keyboard handling
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // Delete selected connection first, then node
        if (selectedConnectionId) {
          engine.removeConnection(selectedConnectionId);
          setSelectedConnectionId(null);
          setCamera(c => ({ ...c })); // Trigger re-render
        } else if (selectedNodeId) {
          engine.removeNode(selectedNodeId);
          onNodeSelect(null);
          setCamera(c => ({ ...c })); // Trigger re-render
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedConnectionId, selectedNodeId, engine, onNodeSelect]);

  // Convert screen coordinates to world coordinates
  const screenToWorld = (screenX: number, screenY: number): Vector2 => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    return {
      x: (screenX - rect.left - camera.x) / zoom,
      y: (screenY - rect.top - camera.y) / zoom
    };
  };

  // Check if mouse is over a connection
  const getConnectionAtPosition = (x: number, y: number): string | null => {
    const connections = engine.getConnections();
    const threshold = 10; // pixels

    for (const conn of connections) {
      const fromNode = engine.getNode(conn.fromNodeId);
      const toNode = engine.getNode(conn.toNodeId);
      if (!fromNode || !toNode) continue;

      const start = getPortPositionById(fromNode, conn.fromPortId);
      const end = getPortPositionById(toNode, conn.toPortId);

      // Simple distance check along bezier curve (sample points)
      const isSignal = conn.flowType === 'signal';
      for (let t = 0; t <= 1; t += 0.05) {
        const point = getBezierPoint(start, end, t, isSignal);
        const dist = Math.sqrt((x - point.x) ** 2 + (y - point.y) ** 2);
        if (dist <= threshold) {
          return conn.id;
        }
      }
    }

    return null;
  };

  // Check if mouse is over a port
  const getPortAtPosition = (x: number, y: number): { node: Node; portId: string } | null => {
    const nodes = engine.getAllNodes();

    for (const node of nodes) {
      const ports = node.getPorts();

      for (const port of ports) {
        const portPos = getPortPositionById(node, port.id);
        const dist = Math.sqrt((x - portPos.x) ** 2 + (y - portPos.y) ** 2);

        if (dist <= PORT_RADIUS * 1.5) {
          return { node, portId: port.id };
        }
      }
    }

    return null;
  };

  // Mouse handling
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Middle mouse or space+left: start panning
    if (e.button === 1) {
      e.preventDefault();
      panStartRef.current = {
        screenX: e.clientX, screenY: e.clientY,
        camX: cameraRef.current.x, camY: cameraRef.current.y
      };
      setIsPanning(true);
      return;
    }

    if (e.button !== 0) return;

    const worldPos = screenToWorld(e.clientX, e.clientY);

    // Check if clicked on a port first
    const portHit = getPortAtPosition(worldPos.x, worldPos.y);

    if (portHit) {
      const port = portHit.node.getPorts().find(p => p.id === portHit.portId);

      if (port && port.type === 'output') {
        setDraggingConnection({
          fromNodeId: portHit.node.getId(),
          fromPortId: portHit.portId,
          currentPos: worldPos
        });
        setSelectedConnectionId(null);
        return;
      }
    }

    // Check if clicked on a connection
    const connectionHit = getConnectionAtPosition(worldPos.x, worldPos.y);
    if (connectionHit) {
      setSelectedConnectionId(connectionHit);
      setCamera(c => ({ ...c }));
      return;
    }

    // Check if clicked on a node
    const nodes = engine.getAllNodes();
    for (const node of nodes) {
      const pos = node.getPosition();
      if (
        worldPos.x >= pos.x && worldPos.x <= pos.x + NODE_SIZE &&
        worldPos.y >= pos.y && worldPos.y <= pos.y + NODE_SIZE
      ) {
        setDraggingNode({
          nodeId: node.getId(),
          offset: { x: worldPos.x - pos.x, y: worldPos.y - pos.y }
        });
        setSelectedConnectionId(null);
        onNodeSelect(node.getId());
        return;
      }
    }

    // Clicked on empty space - deselect
    setSelectedConnectionId(null);
    onNodeSelect(null);
    setCamera(c => ({ ...c }));
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Panning
    if (isPanning) {
      const dx = e.clientX - panStartRef.current.screenX;
      const dy = e.clientY - panStartRef.current.screenY;
      const newCam = { x: panStartRef.current.camX + dx, y: panStartRef.current.camY + dy };
      cameraRef.current = newCam;
      setCamera(newCam);
      return;
    }

    const worldPos = screenToWorld(e.clientX, e.clientY);

    // Update connection drag
    if (draggingConnection) {
      setDraggingConnection({ ...draggingConnection, currentPos: worldPos });
      return;
    }

    // Update node drag
    if (draggingNode) {
      const node = engine.getNode(draggingNode.nodeId);
      if (node) {
        node.setPosition({
          x: worldPos.x - draggingNode.offset.x,
          y: worldPos.y - draggingNode.offset.y
        });
        setCamera(c => ({ ...c }));
      }
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Stop panning
    if (e.button === 1 || isPanning) {
      setIsPanning(false);
      return;
    }

    // Finish connection drag
    if (draggingConnection) {
      const worldPos = screenToWorld(e.clientX, e.clientY);
      const portHit = getPortAtPosition(worldPos.x, worldPos.y);

      if (portHit) {
        const port = portHit.node.getPorts().find(p => p.id === portHit.portId);
        if (port && port.type === 'input') {
          const fromNode = engine.getNode(draggingConnection.fromNodeId);
          const fromPort = fromNode?.getPorts().find(p => p.id === draggingConnection.fromPortId);
          const flowType = fromPort?.portType || 'resource';

          const connectionId = `conn-${Date.now()}`;
          engine.addConnection({
            id: connectionId,
            fromNodeId: draggingConnection.fromNodeId,
            fromPortId: draggingConnection.fromPortId,
            toNodeId: portHit.node.getId(),
            toPortId: portHit.portId,
            flowType,
            flowData: null
          });
          setCamera(c => ({ ...c }));
        }
      }

      setDraggingConnection(null);
      return;
    }

    setDraggingNode(null);
  };

  const getCursor = () => {
    if (isPanning) return 'grabbing';
    if (draggingNode) return 'grabbing';
    if (draggingConnection) return 'crosshair';
    return 'default';
  };

  // Handle double-click to open channel selector for signal connections
  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const worldPos = screenToWorld(e.clientX, e.clientY);
    const connectionHit = getConnectionAtPosition(worldPos.x, worldPos.y);

    if (connectionHit) {
      const conn = engine.getConnection(connectionHit);
      if (conn && conn.flowType === 'signal') {
        const fromNode = engine.getNode(conn.fromNodeId);
        const toNode = engine.getNode(conn.toNodeId);

        if (fromNode && toNode) {
          const dataChannels = fromNode.getDataChannels();
          const controlChannels = toNode.getControlChannels();

          setChannelSelector({
            connectionId: connectionHit,
            position: { x: e.clientX, y: e.clientY },
            dataChannels,
            controlChannels,
            selectedDataChannel: conn.dataChannel,
            selectedControlChannel: conn.controlChannel
          });
        }
      }
    }
  };

  const handleDataChannelChange = (channelId: string) => {
    if (channelSelector) {
      engine.setConnectionDataChannel(channelSelector.connectionId, channelId);
      setChannelSelector({
        ...channelSelector,
        selectedDataChannel: channelId
      });
    }
  };

  const handleControlChannelChange = (channelId: string) => {
    if (channelSelector) {
      engine.setConnectionControlChannel(channelSelector.connectionId, channelId);
      setChannelSelector({
        ...channelSelector,
        selectedControlChannel: channelId
      });
    }
  };

  const closeChannelSelector = () => {
    setChannelSelector(null);
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        style={{ display: 'block', cursor: getCursor() }}
      />

      {/* Channel Selector Popup */}
      {channelSelector && (
        <div
          style={{
            position: 'absolute',
            left: channelSelector.position.x - 100,
            top: channelSelector.position.y - 150,
            background: '#2a2a4e',
            border: '2px solid #a78bfa',
            borderRadius: '8px',
            padding: '12px',
            minWidth: '200px',
            zIndex: 1000,
            color: '#fff',
            fontFamily: 'monospace',
            fontSize: '12px'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
            <strong>Signal Configuration</strong>
            <button
              onClick={closeChannelSelector}
              style={{
                background: 'none',
                border: 'none',
                color: '#fff',
                cursor: 'pointer',
                fontSize: '14px'
              }}
            >
              ×
            </button>
          </div>

          {channelSelector.dataChannels.length > 0 && (
            <div style={{ marginBottom: '10px' }}>
              <label style={{ display: 'block', marginBottom: '4px', color: '#a78bfa' }}>
                Data Channel (Source):
              </label>
              <select
                value={channelSelector.selectedDataChannel || ''}
                onChange={(e) => handleDataChannelChange(e.target.value)}
                style={{
                  width: '100%',
                  padding: '6px',
                  background: '#1a1a2e',
                  color: '#fff',
                  border: '1px solid #444',
                  borderRadius: '4px'
                }}
              >
                <option value="">-- Select Channel --</option>
                {channelSelector.dataChannels.map(ch => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label} {ch.unit ? `(${ch.unit})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {channelSelector.controlChannels.length > 0 && (
            <div style={{ marginBottom: '10px' }}>
              <label style={{ display: 'block', marginBottom: '4px', color: '#facc15' }}>
                Control Channel (Target):
              </label>
              <select
                value={channelSelector.selectedControlChannel || ''}
                onChange={(e) => handleControlChannelChange(e.target.value)}
                style={{
                  width: '100%',
                  padding: '6px',
                  background: '#1a1a2e',
                  color: '#fff',
                  border: '1px solid #444',
                  borderRadius: '4px'
                }}
              >
                <option value="">-- Select Channel --</option>
                {channelSelector.controlChannels.map(ch => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ color: '#888', fontSize: '10px' }}>
            Double-click connection to configure
          </div>
        </div>
      )}
    </div>
  );
});

// Calculate port position.
// Signal ports: inputs on top edge, outputs on bottom edge (horizontal spread).
// Energy/resource ports: inputs on left edge, outputs on right edge (vertical spread).
function getPortPosition(
  nodePos: Vector2,
  portIndex: number,
  portDir: 'input' | 'output',
  totalPorts: number = 1,
  flowType: 'energy' | 'resource' | 'signal' = 'resource'
): Vector2 {
  const margin = 12;

  if (flowType === 'signal') {
    const y = portDir === 'input' ? nodePos.y : nodePos.y + NODE_SIZE;
    const availableWidth = NODE_SIZE - margin * 2;
    const x = totalPorts <= 1
      ? nodePos.x + NODE_SIZE / 2
      : nodePos.x + margin + portIndex * (availableWidth / (totalPorts - 1));
    return { x, y };
  } else {
    const x = portDir === 'input' ? nodePos.x : nodePos.x + NODE_SIZE;
    const availableHeight = NODE_SIZE - margin * 2;
    const y = totalPorts <= 1
      ? nodePos.y + NODE_SIZE / 2
      : nodePos.y + margin + portIndex * (availableHeight / (totalPorts - 1));
    return { x, y };
  }
}

// Helper to get port index and total within its group (signal vs energy/resource)
function getPortIndexAndCount(node: Node, portId: string): {
  index: number; total: number; dir: 'input' | 'output'; flowType: 'energy' | 'resource' | 'signal'
} {
  const ports = node.getPorts();
  const port = ports.find(p => p.id === portId);
  if (!port) return { index: 0, total: 1, dir: 'input', flowType: 'resource' };

  const isSignal = port.portType === 'signal';
  const group = ports.filter(p =>
    p.type === port.type &&
    (isSignal ? p.portType === 'signal' : p.portType !== 'signal')
  );
  return {
    index: group.findIndex(p => p.id === portId),
    total: group.length,
    dir: port.type,
    flowType: port.portType as 'energy' | 'resource' | 'signal'
  };
}

// Helper to get port position for a specific port by ID
function getPortPositionById(node: Node, portId: string): Vector2 {
  const { index, total, dir, flowType } = getPortIndexAndCount(node, portId);
  return getPortPosition(node.getPosition(), index, dir, total, flowType);
}

// Category color theme per node type
interface NodeTheme { bg: string; border: string; accent: string; }
function getNodeTheme(type: string): NodeTheme {
  // Power category
  if (['solar-panel','wind-turbine','battery','energy-switch','energy-router'].includes(type))
    return { bg: '#1a1300', border: '#b45309', accent: '#fbbf24' };
  // Resources category
  if (['ore-source','processor','storage'].includes(type))
    return { bg: '#1a0800', border: '#c2410c', accent: '#fb923c' };
  // Sensors category
  if (['fill-sensor','light-sensor','power-meter'].includes(type))
    return { bg: '#110d1f', border: '#6d28d9', accent: '#a78bfa' };
  // Displays category
  if (['gauge','indicator-light','digital-readout'].includes(type))
    return { bg: '#001515', border: '#0e7490', accent: '#22d3ee' };
  // Control category
  if (type === 'control-center')
    return { bg: '#0d0019', border: '#7e22ce', accent: '#c084fc' };
  // Default
  return { bg: '#1a1a2e', border: '#4a9eff', accent: '#ffffff' };
}

// Render individual node with ports
function renderNode(ctx: CanvasRenderingContext2D, node: Node, engine: GameEngine, isSelected: boolean = false): void {
  const pos = node.getPosition();
  const state = node.getState();
  const isPowered = engine.isNodePowered(node.getId());
  const isGenerator = node.getPowerConsumption() < 0;
  const theme = getNodeTheme(state.type);

  // Selection glow effect
  if (isSelected) {
    ctx.shadowColor = '#4a9eff';
    ctx.shadowBlur = 15;
    ctx.strokeStyle = '#4a9eff';
    ctx.lineWidth = 3;
    ctx.strokeRect(pos.x - 3, pos.y - 3, NODE_SIZE + 6, NODE_SIZE + 6);
    ctx.shadowBlur = 0;
  }

  // Node background
  ctx.fillStyle = state.enabled ? theme.bg : '#2a2a2a';

  // Border color based on power state
  if (isSelected) {
    ctx.strokeStyle = '#4a9eff'; // Blue when selected
  } else if (isGenerator) {
    ctx.strokeStyle = theme.border;
  } else if (isPowered) {
    ctx.strokeStyle = theme.border;
  } else {
    ctx.strokeStyle = '#ef4444'; // Red if unpowered
  }
  ctx.lineWidth = isSelected ? 3 : 2;

  ctx.fillRect(pos.x, pos.y, NODE_SIZE, NODE_SIZE);
  ctx.strokeRect(pos.x, pos.y, NODE_SIZE, NODE_SIZE);

  // Node type label at top
  ctx.fillStyle = theme.accent;
  ctx.font = '10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(state.type, pos.x + NODE_SIZE / 2, pos.y + 12);

  // Durability bar at very bottom
  const durability = node.getDurability();
  const durBarWidth = NODE_SIZE * (durability / 100);
  ctx.fillStyle = durability > 50 ? '#4ade80' : durability > 25 ? '#facc15' : '#ef4444';
  ctx.fillRect(pos.x, pos.y + NODE_SIZE - 4, durBarWidth, 4);

  // Power indicator (if applicable)
  if (state.type === 'solar-panel') {
    const output = state.data?.currentOutput || 0;
    const volts = state.data?.voltage || 12;
    const amps = state.data?.currentAmps || 0;
    const cx = pos.x + NODE_SIZE / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.accent;
    ctx.font = '9px monospace';
    ctx.fillText(`${volts}V  ${amps.toFixed(1)}A`, cx, pos.y + 28);
    ctx.font = '15px monospace';
    ctx.fillText(`${output.toFixed(0)}W`, cx, pos.y + 46);
  }

  // Wind turbine display
  if (state.type === 'wind-turbine') {
    const output = state.data?.currentOutput || 0;
    const volts = state.data?.voltage || 24;
    const amps = state.data?.currentAmps || 0;
    const windSpeed = state.data?.windSpeed || 0;
    const cx = pos.x + NODE_SIZE / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.accent;
    ctx.font = '9px monospace';
    ctx.fillText(`${volts}V  ${amps.toFixed(1)}A`, cx, pos.y + 28);
    ctx.font = '13px monospace';
    ctx.fillText(`${output.toFixed(0)}W`, cx, pos.y + 44);
    ctx.font = '9px monospace';
    ctx.fillStyle = '#888';
    ctx.fillText(`${windSpeed.toFixed(1)} m/s`, cx, pos.y + 57);
  }

  // Storage fill level display
  if (state.type === 'storage') {
    const fillLevel = (node as any).getFillLevel?.() || 0;
    const capacity = (node as any).getCapacity?.() || 1000;
    const resources = state.resources;

    // Fill bargraph inside node
    const barX = pos.x + 5;
    const barY = pos.y + NODE_SIZE - 22;
    const barW = NODE_SIZE - 10;
    const barHeight = 10;

    // Background
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(barX, barY, barW, barHeight);

    // Fill level
    const fillWidth = barW * (fillLevel / 100);
    ctx.fillStyle = '#4a9eff';
    ctx.fillRect(barX, barY, fillWidth, barHeight);

    // Border
    ctx.strokeStyle = '#666';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barHeight);

    // Capacity text inside node
    ctx.fillStyle = '#4a9eff';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${fillLevel.toFixed(0)}% (${capacity}kg)`, pos.x + NODE_SIZE / 2, pos.y + 26);

    // Show first resource content inside node
    ctx.font = '9px monospace';
    let yOff = 38;
    let count = 0;
    resources.forEach((amount: number, element: string) => {
      if (amount > 0.01 && count < 2) {
        ctx.fillStyle = '#8b8b8b';
        ctx.fillText(`${element}: ${amount.toFixed(1)}kg`, pos.x + NODE_SIZE / 2, pos.y + yOff);
        yOff += 11;
        count++;
      }
    });
  }

  // Ore source display
  if (state.type === 'ore-source') {
    const oreType = (node as any).getOreType?.() || 'ore';
    const rate = (node as any).getOutputRate?.() || 0;
    const stored = node.getTotalResources();
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f97316';
    ctx.fillText(oreType, pos.x + NODE_SIZE / 2, pos.y + 26);
    ctx.fillText(`${stored.toFixed(1)}kg`, pos.x + NODE_SIZE / 2, pos.y + 38);
    ctx.fillStyle = '#888';
    ctx.fillText(`${rate}kg/s`, pos.x + NODE_SIZE / 2, pos.y + 50);
  }

  // Battery display
  if (state.type === 'battery') {
    const chargePercent = state.data?.chargePercent || 0;
    const capacity = state.data?.capacity || 1000;
    const volts = state.data?.voltage || 48;
    const inputWatts = state.data?.inputWatts || 0;
    const outputWatts = state.data?.outputWatts || 0;
    const inputAmps = state.data?.inputAmps || 0;
    const outputAmps = state.data?.outputAmps || 0;
    const maxChargeRate = 500;
    const currentFlow = state.data?.currentFlow || 0;
    const cx = pos.x + NODE_SIZE / 2;

    // Charge % and capacity
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.accent;
    ctx.fillText(`${chargePercent.toFixed(0)}%  ${(capacity/1000).toFixed(1)}kWh`, cx, pos.y + 22);

    // Input row (green when charging)
    ctx.fillStyle = inputWatts > 0 ? '#4ade80' : '#444';
    ctx.fillText(`↑ ${inputWatts.toFixed(0)}W  ${inputAmps.toFixed(1)}A`, cx, pos.y + 34);

    // Output row (orange when discharging)
    ctx.fillStyle = outputWatts > 0 ? '#f97316' : '#444';
    ctx.fillText(`↓ ${outputWatts.toFixed(0)}W  ${outputAmps.toFixed(1)}A`, cx, pos.y + 46);

    // Voltage label
    ctx.fillStyle = '#555';
    ctx.fillText(`${volts}V bus`, cx, pos.y + 57);

    // Charge level bargraph
    const barX = pos.x + 5;
    const barY = pos.y + NODE_SIZE - 22;
    const barW = NODE_SIZE - 10;
    const barHeight = 8;

    ctx.fillStyle = '#111';
    ctx.fillRect(barX, barY, barW, barHeight);
    const fillWidth = barW * (chargePercent / 100);
    ctx.fillStyle = chargePercent > 50 ? '#4ade80' : chargePercent > 20 ? '#facc15' : '#ef4444';
    ctx.fillRect(barX, barY, fillWidth, barHeight);
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barHeight);

    // Flow rate bar (center-out, green=charging right, orange=discharging left)
    const rateBarY = pos.y + NODE_SIZE - 10;
    const rateBarH = 5;
    const halfW = barW / 2;
    ctx.fillStyle = '#111';
    ctx.fillRect(barX, rateBarY, barW, rateBarH);
    if (currentFlow !== 0) {
      const pct = Math.min(1, Math.abs(currentFlow) / maxChargeRate);
      const rw = halfW * pct;
      ctx.fillStyle = currentFlow > 0 ? '#4ade80' : '#f97316';
      if (currentFlow > 0) ctx.fillRect(cx, rateBarY, rw, rateBarH);
      else ctx.fillRect(cx - rw, rateBarY, rw, rateBarH);
    }
    ctx.strokeStyle = '#444';
    ctx.strokeRect(barX, rateBarY, barW, rateBarH);
    // Center tick
    ctx.beginPath();
    ctx.moveTo(cx, rateBarY);
    ctx.lineTo(cx, rateBarY + rateBarH);
    ctx.stroke();
  }

  // Processor display
  if (state.type === 'processor') {
    const tier = state.data?.tier || 'basic';
    const isProcessing = state.data?.isProcessing;
    const currentOre = state.data?.currentOre;
    const inputTotal = (node as any).getInputBufferTotal?.() || 0;
    const outputTotal = node.getTotalResources();
    const powerDraw = state.powerDraw || 0;
    const cx = pos.x + NODE_SIZE / 2;

    ctx.font = '9px monospace';
    ctx.textAlign = 'center';

    // Tier
    ctx.fillStyle = theme.accent;
    ctx.fillText(tier, cx, pos.y + 24);

    // Power draw
    ctx.fillStyle = isPowered ? '#facc15' : '#555';
    ctx.fillText(`${(powerDraw / 1000).toFixed(1)}kW`, cx, pos.y + 35);

    // Status
    ctx.fillStyle = isProcessing ? '#4ade80' : '#888';
    ctx.fillText(isProcessing ? currentOre : 'Idle', cx, pos.y + 47);

    // Input/output amounts
    ctx.fillStyle = '#888';
    ctx.font = '8px monospace';
    ctx.fillText(`In:${inputTotal.toFixed(0)}kg`, cx, pos.y + 58);
    ctx.fillText(`Out:${outputTotal.toFixed(0)}kg`, cx, pos.y + 68);
  }

  // Fill Sensor display
  if (state.type === 'fill-sensor') {
    const outputValue = state.data?.outputValue || 0;

    ctx.font = '16px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a78bfa';
    ctx.fillText(`${outputValue.toFixed(1)}%`, pos.x + NODE_SIZE / 2, pos.y + NODE_SIZE / 2 + 8);
  }

  // Light Sensor display
  if (state.type === 'light-sensor') {
    const outputValue = state.data?.outputValue || 0;

    // Draw sun/moon indicator inside node
    const iconX = pos.x + NODE_SIZE / 2;
    const iconY = pos.y + NODE_SIZE / 2;
    const brightness = outputValue / 100;

    ctx.fillStyle = `rgba(250, 204, 21, ${0.3 + brightness * 0.7})`;
    ctx.beginPath();
    ctx.arc(iconX, iconY, 15, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText(`${outputValue.toFixed(0)}%`, iconX, iconY + 4);
  }

  // Power Meter display
  if (state.type === 'power-meter') {
    const outputValue = state.data?.outputValue || 0;
    const mode = state.data?.measureMode || 'net';

    ctx.font = '14px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = outputValue >= 0 ? '#4ade80' : '#ef4444';
    ctx.fillText(`${outputValue.toFixed(0)}W`, pos.x + NODE_SIZE / 2, pos.y + NODE_SIZE / 2 + 4);
    ctx.font = '9px monospace';
    ctx.fillStyle = '#888';
    ctx.fillText(mode, pos.x + NODE_SIZE / 2, pos.y + NODE_SIZE / 2 + 16);
  }

  // Gauge display
  if (state.type === 'gauge') {
    const inputValue = state.data?.inputValue || 0;
    const normalized = Math.max(0, Math.min(1, inputValue / 100));

    // Draw gauge arc inside node
    const centerX = pos.x + NODE_SIZE / 2;
    const centerY = pos.y + NODE_SIZE / 2 + 5;
    const radius = 28;
    const startAngle = Math.PI * 0.75;
    const endAngle = Math.PI * 2.25;
    const valueAngle = startAngle + (endAngle - startAngle) * normalized;

    // Background arc
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, startAngle, endAngle);
    ctx.stroke();

    // Value arc
    let gaugeColor = '#4ade80';
    if (normalized > 0.75) gaugeColor = '#ef4444';
    else if (normalized > 0.5) gaugeColor = '#facc15';

    ctx.strokeStyle = gaugeColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, startAngle, valueAngle);
    ctx.stroke();

    // Needle
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(
      centerX + Math.cos(valueAngle) * (radius - 5),
      centerY + Math.sin(valueAngle) * (radius - 5)
    );
    ctx.stroke();

    // Value text inside gauge
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${inputValue.toFixed(1)}`, centerX, centerY + 4);
  }

  // Indicator Light display
  if (state.type === 'indicator-light') {
    const color = (node as any).getColor?.() || '#888888';

    // Draw light bulb inside node
    const centerX = pos.x + NODE_SIZE / 2;
    const centerY = pos.y + NODE_SIZE / 2;

    // Glow effect
    const gradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, 30);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    ctx.fillStyle = gradient;
    ctx.fillRect(pos.x + 5, pos.y + 15, NODE_SIZE - 10, NODE_SIZE - 25);

    // Light circle
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    const inputValue = state.data?.inputValue || 0;
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText(`${inputValue.toFixed(0)}`, centerX, centerY + 4);
  }

  // Digital Readout display
  if (state.type === 'digital-readout') {
    const formattedValue = (node as any).getFormattedValue?.() || '---';
    const units = state.data?.units || '';

    // Draw LCD-style background inside node
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(pos.x + 8, pos.y + 22, NODE_SIZE - 16, 35);

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    ctx.strokeRect(pos.x + 8, pos.y + 22, NODE_SIZE - 16, 35);

    // Display value
    ctx.font = '18px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#4ade80';
    ctx.fillText(`${formattedValue}${units}`, pos.x + NODE_SIZE / 2, pos.y + 47);
  }

  // Control Center display
  if (state.type === 'control-center') {
    const tier = state.data?.tier || 'basic';
    const usedCompute = state.data?.usedComputeUnits || 0;
    const maxCompute = state.data?.maxComputeUnits || 50;
    const blockCount = state.data?.blockCount || 0;
    const isRunning = state.data?.isRunning;
    const inputValues = state.data?.inputValues || [];
    const outputValues = state.data?.outputValues || [];

    // Tier and blocks
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a78bfa';
    ctx.fillText(`${tier.toUpperCase()}`, pos.x + NODE_SIZE / 2, pos.y + 26);

    ctx.fillStyle = isRunning ? '#4ade80' : '#888';
    ctx.fillText(`${blockCount} blk ${usedCompute}/${maxCompute}`, pos.x + NODE_SIZE / 2, pos.y + 38);

    // I/O summary
    ctx.fillStyle = '#60a5fa';
    ctx.font = '8px monospace';
    const inSummary = inputValues.slice(0, 4).map((v: number) => v.toFixed(0)).join(',');
    ctx.fillText(`I:[${inSummary}]`, pos.x + NODE_SIZE / 2, pos.y + 50);
    ctx.fillStyle = '#f97316';
    const outSummary = outputValues.slice(0, 4).map((v: number) => v.toFixed(0)).join(',');
    ctx.fillText(`O:[${outSummary}]`, pos.x + NODE_SIZE / 2, pos.y + 60);

    // Compute usage bar
    const barX = pos.x + 5;
    const barY = pos.y + NODE_SIZE - 18;
    const barW = NODE_SIZE - 10;
    const barHeight = 6;

    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(barX, barY, barW, barHeight);

    const usagePercent = usedCompute / maxCompute;
    const usageWidth = barW * usagePercent;
    ctx.fillStyle = usagePercent > 0.8 ? '#ef4444' : usagePercent > 0.5 ? '#facc15' : '#a78bfa';
    ctx.fillRect(barX, barY, usageWidth, barHeight);

    ctx.strokeStyle = '#666';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barHeight);
  }

  // Energy Switch display
  if (state.type === 'energy-switch') {
    const isClosed = state.data?.isClosed;
    const mode = state.data?.mode || 'auto';
    const cx = pos.x + NODE_SIZE / 2;
    const cy = pos.y + NODE_SIZE / 2 + 4;

    // Switch symbol
    ctx.strokeStyle = isClosed ? '#4ade80' : '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy);
    ctx.lineTo(cx - 8, cy);
    if (isClosed) {
      ctx.lineTo(cx + 8, cy);
    } else {
      ctx.lineTo(cx + 8, cy - 14);
    }
    ctx.moveTo(cx + 8, cy);
    ctx.lineTo(cx + 22, cy);
    ctx.stroke();

    // Dots at terminals
    ctx.fillStyle = isClosed ? '#4ade80' : '#ef4444';
    ctx.beginPath(); ctx.arc(cx - 8, cy, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 8, cy, 3, 0, Math.PI * 2); ctx.fill();

    // Status text
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = isClosed ? '#4ade80' : '#ef4444';
    ctx.fillText(isClosed ? 'CLOSED' : 'OPEN', cx, pos.y + 26);
    ctx.fillStyle = '#666';
    ctx.fillText(mode.toUpperCase(), cx, pos.y + NODE_SIZE - 8);
  }

  // Energy Router display
  if (state.type === 'energy-router') {
    const matrix: boolean[][] = state.data?.routingMatrix || [[true, false], [false, true]];
    const numIn = state.data?.numInputs || 2;
    const numOut = state.data?.numOutputs || 2;
    const cx = pos.x + NODE_SIZE / 2;

    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#facc15';
    ctx.fillText('ROUTER', cx, pos.y + 26);

    // Draw routing lines
    const midY = pos.y + NODE_SIZE / 2 + 4;
    const spread = 12;
    const inYs = Array.from({ length: numIn }, (_, i) => midY - (numIn - 1) * spread / 2 + i * spread);
    const outYs = Array.from({ length: numOut }, (_, i) => midY - (numOut - 1) * spread / 2 + i * spread);

    for (let i = 0; i < numIn; i++) {
      for (let j = 0; j < numOut; j++) {
        if (matrix[i]?.[j]) {
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(pos.x + 8, inYs[i]);
          ctx.bezierCurveTo(cx - 10, inYs[i], cx + 10, outYs[j], pos.x + NODE_SIZE - 8, outYs[j]);
          ctx.stroke();
        }
      }
    }
  }

  // Render ports
  const ports = node.getPorts();

  // Separate counters for signal (top/bottom) vs side (left/right) ports
  const sideInputs  = ports.filter(p => p.type === 'input'  && p.portType !== 'signal');
  const sideOutputs = ports.filter(p => p.type === 'output' && p.portType !== 'signal');
  const sigInputs   = ports.filter(p => p.type === 'input'  && p.portType === 'signal');
  const sigOutputs  = ports.filter(p => p.type === 'output' && p.portType === 'signal');

  let sideInIdx = 0, sideOutIdx = 0, sigInIdx = 0, sigOutIdx = 0;

  ports.forEach((port) => {
    const isSignal = port.portType === 'signal';
    const isInput  = port.type === 'input';
    let portIdx: number, totalForSide: number;

    if (isSignal) {
      portIdx      = isInput ? sigInIdx++    : sigOutIdx++;
      totalForSide = isInput ? sigInputs.length : sigOutputs.length;
    } else {
      portIdx      = isInput ? sideInIdx++   : sideOutIdx++;
      totalForSide = isInput ? sideInputs.length : sideOutputs.length;
    }

    const portPos = getPortPosition(pos, portIdx, port.type, totalForSide, port.portType as 'energy' | 'resource' | 'signal');

    // Port color based on port type (energy, resource, signal)
    let portColor: string;
    switch (port.portType) {
      case 'energy':
        portColor = '#facc15'; // Yellow for power
        break;
      case 'signal':
        portColor = '#a78bfa'; // Purple for logic/signal
        break;
      case 'resource':
      default:
        portColor = '#4a9eff'; // Blue for resources
        break;
    }

    // Port circle
    ctx.fillStyle = portColor;
    ctx.beginPath();
    ctx.arc(portPos.x, portPos.y, PORT_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Port border - different for input vs output
    ctx.strokeStyle = port.type === 'input' ? '#4ade80' : '#ffffff';
    ctx.lineWidth = port.type === 'input' ? 2 : 1;
    ctx.stroke();

    // Arrow indicator for input ports
    if (port.type === 'input') {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      if (port.portType === 'signal') {
        // Signal input: arrow points downward above port (top edge)
        ctx.moveTo(portPos.x - 4, portPos.y - 8);
        ctx.lineTo(portPos.x + 4, portPos.y - 8);
        ctx.lineTo(portPos.x, portPos.y - 2);
      } else {
        // Energy/resource input: arrow points rightward left of port (left edge)
        ctx.moveTo(portPos.x - 10, portPos.y - 3);
        ctx.lineTo(portPos.x - 5,  portPos.y);
        ctx.lineTo(portPos.x - 10, portPos.y + 3);
      }
      ctx.closePath();
      ctx.fill();
    }
  });
}

// Render connections between nodes
function renderConnections(ctx: CanvasRenderingContext2D, engine: GameEngine, selectedId: string | null): void {
  const connections = engine.getConnections();

  connections.forEach(conn => {
    const fromNode = engine.getNode(conn.fromNodeId);
    const toNode = engine.getNode(conn.toNodeId);

    if (!fromNode || !toNode) return;

    const start = getPortPositionById(fromNode, conn.fromPortId);
    const end = getPortPositionById(toNode, conn.toPortId);

    // Highlight selected connection
    const isSelected = conn.id === selectedId;

    // Different colors for different flow types
    let color: string;
    let lineWidth: number;
    let dashed = false;

    if (isSelected) {
      color = '#ef4444'; // Red when selected
      lineWidth = 5;
    } else {
      switch (conn.flowType) {
        case 'energy':
          color = '#facc15'; // Yellow for power
          lineWidth = 4;
          break;
        case 'signal':
          color = '#a78bfa'; // Purple for logic/signal
          lineWidth = 2;
          dashed = true;
          break;
        case 'resource':
        default:
          color = '#4a9eff'; // Blue for resources
          lineWidth = 3;
          break;
      }
    }

    const isSignalConn = conn.flowType === 'signal';
    drawBezierConnection(ctx, start, end, color, dashed, lineWidth, isSignalConn);
  });
}

// Render connection being dragged
function renderDraggingConnection(
  ctx: CanvasRenderingContext2D,
  drag: ConnectionDrag,
  engine: GameEngine
): void {
  const fromNode = engine.getNode(drag.fromNodeId);
  if (!fromNode) return;

  const fromPort = fromNode.getPorts().find(p => p.id === drag.fromPortId);
  const isSignal = fromPort?.portType === 'signal';
  const start = getPortPositionById(fromNode, drag.fromPortId);

  drawBezierConnection(ctx, start, drag.currentPos, '#facc15', true, 3, isSignal);
}

// Draw bezier curve connection.
// Signal connections curve vertically (top→bottom); energy/resource curve horizontally (left→right).
function drawBezierConnection(
  ctx: CanvasRenderingContext2D,
  start: Vector2,
  end: Vector2,
  color: string,
  dashed: boolean = false,
  lineWidth: number = 3,
  vertical: boolean = false
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([5, 5]);

  ctx.beginPath();
  ctx.moveTo(start.x, start.y);

  if (vertical) {
    const cd = Math.max(Math.abs(end.y - start.y) * 0.5, 50);
    ctx.bezierCurveTo(start.x, start.y + cd, end.x, end.y - cd, end.x, end.y);
  } else {
    const cd = Math.max(Math.abs(end.x - start.x) * 0.5, 40);
    ctx.bezierCurveTo(start.x + cd, start.y, end.x - cd, end.y, end.x, end.y);
  }

  ctx.stroke();
  if (dashed) ctx.setLineDash([]);
}

// Calculate point on bezier curve at parameter t (0-1)
function getBezierPoint(start: Vector2, end: Vector2, t: number, vertical: boolean = false): Vector2 {
  let cp1: Vector2, cp2: Vector2;
  if (vertical) {
    const cd = Math.max(Math.abs(end.y - start.y) * 0.5, 50);
    cp1 = { x: start.x, y: start.y + cd };
    cp2 = { x: end.x,   y: end.y - cd };
  } else {
    const cd = Math.max(Math.abs(end.x - start.x) * 0.5, 40);
    cp1 = { x: start.x + cd, y: start.y };
    cp2 = { x: end.x - cd,   y: end.y };
  }

  // Cubic bezier formula
  const mt = 1 - t;
  const mt2 = mt * mt;
  const mt3 = mt2 * mt;
  const t2 = t * t;
  const t3 = t2 * t;

  return {
    x: mt3 * start.x + 3 * mt2 * t * cp1.x + 3 * mt * t2 * cp2.x + t3 * end.x,
    y: mt3 * start.y + 3 * mt2 * t * cp1.y + 3 * mt * t2 * cp2.y + t3 * end.y
  };
}

