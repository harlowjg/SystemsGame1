// Properties Panel - Resizable window for viewing/editing node properties

import React, { useState, useRef, useEffect } from 'react';
import { GameEngine } from '../core/GameEngine';
import { Node, DataChannel, ControlChannel } from '../core/Node';

interface PropertiesPanelProps {
  engine: GameEngine;
  selectedNodeId: string | null;
  onClose: () => void;
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  engine,
  selectedNodeId,
  onClose
}) => {
  const [width, setWidth] = useState(300);
  const [height, setHeight] = useState(400);
  const [position, setPosition] = useState({ x: 20, y: 100 });
  const [isResizing, setIsResizing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [activeTab, setActiveTab] = useState<'properties' | 'data' | 'debug'>('properties');
  const panelRef = useRef<HTMLDivElement>(null);

  const selectedNode = selectedNodeId ? engine.getNode(selectedNodeId) : null;

  // Handle resize
  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
  };

  // Handle drag
  const handleDragStart = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).classList.contains('panel-header')) {
      setIsDragging(true);
      setDragOffset({
        x: e.clientX - position.x,
        y: e.clientY - position.y
      });
    }
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const newWidth = Math.max(250, e.clientX - position.x);
        const newHeight = Math.max(200, e.clientY - position.y);
        setWidth(newWidth);
        setHeight(newHeight);
      }
      if (isDragging) {
        setPosition({
          x: e.clientX - dragOffset.x,
          y: e.clientY - dragOffset.y
        });
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      setIsDragging(false);
    };

    if (isResizing || isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, isDragging, position, dragOffset]);

  if (!selectedNode) {
    return (
      <div
        ref={panelRef}
        style={{
          position: 'fixed',
          left: position.x,
          top: position.y,
          width,
          height,
          background: '#1a1a2e',
          border: '2px solid #444',
          borderRadius: '8px',
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'monospace',
          fontSize: '12px',
          color: '#fff',
          zIndex: 1000,
          userSelect: 'none'
        }}
      >
        <div
          className="panel-header"
          onMouseDown={handleDragStart}
          style={{
            padding: '8px 12px',
            background: '#2a2a4e',
            borderRadius: '6px 6px 0 0',
            cursor: 'move',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <span>Properties</span>
          <button onClick={onClose} style={closeButtonStyle}>×</button>
        </div>
        <div style={{ padding: '20px', color: '#888', textAlign: 'center' }}>
          Select a node to view properties
        </div>
        <ResizeHandle onMouseDown={handleResizeStart} />
      </div>
    );
  }

  const state = selectedNode.getState();
  const dataChannels = selectedNode.getDataChannels();
  const controlChannels = selectedNode.getControlChannels();
  return (
    <div
      ref={panelRef}
      style={{
        position: 'fixed',
        left: position.x,
        top: position.y,
        width,
        height,
        background: '#1a1a2e',
        border: '2px solid #4a9eff',
        borderRadius: '8px',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#fff',
        zIndex: 1000,
        userSelect: 'none'
      }}
    >
      {/* Header */}
      <div
        className="panel-header"
        onMouseDown={handleDragStart}
        style={{
          padding: '8px 12px',
          background: '#2a2a4e',
          borderRadius: '6px 6px 0 0',
          cursor: 'move',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}
      >
        <span style={{ fontWeight: 'bold' }}>{state.type}</span>
        <button onClick={onClose} style={closeButtonStyle}>×</button>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #444' }}>
        <TabButton
          active={activeTab === 'properties'}
          onClick={() => setActiveTab('properties')}
        >
          Properties
        </TabButton>
        <TabButton
          active={activeTab === 'data'}
          onClick={() => setActiveTab('data')}
        >
          Data
        </TabButton>
        <TabButton
          active={activeTab === 'debug'}
          onClick={() => setActiveTab('debug')}
        >
          Debug
        </TabButton>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '10px' }}>
        {activeTab === 'properties' && (
          <PropertiesTab
            node={selectedNode}
            state={state}
            controlChannels={controlChannels}
          />
        )}
        {activeTab === 'data' && (
          <DataTab node={selectedNode} dataChannels={dataChannels} />
        )}
        {activeTab === 'debug' && (
          <DebugTab node={selectedNode} state={state} />
        )}
      </div>

      {/* Resize Handle */}
      <ResizeHandle onMouseDown={handleResizeStart} />
    </div>
  );
};

// Tab Button Component
const TabButton: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  color?: string;
}> = ({ active, onClick, children, color = '#4a9eff' }) => (
  <button
    onClick={onClick}
    style={{
      flex: 1,
      padding: '8px',
      background: active ? '#2a2a4e' : 'transparent',
      border: 'none',
      color: active ? color : '#888',
      cursor: 'pointer',
      fontSize: '11px'
    }}
  >
    {children}
  </button>
);

