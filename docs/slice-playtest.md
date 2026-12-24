# Slice playtest (spec section 8)

Run on 2026-12-23 against branch `v3-slice`, packaged with `npm run dist:dir`
(unpacked app in `C:/Users/wolrah/dev-cache/systemsgame-v3-dist/win-unpacked`).
"Verified" means checked by a test or by running the packaged app with the
reference line (`engine-rs/cli/scripts/slice-line.json`). "For the owner" means
it needs hands on the mouse and has not been played by a person yet.

| # | Acceptance item | Status | Evidence |
|---|---|---|---|
| 1 | Day/night drives solar; battery carries the night; a brownout slows all machines together and recovers | Verified (engine), for the owner (feel) | `core/tests/power.rs` (brownout ratio shared by the net, battery discharge cap), `time.rs` (sun 06–18). CLI 24 h: battery min 38.5 %, line never stops. Packaged app at 08:11 showed the 12 V net at 43 % power while the sun rose |
| 2 | Live kg/min on the smelter pipe | Verified | Packaged app screenshot: pipe labels "9.95 kg/min", "4.87 kg/min"; `flow.rs` rates |
| 3 | One-drag belt; items travel, back up, glow; press shows blocked | Verified (engine and reducer), for the owner (drag) | `interact.test.ts` (port-to-port drag sends one `connect`), `items.rs` (spacing, back-up, `blocked`), screenshot shows items on the press→assembler belt |
| 4 | hold_full on the press stops the waste; the assembler's controller makes the press follow its pull | Verified (engine) | `control.rs` (hold_full, neighbour pull with one-tick lag); screenshot shows the press HELD at 3 W |
| 5 | Repair uses 5 kg Fe | Verified (engine), for the owner (button) | `machine.rs` repair test; NodePanel Repair button sends `repair` (`panels.test.tsx` covers knob and speed sends) |
| 6 | CLI stats for the same layout match the HUD totals | Verified | HUD 80 frames at Day 1 08:11; `systems-cli run slice-line.json --hours 2.18` → 81. The difference is the up-to-100 ms frame lag at 20× (2 game minutes) |

## Open for the owner

- Balance: the O tank fills in about 8 game hours and then blocks the smelter, so the
  reference line vents O. Is venting the intended answer, or should O have a use (or a
  bigger tank)?
- Wear is 0.5 %/game hour (2 % broke machines inside 30 h). The goal is 800 frames, which
  the reference line reaches around hour 21.
- Hands-on: drag a belt, clip a controller, press Repair, Save/Load, kill the engine
  process and press Restart (the autosave is reloaded).

## Balance pass

Run on 2026-12-24 against branch `v3-balance`, packaged with `npm run dist:dir`. The
unpacked app holds `resources/engine/systems-engine.exe` and
`resources/scripts/slice-line.json` (the reference line, used by New > Reference line).

| Item | Status | Evidence |
|---|---|---|
| Cables banded by voltage (48 V red ×1, 24 V green ×2, 12 V blue ×3 on yellow), port rings, banded drag line, pipes tinted by material | Verified | `style.test.ts`; packaged-app screenshot with the reference line |
| Bottom status bar, monospaced, fixed decimals, "—" for missing values | Verified | `panels.test.tsx` (steady width, no nets, no frame); screenshot |
| Bus bars, one cable per cable port, old multi-cable saves still run | Verified | `core/tests/layout.rs`; CLI 24 h numbers unchanged after the rewire (912 frames) |
| History and Stats panel (power per net, battery, frames, frames per hour, machine utilisation, table) | Verified | `core/tests/history.rs`, `stats.test.tsx`; screenshot with `SG_STATS=1` |
| Balance file: tune / tune-dump / reset, CLI `--tune`, saved with the world | Verified (engine, app logic) | `core/tests/tuning.rs`, `engine/tests/protocol.rs`, `cli/tests/golden.rs`, `balance.test.ts` |
| New menu: Slice, Reference line, Sandbox | Verified (logic), for the owner (menu) | `balance.test.ts`, `panels.test.tsx` |
| Wrong drags explained by the engine's reason | Verified (reducer) | `interact.test.ts` |

For the owner:

- Hover labels on cables, pipes and belts (move the mouse over a line).
- The Balance edit loop: Balance > Edit balance file (opens `balance.toml` in your
  editor, or its folder if no program opens `.toml`), change a value, Balance > Apply.
  A New world keeps the applied file until Balance > Reset to built-in.
- The feel of the colours. Machine "running" is now blue, not green: the old state
  colours failed the colour-blind check.
- Cables out of one bus bar share a route and overlap. The QOL pass (draggable routes)
  is meant to fix that.

## QOL pass

Run on 2026-12-24 against branch `v3-qol` (cut from `v3-balance`), packaged with `npm run dist:dir`.

| Item | Status | Evidence |
|---|---|---|
| Bend points on any line, kept when parts move, saved; `route` request | Verified | `core/tests/routing.rs`, `engine/tests/protocol.rs` (route_request_acks_and_relayouts); packaged screenshot with the asm→crate belt bent downward |
| Cables and data lines out of one side no longer stack (8 px apart per port) | Verified | `routing.rs` parallel_bus_cables_dont_overlap; screenshot of the 48 V bus; CLI reference numbers unchanged |
| Grid snapping (Snap button, G), on by default, remembered | Verified (reducer, toggle), for the owner (feel) | `interact.test.ts` snap tests, `panels.test.tsx` hud_snap_toggle |
| Route editing: drag a handle, double-click a line to add, double-click a handle to remove, Straighten | Verified (reducer), for the owner (hands) | `interact.test.ts` route editing tests |
| Wiring hints: ports that fit light up, others dim; port hover labels; Esc | Verified (rules, Esc), for the owner (look) | `geometry.test.ts` can_accept_matches_rules, port_label_text; `interact.test.ts` escape tests |

For the owner: select a line, double-click it to add a bend point, drag the square handle,
double-click it to remove; drag a wire and watch which ports light up; toggle Snap with G.

## Parts and wiring

Branch `v3-parts` (cut from `v3-fixes`). Engine protocol stays 1; old saves load (new fields default).

| Item | Status | Evidence |
|---|---|---|
| Category body colours on the canvas; parts menu grouped by category (groups fold, remembered) | Verified (colours, groups), for the owner (look) | `style.test.ts` body_colours_by_kind_and_category, `panels.test.tsx` palette_groups_by_category |
| Ctrl+drag a plugged line's end: drop on a port to re-plug (same id, bends, belt items), on the floor to set it aside (dashed red, plugs at free ends); drag a free end to plug it in; Esc cancels; Delete removes | Verified (engine, reducer), for the owner (hands) | `core/tests/loose.rs`, `interact.test.ts` replug tests, `geometry.test.ts` set-aside lines, `panels.test.tsx` LoosePanel |
| Breakers (12/24/48 V) and valves: drop one on a cable or pipe to splice it in; `on`/`open` knob and `run` input | Verified | `core/tests/breakers.rs`, `interact.test.ts` splice tests |
| Bus bars: Taps in / Taps out steppers (1–12), height grows; shrinking below the cables in use asks first and sets those cables aside | Verified | `core/tests/taps.rs`, `panels.test.tsx` bus taps |
| Tank vent: Closed / Relief / Open (30 kg/min), Vented readout, venting tag | Verified | `core/tests/flow.rs` vent tests, `panels.test.tsx` tank vent |
| Crate output (oldest first) and Contents list; Items = held now, the frames goal stays done once reached | Verified | `core/tests/items.rs` crate tests, `panels.test.tsx` crate contents |
| Test sinks: load banks (12/24/48 V), pipe drain, item sink; `on`, rate knob, `run` and `set` inputs | Verified | `core/tests/sinks.rs` |
| Waste row in Stats (10-minute rise and total, per material) | Verified | `core/tests/history.rs` waste_is_sampled, smelter_counts_its_vented_byproduct; `stats.test.tsx` waste |

For the owner: Ctrl+drag the end of a cable off a port and drop it on the floor, then drag its
plug onto another port; drop a breaker onto a cable; add and remove bus taps (shrink below the
cables in use to see the question); set a full O tank to Relief; belt a crate's output into an
item sink; watch Waste in Stats. Belts carry at most 2.5 items a game minute, so item-sink rates
above that take everything that arrives.
