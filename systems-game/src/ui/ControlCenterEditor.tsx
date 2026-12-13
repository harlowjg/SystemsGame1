// ControlCenterEditor - Standalone floating draggable/resizable window for editing ControlCenter logic blocks

import React, { useState, useEffect, useRef } from 'react';
import { ControlCenter, LogicBlock, BlockType, BlockFactory } from '../nodes/ControlCenter';

export interface ControlCenterEditorProps {
  engine: any;
  nodeId: string;
  onClose: () => void;
}

// ── helpers ──────────────────────────────────────────────────────────────────

const getBlockColor = (type: BlockType): string => {
  switch (type) {
    case 'input': return '#60a5fa';
    case 'output': return '#f97316';
    case 'constant': return '#a78bfa';
    case 'compare':
    case 'threshold': return '#facc15';
    case 'math':
    case 'clamp':
    case 'map': return '#4ade80';
    case 'logic':
    case 'condition': return '#f472b6';
    default: return '#888';
  }
};

const formatBlockParams = (block: LogicBlock): string => {
  const p = block.params;
  switch (block.type) {
    case 'input': return `port[${p.portIndex}]`;
    case 'output': return `port[${p.portIndex}] <- ${block.inputConnections[0] || '?'}`;
    case 'constant': return `= ${p.value}`;
    case 'threshold': return `>= ${p.threshold}`;
    case 'compare': return `${p.operator} ${p.value ?? ''}`;
    case 'math': return `${p.operator} ${p.value ?? ''}`;
    case 'clamp': return `[${p.min}, ${p.max}]`;
    case 'condition': return `? ${p.thenValue} : ${p.elseValue}`;
    case 'map': return `[${p.inMin}-${p.inMax}] -> [${p.outMin}-${p.outMax}]`;
    default: return JSON.stringify(p);
  }
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '4px 6px', background: '#1a1a2e',
  border: '1px solid #444', color: '#fff', borderRadius: '3px', fontSize: '11px'
};

const selectStyle: React.CSSProperties = {
  width: '100%', padding: '4px 6px', background: '#1a1a2e',
  border: '1px solid #444', color: '#fff', borderRadius: '3px', fontSize: '11px'
};

const closeButtonStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#fff',
  cursor: 'pointer',
  fontSize: '16px',
  padding: '0 4px'
};

// ── Resize Handle ─────────────────────────────────────────────────────────────

