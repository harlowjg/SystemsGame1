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
