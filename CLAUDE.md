# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**SystemsGame** is a node-based resource optimization and automation game. Players build and wire together nodes (generators, processors, sensors, control systems) to gather resources, manage energy, and ultimately construct a space station to launch into orbit.

**Core Philosophy:**
- Optimization over grinding - resources are plentiful but require smart engineering
- Automation as progression - "dumb" machines encourage players to build control systems
- Multiple solutions - no single correct approach to challenges
- Educational - uses real elements, SI units, and realistic engineering concepts
- Meaningful but not punishing - inefficiency hurts but is always recoverable

## Game Design

### Core Mechanics

**Node-Based System:**
- Free-form canvas where players place and wire nodes together
- Resources flow automatically through connections (no logistics management)
- Nodes include: generators, processors, storage, sensors, control centers
- Visual representation of resource/energy flow

**Resource System:**
- Based on real periodic table elements (Fe, Al, Si, Cu, O, H, C, etc.)
- Measured in metric units (g, kg, liters)
- Ore processing produces multiple outputs (e.g., Bauxite → Al + Ga + O)
- Storage is cheap and plentiful (not a constraint)

**Energy Management:**
- Uses SI units (Volts, Amps, Watts)
- Multiple generator types:
  - Solar: Free but day/night cycle dependent
  - Wind: Free but weather-dependent
  - Fuel: Reliable but consumes resources
  - Fusion: Late-game, powerful, stable
- Battery storage (measured in kWh)
- Power consumption must be balanced with generation

**Environmental Dynamics:**
- Day/night cycle (affects solar generation)
- Weather system (affects wind, solar efficiency)
- Random events (resource fluctuations, equipment challenges)

**Control Center & Automation:**
- Centralized Control Center (CC) node for automation logic
- Has limited processing power (compute units) that can be expanded
- Visual block programming interface (drag-and-drop logic blocks)
- Receives inputs from sensors via wires
- Sends outputs to control other nodes via wires
- Processing power can be expanded with Compute Modules

**Sensors:**
- Cheap, affordable nodes that provide data
- Types: Fill Sensor, Light Sensor, Power Meter, Flow Meter, Temperature, Pressure
- Encourage extensive instrumentation without resource grinding

**Maintenance System:**
- Machines degrade over time (durability 0-100%)
- Degradation accelerated by:
  - Running with empty inputs (2× faster)
  - Running with blocked outputs (2.5× faster)
  - Running under low power (2× faster)
  - Effects stack multiplicatively
- Degraded machines have reduced efficiency
- Maintenance costs resources but fully restores durability
- Can be automated in late-game

**"Dumb" Machines:**
- By default, machines lack intelligence
- Will run even when inputs are empty or outputs are full
- Wastes power and accelerates maintenance degradation
- Encourages players to build automation systems
- Not punishing (no explosions or permanent damage), just inefficient

### Progression System

**Scenario-Based Progression:**
1. Power Basics → Stable 24hr power system
2. Element Extraction → Extract Fe, Si, Al, O from ores
3. Basic Manufacturing → Produce steel, glass, components
4. Life Support System → O₂/H₂O recycling
5. Advanced Power → Fusion reactor
6. Module Construction → Build space station modules
7. Multi-Module Assembly → Habitat, Science, Docking modules
8. Launch to Orbit → **Victory + Sandbox Mode unlocked**

Each scenario unlocks key technologies for the next.

**Tech Tree:**
- Unlocks new node types, not just "better versions"
- Good toolkit available from start (avoid tedious early game)
- Advanced unlocks add new capabilities (loops, functions, specialized processors)

### Node Types Reference

**Generators:**
- Solar Panel: 12V, 8A = 96W (daylight only)
- Wind Turbine: 24V, 5-20A = 120-480W (variable)
- Fuel Cell: 48V, 25A = 1.2kW (consumes H₂)
- Battery Bank: 48V, 200Ah = 9.6kWh storage
- Fusion Reactor: 480V, 500A = 240kW (late-game)

**Processors:**
- Basic Processor: Extracts primary element (~70% efficiency)
- Advanced Processor: Primary + major byproducts (~85% efficiency)
- Industrial Processor: All elements including traces (~95% efficiency)
- Throughput: 10-50kg ore/min depending on type
- Power consumption: 1-5kW depending on type

**Storage:**
- Basic Storage: 1,000kg capacity, 10kg Fe + 2kg Al cost
- Advanced Silo: 10,000kg capacity
- Specialized Tanks: For gases/liquids (O₂, H₂, H₂O)