const ResizeHandle: React.FC<{ onMouseDown: (e: React.MouseEvent) => void }> = ({ onMouseDown }) => (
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

// ── ProgramTab ────────────────────────────────────────────────────────────────

const ProgramTab: React.FC<{ controller: ControlCenter }> = ({ controller }) => {
  const [, setTick] = useState(0);
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [blockType, setBlockType] = useState<BlockType>('constant');
  const [blockParams, setBlockParams] = useState<Record<string, any>>({});

  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 100);
    return () => clearInterval(interval);
  }, []);

  const blocks = controller.getBlocks();
  const usedCompute = controller.getUsedComputeUnits();
  const maxCompute = controller.getMaxComputeUnits();
  const computePercent = (usedCompute / maxCompute) * 100;

  const inputValues = controller.getInputValues();
  const outputValues = controller.getOutputValues();

  // Start editing an existing block
  const startEdit = (block: LogicBlock) => {
    setEditingBlockId(block.id);
    setBlockType(block.type);
    setBlockParams({
      ...block.params,
      inputBlockId: block.inputConnections[0] || '',
      conditionBlockId: block.inputConnections[0] || ''
    });
    setShowBlockForm(true);
  };

  // Cancel editing/adding
  const cancelForm = () => {
    setShowBlockForm(false);
    setEditingBlockId(null);
    setBlockParams({});
  };

  // Create a block from current form state
  const createBlockFromForm = (id: string): LogicBlock | null => {
    switch (blockType) {
      case 'input':
        return BlockFactory.input(id, blockParams.portIndex ?? 0);
      case 'output':
        return BlockFactory.output(id, blockParams.portIndex ?? 0, blockParams.inputBlockId || '');
      case 'constant':
        return BlockFactory.constant(id, blockParams.value ?? 0);
      case 'threshold':
        return BlockFactory.threshold(id, blockParams.threshold ?? 50, blockParams.inputBlockId || '');
      case 'compare':
        return BlockFactory.compare(id, blockParams.operator || '>', blockParams.inputBlockId || '', blockParams.value);
      case 'math':
        return BlockFactory.math(id, blockParams.operator || '+', blockParams.inputBlockId || '', blockParams.value);
      case 'clamp':
        return BlockFactory.clamp(id, blockParams.min ?? 0, blockParams.max ?? 100, blockParams.inputBlockId || '');
      case 'condition':
        return BlockFactory.condition(id, blockParams.conditionBlockId || '', blockParams.thenValue ?? 1, blockParams.elseValue ?? 0);
      case 'map':
        return BlockFactory.map(id, blockParams.inMin ?? 0, blockParams.inMax ?? 100, blockParams.outMin ?? 0, blockParams.outMax ?? 100, blockParams.inputBlockId || '');
      default:
        return null;
    }
  };

  // Handle add or update
  const handleSubmit = () => {
    if (editingBlockId) {
      // Update existing block
      const block = createBlockFromForm(editingBlockId);
      if (block) {
        const success = controller.updateBlock(editingBlockId, block);
        if (success) {
          cancelForm();
        }
      }
    } else {
      // Add new block
      const id = `block-${Date.now()}`;
      const block = createBlockFromForm(id);
      if (block) {
        const success = controller.addBlock(block);
        if (success) {
          cancelForm();
        }
      }
    }
  };

  return (
    <div>
      {/* Compute Usage */}
      <div style={{ marginBottom: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
          <span style={{ color: '#a78bfa', fontWeight: 'bold' }}>Compute</span>
          <span style={{ color: '#aaa' }}>{usedCompute} / {maxCompute}</span>
        </div>
        <div style={{ height: '8px', background: '#1a1a2e', borderRadius: '4px', overflow: 'hidden' }}>
          <div
            style={{
              width: `${computePercent}%`,
              height: '100%',
              background: computePercent > 90 ? '#ef4444' : computePercent > 70 ? '#facc15' : '#4ade80',
              transition: 'width 0.2s'
            }}
          />
        </div>
      </div>

      {/* I/O Values */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '12px' }}>
        <div style={{ flex: 1 }}>
          <div style={{ color: '#60a5fa', fontSize: '10px', marginBottom: '4px' }}>Inputs</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
            {inputValues.slice(0, 4).map((val, i) => (
              <div key={i} style={{
                background: '#2a2a4e',
                padding: '2px 4px',
                borderRadius: '2px',
                fontSize: '9px',
                color: val !== 0 ? '#60a5fa' : '#666'
              }}>
                {i}: {val.toFixed(1)}
              </div>
            ))}
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ color: '#f97316', fontSize: '10px', marginBottom: '4px' }}>Outputs</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
            {outputValues.slice(0, 4).map((val, i) => (
              <div key={i} style={{
                background: '#2a2a4e',
                padding: '2px 4px',
                borderRadius: '2px',
                fontSize: '9px',
                color: val !== 0 ? '#f97316' : '#666'
              }}>
                {i}: {val.toFixed(1)}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Blocks List */}
      <div style={{ marginBottom: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ color: '#a78bfa', fontWeight: 'bold' }}>Logic Blocks ({blocks.length})</span>
          <button
            onClick={() => {
              if (showBlockForm) {
                cancelForm();
              } else {
                setShowBlockForm(true);
                setEditingBlockId(null);
                setBlockType('constant');
                setBlockParams({});
              }
            }}
            style={{
              background: showBlockForm ? '#ef4444' : '#4ade80',
              border: 'none',
              color: '#fff',
              padding: '2px 8px',
              borderRadius: '3px',
              cursor: 'pointer',
              fontSize: '10px'
            }}
          >
            {showBlockForm ? 'Cancel' : '+ Add'}
          </button>
        </div>

        {/* Block Form (Add/Edit) */}
        {showBlockForm && (
          <div style={{
            background: editingBlockId ? '#2a3a4e' : '#2a2a4e',
            padding: '8px',
            borderRadius: '4px',
            marginBottom: '8px',
            border: editingBlockId ? '1px solid #60a5fa' : 'none'
          }}>
            <div style={{ marginBottom: '6px', color: editingBlockId ? '#60a5fa' : '#4ade80', fontSize: '10px', fontWeight: 'bold' }}>
              {editingBlockId ? 'Edit Block' : 'Add New Block'}
            </div>
            <div style={{ marginBottom: '6px' }}>
              <label style={{ color: '#aaa', fontSize: '10px' }}>Block Type</label>
              <select
                value={blockType}
                onChange={(e) => {
                  setBlockType(e.target.value as BlockType);
                  setBlockParams({});
                }}
                style={selectStyle}
                disabled={!!editingBlockId}
              >
                <option value="input">Input (read port)</option>
                <option value="output">Output (write port)</option>
                <option value="constant">Constant</option>
                <option value="threshold">Threshold</option>
                <option value="compare">Compare</option>
                <option value="math">Math</option>
                <option value="clamp">Clamp</option>
                <option value="condition">Condition</option>
                <option value="map">Map Range</option>
              </select>
            </div>

            {/* Dynamic params based on type */}
            {(blockType === 'input' || blockType === 'output') && (
              <div style={{ marginBottom: '6px' }}>
                <label style={{ color: '#aaa', fontSize: '10px' }}>Port Index</label>
                <input
                  type="number"
                  min={0}
                  max={controller.getNumInputPorts() - 1}
                  value={blockParams.portIndex || 0}
                  onChange={(e) => setBlockParams({ ...blockParams, portIndex: parseInt(e.target.value) })}
                  style={inputStyle}
                />
              </div>
            )}

            {blockType === 'constant' && (
              <div style={{ marginBottom: '6px' }}>
                <label style={{ color: '#aaa', fontSize: '10px' }}>Value</label>
                <input
                  type="number"
                  value={blockParams.value || 0}
                  onChange={(e) => setBlockParams({ ...blockParams, value: parseFloat(e.target.value) })}
                  style={inputStyle}
                />
              </div>
            )}

            {blockType === 'threshold' && (
              <>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Threshold</label>
                  <input
                    type="number"
                    value={blockParams.threshold || 50}
                    onChange={(e) => setBlockParams({ ...blockParams, threshold: parseFloat(e.target.value) })}
                    style={inputStyle}
                  />
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Input Block ID</label>
                  <select
                    value={blockParams.inputBlockId || ''}
                    onChange={(e) => setBlockParams({ ...blockParams, inputBlockId: e.target.value })}
                    style={selectStyle}
                  >
                    <option value="">-- Select --</option>
                    {blocks.map(b => (
                      <option key={b.id} value={b.id}>{b.id} ({b.type})</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {(blockType === 'compare' || blockType === 'math') && (
              <>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Operator</label>
                  <select
                    value={blockParams.operator || (blockType === 'compare' ? '>' : '+')}
                    onChange={(e) => setBlockParams({ ...blockParams, operator: e.target.value })}
                    style={selectStyle}
                  >
                    {blockType === 'compare' ? (
                      <>
                        <option value=">">Greater than (&gt;)</option>
                        <option value="<">Less than (&lt;)</option>
                        <option value=">=">Greater or equal (&gt;=)</option>
                        <option value="<=">Less or equal (&lt;=)</option>
                        <option value="==">Equal (==)</option>
                        <option value="!=">Not equal (!=)</option>
                      </>
                    ) : (
                      <>
                        <option value="+">Add (+)</option>
                        <option value="-">Subtract (-)</option>
                        <option value="*">Multiply (*)</option>
                        <option value="/">Divide (/)</option>
                        <option value="%">Modulo (%)</option>
                        <option value="min">Min</option>
                        <option value="max">Max</option>
                        <option value="abs">Abs</option>
                      </>
                    )}
                  </select>
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Value</label>
                  <input
                    type="number"
                    value={blockParams.value ?? 0}
                    onChange={(e) => setBlockParams({ ...blockParams, value: parseFloat(e.target.value) })}
                    style={inputStyle}
                  />
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Input Block ID</label>
                  <select
                    value={blockParams.inputBlockId || ''}
                    onChange={(e) => setBlockParams({ ...blockParams, inputBlockId: e.target.value })}
                    style={selectStyle}
                  >
                    <option value="">-- Select --</option>
                    {blocks.map(b => (
                      <option key={b.id} value={b.id}>{b.id} ({b.type})</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {blockType === 'output' && (
              <div style={{ marginBottom: '6px' }}>
                <label style={{ color: '#aaa', fontSize: '10px' }}>Input Block ID</label>
                <select
                  value={blockParams.inputBlockId || ''}
                  onChange={(e) => setBlockParams({ ...blockParams, inputBlockId: e.target.value })}
                  style={selectStyle}
                >
                  <option value="">-- Select --</option>
                  {blocks.map(b => (
                    <option key={b.id} value={b.id}>{b.id} ({b.type})</option>
                  ))}
                </select>
              </div>
            )}

            {blockType === 'clamp' && (
              <>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Min</label>
                  <input
                    type="number"
                    value={blockParams.min || 0}
                    onChange={(e) => setBlockParams({ ...blockParams, min: parseFloat(e.target.value) })}
                    style={inputStyle}
                  />
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Max</label>
                  <input
                    type="number"
                    value={blockParams.max || 100}
                    onChange={(e) => setBlockParams({ ...blockParams, max: parseFloat(e.target.value) })}
                    style={inputStyle}
                  />
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Input Block ID</label>
                  <select
                    value={blockParams.inputBlockId || ''}
                    onChange={(e) => setBlockParams({ ...blockParams, inputBlockId: e.target.value })}
                    style={selectStyle}
                  >
                    <option value="">-- Select --</option>
                    {blocks.map(b => (
                      <option key={b.id} value={b.id}>{b.id} ({b.type})</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {blockType === 'condition' && (
              <>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Condition Block ID</label>
                  <select
                    value={blockParams.conditionBlockId || ''}
                    onChange={(e) => setBlockParams({ ...blockParams, conditionBlockId: e.target.value })}
                    style={selectStyle}
                  >
                    <option value="">-- Select --</option>
                    {blocks.map(b => (
                      <option key={b.id} value={b.id}>{b.id} ({b.type})</option>
                    ))}
                  </select>
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Then Value</label>
                  <input
                    type="number"
                    value={blockParams.thenValue || 1}
                    onChange={(e) => setBlockParams({ ...blockParams, thenValue: parseFloat(e.target.value) })}
                    style={inputStyle}
                  />
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Else Value</label>
                  <input
                    type="number"
                    value={blockParams.elseValue || 0}
                    onChange={(e) => setBlockParams({ ...blockParams, elseValue: parseFloat(e.target.value) })}
                    style={inputStyle}
                  />
                </div>
              </>
            )}

            {blockType === 'map' && (
              <>
                <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ color: '#aaa', fontSize: '10px' }}>In Min</label>
                    <input
                      type="number"
                      value={blockParams.inMin || 0}
                      onChange={(e) => setBlockParams({ ...blockParams, inMin: parseFloat(e.target.value) })}
                      style={inputStyle}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{ color: '#aaa', fontSize: '10px' }}>In Max</label>
                    <input
                      type="number"
                      value={blockParams.inMax || 100}
                      onChange={(e) => setBlockParams({ ...blockParams, inMax: parseFloat(e.target.value) })}
                      style={inputStyle}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ color: '#aaa', fontSize: '10px' }}>Out Min</label>
                    <input
                      type="number"
                      value={blockParams.outMin || 0}
                      onChange={(e) => setBlockParams({ ...blockParams, outMin: parseFloat(e.target.value) })}
                      style={inputStyle}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{ color: '#aaa', fontSize: '10px' }}>Out Max</label>
                    <input
                      type="number"
                      value={blockParams.outMax || 100}
                      onChange={(e) => setBlockParams({ ...blockParams, outMax: parseFloat(e.target.value) })}
                      style={inputStyle}
                    />
                  </div>
                </div>
                <div style={{ marginBottom: '6px' }}>
                  <label style={{ color: '#aaa', fontSize: '10px' }}>Input Block ID</label>
                  <select
                    value={blockParams.inputBlockId || ''}
                    onChange={(e) => setBlockParams({ ...blockParams, inputBlockId: e.target.value })}
                    style={selectStyle}
                  >
                    <option value="">-- Select --</option>
                    {blocks.map(b => (
                      <option key={b.id} value={b.id}>{b.id} ({b.type})</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <button
              onClick={handleSubmit}
              style={{
                width: '100%',
                background: editingBlockId ? '#60a5fa' : '#4ade80',
                border: 'none',
                color: editingBlockId ? '#fff' : '#000',
                padding: '6px',
                borderRadius: '3px',
                cursor: 'pointer',
                fontWeight: 'bold',
                marginTop: '4px'
              }}
            >
              {editingBlockId ? 'Update Block' : 'Add Block'}
            </button>
          </div>
        )}

        {/* Block List */}
        <div style={{ maxHeight: '200px', overflow: 'auto' }}>
          {blocks.length === 0 ? (
            <div style={{ color: '#666', fontSize: '11px', textAlign: 'center', padding: '10px' }}>
              No blocks - add some to program the controller
            </div>
          ) : (
            blocks.map((block, index) => (
              <div
                key={block.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 8px',
                  background: editingBlockId === block.id ? '#3a4a5e' : '#2a2a4e',
                  marginBottom: '3px',
                  borderRadius: '4px',
                  borderLeft: `3px solid ${getBlockColor(block.type)}`
                }}
              >
                <span style={{ color: '#666', fontSize: '9px', width: '16px' }}>{index + 1}</span>
                <span style={{ color: getBlockColor(block.type), fontWeight: 'bold', fontSize: '10px' }}>
                  {block.type.toUpperCase()}
                </span>
                <span style={{ color: '#aaa', fontSize: '10px', flex: 1 }}>
                  {formatBlockParams(block)}
                </span>
                <span style={{ color: '#666', fontSize: '9px' }}>{block.computeCost}cu</span>
                <button
                  onClick={() => startEdit(block)}
                  style={{
                    background: '#60a5fa',
                    border: 'none',
                    color: '#fff',
                    width: '16px',
                    height: '16px',
                    borderRadius: '2px',
                    cursor: 'pointer',
                    fontSize: '9px',
                    lineHeight: '12px'
                  }}
                  title="Edit block"
                >
                  ✎
                </button>
                <button
                  onClick={() => controller.removeBlock(block.id)}
                  style={{
                    background: '#ef4444',
                    border: 'none',
                    color: '#fff',
                    width: '16px',
                    height: '16px',
                    borderRadius: '2px',
                    cursor: 'pointer',
                    fontSize: '10px',
                    lineHeight: '12px'
                  }}
                  title="Delete block"
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Clear All */}
      {blocks.length > 0 && (
        <button
          onClick={() => controller.clearBlocks()}
          style={{
            width: '100%',
            background: '#ef4444',
            border: 'none',
            color: '#fff',
            padding: '6px',
            borderRadius: '3px',
            cursor: 'pointer',
            fontSize: '11px',
            marginTop: '8px'
          }}
        >
          Clear All Blocks
        </button>
      )}
    </div>
  );
};

// ── ControlCenterEditor ───────────────────────────────────────────────────────

export const ControlCenterEditor: React.FC<ControlCenterEditorProps> = ({
  engine,
  nodeId,
  onClose
}) => {
  const [width, setWidth] = useState(500);
  const [height, setHeight] = useState(520);
  const [position, setPosition] = useState({ x: 400, y: 80 });
  const [isResizing, setIsResizing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const panelRef = useRef<HTMLDivElement>(null);

  const node = engine.getNode(nodeId);
  const controller = node instanceof ControlCenter ? (node as ControlCenter) : null;

  // Handle resize
  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
  };

  // Handle drag - only when clicking directly on the header element
  const handleDragStart = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).classList.contains('cc-editor-header')) {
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
        const newWidth = Math.max(350, e.clientX - position.x);
        const newHeight = Math.max(300, e.clientY - position.y);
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

  if (!controller) {
    return null;
  }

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
        border: '2px solid #a78bfa',
        borderRadius: '8px',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#fff',
        zIndex: 1001,
        userSelect: 'none'
      }}
    >
      {/* Header */}
      <div
        className="cc-editor-header"
        onMouseDown={handleDragStart}
        style={{
          padding: '8px 12px',
          background: '#2a2a4e',
          borderRadius: '6px 6px 0 0',
          cursor: 'move',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid #a78bfa'
        }}
      >
        <span style={{ fontWeight: 'bold', color: '#a78bfa', pointerEvents: 'none' }}>
          ⚙ Controller: {nodeId}
        </span>
        <button onClick={onClose} style={closeButtonStyle}>×</button>
      </div>

      {/* Scrollable Body */}
      <div style={{ flex: 1, overflow: 'auto', padding: '10px' }}>
        <ProgramTab controller={controller} />
      </div>

      {/* Resize Handle */}
      <ResizeHandle onMouseDown={handleResizeStart} />
    </div>
  );
};
