import { useState, useEffect, useRef } from 'react';
import { GameEngine, SerializedGameState } from './core/GameEngine';
import { SolarPanel } from './nodes/SolarPanel';
import { WindTurbine } from './nodes/WindTurbine';
import { Storage } from './nodes/Storage';
import { OreSource } from './nodes/OreSource';
import { Battery } from './nodes/Battery';
import { Processor } from './nodes/Processor';
import { FillSensor, LightSensor, PowerMeter } from './nodes/Sensor';
import { Gauge, IndicatorLight, DigitalReadout } from './nodes/Display';
import { ControlCenter, BlockFactory } from './nodes/ControlCenter';
import { EnergySwitch } from './nodes/EnergySwitch';
import { EnergyRouter } from './nodes/EnergyRouter';
import { GameCanvas, GameCanvasHandle } from './ui/GameCanvas';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { ControlCenterEditor } from './ui/ControlCenterEditor';
import './App.css';

interface GameStats {
  day: number;
  hour: number;
  minute: number;
  solarEfficiency: number;
  windSpeed: number;
  generation: number;
  consumption: number;
  available: number;
}

function App() {
  const [engine] = useState(() => new GameEngine());
  const [nodeCount, setNodeCount] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showProperties, setShowProperties] = useState(true);
  const [controllerEditorNodeId, setControllerEditorNodeId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [timeScale, setTimeScale] = useState(1);
  const [stats, setStats] = useState<GameStats>({
    day: 1, hour: 6, minute: 0,
    solarEfficiency: 0, windSpeed: 0,
    generation: 0, consumption: 0, available: 0
  });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<GameCanvasHandle>(null);

  // Initialize with some test nodes
  useEffect(() => {
    const solar1 = new SolarPanel('solar-1', { x: 100, y: 100 });
    engine.addNode(solar1);
    const storage1 = new Storage('storage-1', { x: 300, y: 100 });
    engine.addNode(storage1);
    const solar2 = new SolarPanel('solar-2', { x: 100, y: 250 });
    engine.addNode(solar2);
    setNodeCount(3);
  }, [engine]);

  // Stats update loop
  useEffect(() => {
    const interval = setInterval(() => {
      const time = engine.getTime();
      const weather = engine.getWeather();
      const power = engine.getPowerStats();
      setStats({
        day: time.day,
        hour: time.hour,
        minute: Math.floor(time.minute),
        solarEfficiency: weather.solarEfficiency,
        windSpeed: weather.windSpeed,
        generation: power.generation,
        consumption: power.consumption,
        available: power.available
      });
    }, 200);
    return () => clearInterval(interval);
  }, [engine]);

  const spawnPos = () => canvasRef.current?.getViewCenter() ?? { x: 300, y: 300 };

  const handleNodeSelect = (nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (nodeId) {
      const node = engine.getNode(nodeId);
      if (node?.getState().type === 'control-center') {
        setControllerEditorNodeId(nodeId);
      }
    }
  };

  const handlePause = () => {
    engine.togglePause();
    setIsPaused(engine.getIsPaused());
  };

  const handleSetSpeed = (speed: number) => {
    engine.setTimeScale(speed);
    setTimeScale(speed);
    if (engine.getIsPaused()) {
      engine.resume();
      setIsPaused(false);
    }
  };

  // --- Node adders ---
  const addSolarPanel = () => {
    const solar = new SolarPanel(`solar-${Date.now()}`, spawnPos());
    engine.addNode(solar);
    setNodeCount(n => n + 1);
  };
  const addWindTurbine = () => {
    const wind = new WindTurbine(`wind-${Date.now()}`, spawnPos());
    engine.addNode(wind);
    setNodeCount(n => n + 1);
  };
  const addEnergySwitch = () => {
    const sw = new EnergySwitch(`switch-${Date.now()}`, spawnPos());
    engine.addNode(sw);
    setNodeCount(n => n + 1);
  };
  const addEnergyRouter = () => {
    const router = new EnergyRouter(`router-${Date.now()}`, spawnPos());
    engine.addNode(router);
    setNodeCount(n => n + 1);
  };
  const addBattery = () => {
    const battery = new Battery(`battery-${Date.now()}`, spawnPos());
    engine.addNode(battery);
    setNodeCount(n => n + 1);
  };
  const addOreSource = () => {
    const ore = new OreSource(`ore-${Date.now()}`, spawnPos(), 'hematite', 5);
    engine.addNode(ore);
    setNodeCount(n => n + 1);
  };
  const addProcessor = () => {
    const processor = new Processor(`processor-${Date.now()}`, spawnPos(), 'basic');
    engine.addNode(processor);
    setNodeCount(n => n + 1);
  };
  const addStorage = () => {
    const storage = new Storage(`storage-${Date.now()}`, spawnPos());
    engine.addNode(storage);
    setNodeCount(n => n + 1);
  };
  const addFillSensor = () => {
    const sensor = new FillSensor(`fill-sensor-${Date.now()}`, spawnPos());
    engine.addNode(sensor);
    setNodeCount(n => n + 1);
  };
  const addLightSensor = () => {
    const sensor = new LightSensor(`light-sensor-${Date.now()}`, spawnPos());
    engine.addNode(sensor);
    setNodeCount(n => n + 1);
  };
  const addPowerMeter = () => {
    const sensor = new PowerMeter(`power-meter-${Date.now()}`, spawnPos(), 'net');
    engine.addNode(sensor);
    setNodeCount(n => n + 1);
  };
  const addGauge = () => {
    const display = new Gauge(`gauge-${Date.now()}`, spawnPos(), 'Value');
    engine.addNode(display);
    setNodeCount(n => n + 1);
  };
  const addIndicatorLight = () => {
    const display = new IndicatorLight(`indicator-${Date.now()}`, spawnPos(), [
      { value: 0, color: '#888888' },
      { value: 25, color: '#ef4444' },
      { value: 50, color: '#facc15' },
      { value: 75, color: '#4ade80' }
    ]);
    engine.addNode(display);
    setNodeCount(n => n + 1);
  };
  const addDigitalReadout = () => {
    const display = new DigitalReadout(`readout-${Date.now()}`, spawnPos(), '', '%', 1);
    engine.addNode(display);
    setNodeCount(n => n + 1);
  };
  const addControlCenter = () => {
    const controller = new ControlCenter(`controller-${Date.now()}`, spawnPos(), 'basic');
    controller.addBlock(BlockFactory.input('in0', 0));
    controller.addBlock(BlockFactory.threshold('thresh', 50, 'in0'));
    controller.addBlock(BlockFactory.output('out0', 0, 'thresh'));
    engine.addNode(controller);
    setNodeCount(n => n + 1);
  };

  // --- File ops ---
  const handleExport = () => {
    const state = engine.exportState();
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `systems-game-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = event.target?.result as string;
        const state = JSON.parse(json) as SerializedGameState;
        engine.importState(state);
        setNodeCount(engine.getAllNodes().length);
        setSelectedNodeId(null);
      } catch (err) {
        console.error('Failed to import:', err);
        alert('Failed to import file. Invalid format.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClear = () => {
    if (confirm('Clear all nodes and connections?')) {
      engine.clearAll();
      setNodeCount(0);
      setSelectedNodeId(null);
    }
  };

  const pad = (n: number) => String(n).padStart(2, '0');
  const timeStr = `Day ${stats.day}  ${pad(stats.hour)}:${pad(stats.minute)}`;

  return (
    <div className="app">
      {/* Top bar */}
      <div className="topbar">
        <span className="topbar-title">Systems Game</span>

        <div className="topbar-stats">
          <span className="stat-item">{timeStr}</span>
          <span className="stat-divider">|</span>
          <span className="stat-item">☀ {(stats.solarEfficiency * 100).toFixed(0)}%</span>
          <span className="stat-item">💨 {stats.windSpeed.toFixed(1)} m/s</span>
          <span className="stat-divider">|</span>
          <span className="stat-item stat-green">↑ {stats.generation.toFixed(0)}W</span>
          <span className="stat-item stat-red">↓ {stats.consumption.toFixed(0)}W</span>
          <span className={`stat-item ${stats.available >= 0 ? 'stat-green' : 'stat-red'}`}>
            ={stats.available.toFixed(0)}W
          </span>
          <span className="stat-divider">|</span>
          <span className="stat-item stat-dim">Nodes: {nodeCount}</span>
        </div>

        <div className="topbar-actions">
          <button
            className={`btn ${isPaused ? 'btn-green' : 'btn-active'}`}
            onClick={handlePause}
            title={isPaused ? 'Resume' : 'Pause'}
          >
            {isPaused ? '▶ Resume' : '⏸ Pause'}
          </button>
          {([0.5, 1, 5, 20] as const).map(s => (
            <button
              key={s}
              className={`btn ${timeScale === s && !isPaused ? 'btn-active' : ''}`}
              onClick={() => handleSetSpeed(s)}
            >
              {s}×
            </button>
          ))}
          <span className="stat-divider">|</span>
          <button className="btn btn-green" onClick={handleExport}>Export</button>
          <button className="btn btn-blue" onClick={() => fileInputRef.current?.click()}>Import</button>
          <button className="btn btn-red" onClick={handleClear}>Clear</button>
          <button
            className={`btn ${showProperties ? 'btn-active' : ''}`}
            onClick={() => setShowProperties(!showProperties)}
          >
            Properties
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImport}
            style={{ display: 'none' }}
          />
        </div>
      </div>

      {/* Workspace */}
      <div className="workspace">
        {/* Left sidebar */}
        <div className="sidebar">
          <div className="sidebar-category">
            <div className="sidebar-label">Power</div>
            <button className="sidebar-btn sidebar-btn-power" onClick={addSolarPanel}>Solar Panel</button>
            <button className="sidebar-btn sidebar-btn-power" onClick={addWindTurbine}>Wind Turbine</button>
            <button className="sidebar-btn sidebar-btn-power" onClick={addBattery}>Battery</button>
            <button className="sidebar-btn sidebar-btn-power" onClick={addEnergySwitch}>Switch</button>
            <button className="sidebar-btn sidebar-btn-power" onClick={addEnergyRouter}>Router</button>
          </div>

          <div className="sidebar-category">
            <div className="sidebar-label">Resources</div>
            <button className="sidebar-btn sidebar-btn-resource" onClick={addOreSource}>Ore Source</button>
            <button className="sidebar-btn sidebar-btn-resource" onClick={addProcessor}>Processor</button>
            <button className="sidebar-btn sidebar-btn-resource" onClick={addStorage}>Storage</button>
          </div>

          <div className="sidebar-category">
            <div className="sidebar-label">Sensors</div>
            <button className="sidebar-btn sidebar-btn-sensor" onClick={addFillSensor}>Fill Sensor</button>
            <button className="sidebar-btn sidebar-btn-sensor" onClick={addLightSensor}>Light Sensor</button>
            <button className="sidebar-btn sidebar-btn-sensor" onClick={addPowerMeter}>Power Meter</button>
          </div>

          <div className="sidebar-category">
            <div className="sidebar-label">Displays</div>
            <button className="sidebar-btn sidebar-btn-display" onClick={addGauge}>Gauge</button>
            <button className="sidebar-btn sidebar-btn-display" onClick={addIndicatorLight}>Indicator</button>
            <button className="sidebar-btn sidebar-btn-display" onClick={addDigitalReadout}>Readout</button>
          </div>

          <div className="sidebar-category">
            <div className="sidebar-label">Control</div>
            <button className="sidebar-btn sidebar-btn-control" onClick={addControlCenter}>Controller</button>
          </div>

          <div className="sidebar-hint">
            <p>Scroll: zoom</p>
            <p>Middle drag: pan</p>
            <p>Del: remove</p>
          </div>
        </div>

        {/* Canvas area */}
        <div className="canvas-container">
          <GameCanvas
            ref={canvasRef}
            engine={engine}
            selectedNodeId={selectedNodeId}
            onNodeSelect={handleNodeSelect}
          />
        </div>
      </div>

      {/* Properties Panel */}
      {showProperties && (
        <PropertiesPanel
          engine={engine}
          selectedNodeId={selectedNodeId}
          onClose={() => setShowProperties(false)}
        />
      )}

      {/* Controller Editor */}
      {controllerEditorNodeId && (
        <ControlCenterEditor
          engine={engine}
          nodeId={controllerEditorNodeId}
          onClose={() => setControllerEditorNodeId(null)}
        />
      )}
    </div>
  );
}

export default App;