**Sensors (all very cheap - 0.5-2kg materials):**
- Fill Sensor: Outputs fill % (0-100)
- Light Sensor: Outputs brightness (0.0-1.0)
- Power Meter: Outputs watts
- Flow Meter: Outputs kg/min
- Temperature Sensor: Outputs °C or K
- Pressure Sensor: Outputs kPa

**UI Widgets**
- Handy meters, readouts, etc. that can be attched to outputs to show states easily
- Simple push buttions, dials to control simple things
- To do simple things, test, easy to replace with automation later
  

**Control Centers:**
- Basic CC: 50 base compute units, 16 I/O ports, 4 expansion slots
- Advanced CC: 200 base units, 32 I/O, 8 slots, unlocks variables/loops
- Industrial CC: 500 base units, 64 I/O, 16 slots, unlocks functions
- Compute Module: +100 units per module (cheap: 5kg Si, 3kg Cu, 1kg electronics)

**Ore Nodes:**
- Bauxite: 52% Al, 0.01% Ga, 48% O
- Hematite: 70% Fe, 30% O
- Chalcopyrite: 34% Cu, 30% Fe, 35% S
- Silica Sand: 47% Si, 53% O
- Limestone: 40% Ca, 12% C, 48% O
- Uraninite: 88% U, 10% Pb, 2% trace (late-game)

### Visual Block Programming

**Control Center Interface:**
When double-clicking a Control Center, opens editor with:
- Left: Input ports (from connected sensors/nodes)
- Center: Logic canvas (drag/drop/wire blocks)
- Right: Output ports (to control other nodes)
- Bottom: Block palette organized by category

**Block Categories & Compute Costs:**
- Logic (IF/THEN, AND/OR): 3-5 units
- Comparison (>, <, ==): 2-3 units
- Math (+, -, ×, ÷): 2 units
- Variables: 3-4 units
- Loops (advanced): 10-15 units
- Functions (expert): 20+ units

**Visual Design:**
- Color-coded blocks (inputs=blue, logic=yellow, math=green, outputs=orange)
- Live value display during test runs
- Wire connections show data flow
- Snap-to-grid or free-form placement

## Technical Architecture

### Recommended Tech Stack

**Language:** TypeScript (type safety critical for complex node systems)

**Rendering:**
- HTML5 Canvas for main game canvas
- PixiJS or Konva.js for optimized rendering (optional)
- React or vanilla JS for UI overlays

**State Management:**
- Node graph data structure (nodes, connections, resources)
- Real-time simulation loop for resource flow
- Event system for node updates

**Scripting:**
- Sandboxed JavaScript subset OR custom DSL for programmable nodes
- Visual block system compiles to executable logic
- Safe execution with timeouts and memory limits

### Core Systems to Implement

**1. Node System:**
- Base Node class with inputs/outputs
- Node types (Generator, Processor, Storage, Sensor, ControlCenter)
- Node state (durability, enabled, resources, power)
- Update loop for each node type
- Each node will have an ID, feature may be used with script later

**2. Connection/Wiring System:**
- Bezier curves or straight lines for wire rendering
- Connection validation (compatible port types)
- Resource flow calculation along connections
- Visual flow indicators (particles, animation)

**3. Resource Simulation:**
- Tick-based or continuous simulation
- Resource routing through network
- Power grid calculation (generation vs consumption)
- Storage management

**4. Time & Environment:**
- Day/night cycle (affects solar)
- Weather system (affects wind, solar efficiency)
- Random event generator
- Time acceleration/pause controls

**5. Control Center Logic:**
- Visual block editor UI
- Block placement and wiring
- Compile blocks to executable logic
- Execution engine with compute cost tracking
- Sandboxed execution environment

**6. Maintenance & Degradation:**
- Durability tracking per node
- Degradation rate calculation based on conditions
- Maintenance action system
- Visual indicators for degraded nodes

**7. Save/Load System:**
- Serialize node graph to JSON
- Save player progress, unlocks, resources
- Autosave functionality

**8. UI/UX:**
- Canvas pan/zoom controls
- Node placement and selection
- Context menus for node actions
- Info panels showing node details
- Static Resource/power monitoring displays
- Tutorial system, eventually, must be able to skip
- Import/Export block logic, in part or whole

**9. Scenario/Progression System:**
- Goal/objective tracking
- Tech tree unlock logic
- Scenario loading and configuration
- Victory conditions

### Project Structure (Suggested)