// Resize Handle Component
const ResizeHandle: React.FC<{ onMouseDown: (e: React.MouseEvent) => void }> = ({
  onMouseDown
}) => (
  <div
    onMouseDown={onMouseDown}
    style={{
      position: 'absolute',
      right: 0,
      bottom: 0,
      width: '15px',
      height: '15px',
      cursor: 'se-resize',
      background: 'linear-gradient(135deg, transparent 50%, #444 50%)'
    }}
  />
);

// Properties Tab
const PropertiesTab: React.FC<{
  node: Node;
  state: any;
  controlChannels: ControlChannel[];
}> = ({ node, state, controlChannels }) => {
  const [, setTick] = useState(0);

  // Live refresh for nodes with interactive controls
  useEffect(() => {
    if (state.type !== 'energy-switch' && state.type !== 'energy-router') return;
    const id = setInterval(() => setTick(t => t + 1), 150);
    return () => clearInterval(id);
  }, [state.type]);

  // Read live data directly from node for switch/router
  const liveData = node.getState().data;

  return (
    <div>
      <PropertyRow label="ID" value={state.id} />
      <PropertyRow label="Type" value={state.type} />
      <PropertyRow label="Position" value={`${state.position.x.toFixed(0)}, ${state.position.y.toFixed(0)}`} />
      <PropertyRow label="Enabled" value={state.enabled ? 'Yes' : 'No'} />
      <PropertyRow label="Durability" value={`${state.durability.toFixed(1)}%`} />
      <PropertyRow label="Power Draw" value={`${state.powerDraw}W`} />

      {controlChannels.length > 0 && (
        <>
          <div style={{ marginTop: '15px', marginBottom: '8px', color: '#facc15', fontWeight: 'bold' }}>
            Controls
          </div>
          {controlChannels.map(ch => (
            <ControlRow key={ch.id} channel={ch} node={node} />
          ))}
        </>
      )}

      {/* Energy Switch Controls */}
      {state.type === 'energy-switch' && (
        <>
          <div style={{ marginTop: '15px', marginBottom: '6px', color: '#facc15', fontWeight: 'bold' }}>
            Switch Mode
          </div>
          <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
            {(['auto', 'on', 'off'] as const).map(m => (
              <button
                key={m}
                onClick={() => { (node as any).setMode(m); }}
                style={{
                  flex: 1, padding: '5px 4px',
                  background: liveData?.mode === m ? '#facc15' : '#2a2a4e',
                  color: liveData?.mode === m ? '#000' : '#fff',
                  border: '1px solid #444', borderRadius: '3px',
                  cursor: 'pointer', fontSize: '10px', fontWeight: 'bold'
                }}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
          <PropertyRow
            label="State"
            value={liveData?.isClosed ? '● CLOSED' : '○ OPEN'}
          />
          <PropertyRow label="Signal" value={(liveData?.signalValue ?? 0).toFixed(2)} />
        </>
      )}

      {/* Energy Router Controls */}
      {state.type === 'energy-router' && (
        <>
          <div style={{ marginTop: '15px', marginBottom: '6px', color: '#facc15', fontWeight: 'bold' }}>
            Routing Matrix
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
            <thead>
              <tr>
                <td style={{ padding: '3px' }} />
                {Array.from({ length: liveData?.numOutputs || 2 }, (_, j) => (
                  <td key={j} style={{ color: '#f97316', textAlign: 'center', padding: '3px' }}>Out {j}</td>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: liveData?.numInputs || 2 }, (_, i) => (
                <tr key={i}>
                  <td style={{ color: '#60a5fa', padding: '3px' }}>In {i}</td>
                  {Array.from({ length: liveData?.numOutputs || 2 }, (_, j) => (
                    <td key={j} style={{ textAlign: 'center', padding: '3px' }}>
                      <input
                        type="checkbox"
                        checked={liveData?.routingMatrix?.[i]?.[j] ?? false}
                        onChange={(e) => {
                          (node as any).setRouting(i, j, e.target.checked);
                          setTick(t => t + 1);
                        }}
                        style={{ cursor: 'pointer', width: '16px', height: '16px' }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {state.data && Object.keys(state.data).length > 0 && (
        <>
          <div style={{ marginTop: '15px', marginBottom: '8px', color: '#a78bfa', fontWeight: 'bold' }}>
            State Data
          </div>
          {Object.entries(state.data).map(([key, value]) => (
            <PropertyRow
              key={key}
              label={key}
              value={typeof value === 'object' ? JSON.stringify(value) : String(value)}
            />
          ))}
        </>
      )}
    </div>
  );
};

// Control Row with input
const ControlRow: React.FC<{ channel: ControlChannel; node: Node }> = ({ channel, node }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (channel.type === 'boolean') {
      node.setControlValue(channel.id, e.target.checked);
    } else {
      node.setControlValue(channel.id, parseFloat(e.target.value) || 0);
    }
  };

  if (channel.type === 'boolean') {
    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
        <span style={{ color: '#aaa' }}>{channel.label}</span>
        <input
          type="checkbox"
          checked={node.isEnabled()}
          onChange={handleChange}
          style={{ cursor: 'pointer' }}
        />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', alignItems: 'center' }}>
      <span style={{ color: '#aaa' }}>{channel.label}</span>
      <input
        type="number"
        min={channel.min}
        max={channel.max}
        defaultValue={channel.default as number || 0}
        onChange={handleChange}
        style={{
          width: '60px',
          padding: '2px 4px',
          background: '#2a2a4e',
          border: '1px solid #444',
          color: '#fff',
          borderRadius: '3px'
        }}
      />
    </div>
  );
};

// Data Tab
const DataTab: React.FC<{ node: Node; dataChannels: DataChannel[] }> = ({
  node,
  dataChannels
}) => {
  // Force re-render periodically to show live data
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 100);
    return () => clearInterval(interval);
  }, []);

  if (dataChannels.length === 0) {
    return <div style={{ color: '#888' }}>No data channels available</div>;
  }

  return (
    <div>
      <div style={{ marginBottom: '8px', color: '#4ade80', fontWeight: 'bold' }}>
        Data Channels (Live)
      </div>
      {dataChannels.map(ch => (
        <div
          key={ch.id}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            padding: '6px 8px',
            background: '#2a2a4e',
            marginBottom: '4px',
            borderRadius: '4px'
          }}
        >
          <span style={{ color: '#aaa' }}>{ch.label}</span>
          <span style={{ color: '#4ade80' }}>
            {node.getDataValue(ch.id).toFixed(2)} {ch.unit}
          </span>
        </div>
      ))}
    </div>
  );
};

// Debug Tab
const DebugTab: React.FC<{ node: Node; state: any }> = ({ node, state }) => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 250);
    return () => clearInterval(interval);
  }, []);

  const ports = node.getPorts();
  const resources = state.resources;

  return (
    <div>
      <div style={{ marginBottom: '8px', color: '#ef4444', fontWeight: 'bold' }}>
        Debug Info
      </div>

      <div style={{ marginBottom: '10px' }}>
        <div style={{ color: '#888', marginBottom: '4px' }}>Ports ({ports.length}):</div>
        {ports.map((port, i) => (
          <div key={port.id} style={{ fontSize: '10px', color: '#666', paddingLeft: '8px' }}>
            [{i}] {port.type} / {port.portType}
          </div>
        ))}
      </div>

      <div style={{ marginBottom: '10px' }}>
        <div style={{ color: '#888', marginBottom: '4px' }}>Resources:</div>
        {resources.size > 0 ? (
          Array.from(resources.entries() as IterableIterator<[string, number]>).map(([element, amount]) => (
            <div key={element} style={{ fontSize: '10px', color: '#666', paddingLeft: '8px' }}>
              {element}: {amount.toFixed(4)} kg
            </div>
          ))
        ) : (
          <div style={{ fontSize: '10px', color: '#666', paddingLeft: '8px' }}>None</div>
        )}
      </div>

      <div style={{ marginBottom: '10px' }}>
        <div style={{ color: '#888', marginBottom: '4px' }}>Power Consumption:</div>
        <div style={{ fontSize: '10px', color: '#666', paddingLeft: '8px' }}>
          {node.getPowerConsumption().toFixed(2)} W
        </div>
      </div>

      <div>
        <div style={{ color: '#888', marginBottom: '4px' }}>Raw State:</div>
        <pre
          style={{
            fontSize: '9px',
            color: '#666',
            background: '#0a0a15',
            padding: '8px',
            borderRadius: '4px',
            overflow: 'auto',
            maxHeight: '150px'
          }}
        >
          {JSON.stringify(state.data, null, 2)}
        </pre>
      </div>
    </div>
  );
};

// Property Row Component
const PropertyRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', gap: '8px' }}>
    <span style={{ color: '#888', flexShrink: 0 }}>{label}</span>
    <span style={{ color: '#fff', fontVariantNumeric: 'tabular-nums', textAlign: 'right', minWidth: '80px' }}>{value}</span>
  </div>
);

const closeButtonStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#fff',
  cursor: 'pointer',
  fontSize: '16px',
  padding: '0 4px'
};