```
src/
├── core/
│   ├── Node.ts              # Base node class
│   ├── Connection.ts        # Wire connections
│   ├── ResourceFlow.ts      # Resource routing logic
│   ├── PowerGrid.ts         # Power calculation
│   └── Simulation.ts        # Main game loop
├── nodes/
│   ├── Generator.ts         # Power generation nodes
│   ├── Processor.ts         # Ore processing nodes
│   ├── Storage.ts           # Storage nodes
│   ├── Sensor.ts            # Sensor nodes
│   └── ControlCenter.ts     # CC with logic execution
├── systems/
│   ├── TimeSystem.ts        # Day/night, weather
│   ├── MaintenanceSystem.ts # Degradation tracking
│   └── EventSystem.ts       # Random events
├── ui/
│   ├── Canvas.ts            # Main canvas rendering
│   ├── NodeEditor.ts        # Node configuration UI
│   ├── BlockEditor.ts       # Visual programming UI
│   └── HUD.ts               # Info displays
├── data/
│   ├── elements.ts          # Element definitions
│   ├── recipes.ts           # Ore processing recipes
│   ├── nodeTypes.ts         # Node specifications
│   └── scenarios.ts         # Scenario definitions
├── logic/
│   ├── Block.ts             # Logic block types
│   ├── BlockExecutor.ts     # Execute block logic
│   └── BlockCompiler.ts     # Compile blocks to functions
└── utils/
    ├── save.ts              # Save/load functionality
    └── math.ts              # Helper functions
```

## Development Guidelines

### Key Implementation Priorities

1. **Start Simple:**
   - Basic node placement and wiring first
   - Simple resource flow (single element type)
   - Manual controls before automation

2. **Iterate on Core Loop:**
   - Get placement → wiring → resource flow working smoothly
   - Add power system once basic flow works
   - Add time/environment after power is stable

3. **Build Control Center Last:**
   - Most complex system
   - Requires other systems working first
   - Start with simple IF/THEN, add complexity gradually

4. **Test Constantly:**
   - Frequent playtesting of core mechanics
   - Balance resource costs (should feel affordable)
   - Tune degradation rates (meaningful but not punishing)
  
5. **Extensable**
   - Built so that new resources/nodes/scinarios can be added easily

### Design Principles to Maintain

- **No Grinding:** If something feels tedious, automate it or make it cheaper
- **Multiple Solutions:** Every challenge should have 2-3 valid approaches
- **Clear Feedback:** Players should immediately see consequences of their choices
- **Recoverable Mistakes:** No permanent failures, everything can be fixed
- **Progressive Complexity:** Each scenario introduces one new concept

### Performance Considerations

- **Node count:** Expect 100-500 nodes in late-game
- **Simulation:** May need to optimize update loop (spatial partitioning, delta updates)
- **Rendering:** Use object pooling, dirty flags, viewport culling
- **Save files:** Compress if needed, but prioritize readability for debugging

## Testing Scenarios

### Manual Testing Checklist

**Basic Functionality:**
- [ ] Place nodes on canvas
- [ ] Wire nodes together
- [ ] Resources flow through connections
- [ ] Power generation and consumption
- [ ] Storage fills and empties
- [ ] Time advances (day/night)

**Automation:**
- [ ] Sensors read values correctly
- [ ] CC receives input values
- [ ] Block logic executes correctly
- [ ] CC outputs control nodes
- [ ] Compute units enforced

**Maintenance:**
- [ ] Nodes degrade over time
- [ ] Empty running accelerates degradation
- [ ] Degraded nodes have reduced output
- [ ] Maintenance restores durability

**Progression:**
- [ ] Scenario objectives track correctly
- [ ] Tech unlocks work
- [ ] Scenario completion advances to next
- [ ] Sandbox mode not locked, but perhaps some minor awards if main line completed

## Future Considerations

**Potential Features (Post-MVP):**
- Multiplayer/co-op (shared factory building)
- Workshop/mod support (custom scenarios, nodes)
- Challenge mode (efficiency competitions)
- Visual scripting export (share automation logic)

**Accessibility:**
- Colorblind modes for wire/resource colors
- Text scaling options
- Keyboard-only controls
- Screen reader support for node properties

## Notes for AI Assistants

When working on this project:
- Prioritize game feel and player experience over realism
- Keep the "meaningful but not punishing" philosophy in all systems
- When adding complexity, ensure it adds interesting decisions, not busywork
- Test balance frequently - resources should feel abundant, not scarce
- The visual block programming is a core feature - invest time in good UX
- Code should be modular (easy to add new node types, block types, scenarios)
