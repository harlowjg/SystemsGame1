# Engine protocol (protocol 1)

The app spawns `systems-engine` and talks to it in JSON lines. Modelled on corridorkey-desktop's engine protocol.

## Rules

- One JSON object per line, UTF-8.
- stdin carries requests (`"cmd"`); stdout carries **only** protocol replies (`"type"`); stderr carries logs and is never parsed.
- `ping` → `pong` with `"protocol": 1`. The app refuses an engine whose protocol it does not know.
- Fields are only ever added. Both sides ignore fields they do not know.
- A request may carry `"id"`; its reply echoes it. Errors look like
  `{"type":"error","id":"r7","code":"refused","message":"voltage mismatch: 12 V to 48 V (use a converter)"}`.
  Codes: `bad-request` (unreadable line, unknown cmd, missing or bad field), `refused` (the game rules say no), `not-found` (unknown node, port, link, kind or knob), `io` (file problems), `engine` (internal), `needs-confirm` (allowed only when resent with `"force": true`; the error carries `links`, the lines it would unplug).
- The engine keeps running after any error. A line that is not JSON gets an error with `"id": null`.
- The engine exits 0 on `quit` or when stdin closes.

## Time

At 1× speed, 1 real second = 1 game minute and the engine runs 20 ticks per real second (one tick = 3 game seconds). Speeds: 0 (pause), 1, 2, 5, 20. The engine sends a `frame` every 100 real ms at every speed, and one right after each successful command.

## Requests

```
{"cmd":"ping"}
{"cmd":"catalog","id":"c1"}
{"cmd":"new","id":"r1","scenario":"slice"}   // or "sandbox": no goal
{"cmd":"load","id":"r2","path":"C:/saves/a.json"}
{"cmd":"save","id":"r3","path":"C:/saves/a.json"}
{"cmd":"place","id":"r4","kind":"press","x":420,"y":180}
{"cmd":"move","id":"r5","node":"n7","x":440,"y":200}
{"cmd":"remove","id":"r6","node":"n7"}
{"cmd":"connect","id":"r7","from":{"node":"n3","port":"out"},"to":{"node":"n7","port":"in"}}
{"cmd":"disconnect","id":"r8","link":"l4"}
{"cmd":"route","id":"r8b","link":"l4","via":[[300,120],[300,260]]}   // [] = automatic route
{"cmd":"splice","id":"r8c","kind":"breaker-48","link":"l4","x":300,"y":190}   // ack adds "node"
{"cmd":"unplug","id":"r8d","link":"l4","end":"to","x":520,"y":300}   // set that end aside at x,y (or move a free end)
{"cmd":"plug","id":"r8e","link":"l4","end":"to","port":{"node":"n9","port":"pin"}}
{"cmd":"set_taps","id":"r8f","node":"n2","side":"out","n":8,"force":false}   // ack adds "links" (set aside)
{"cmd":"set","id":"r9","node":"n7","knob":"speed","value":0.75}
{"cmd":"set","id":"r9b","node":"n7","knob":"hold_full","value":1,"module":true}
{"cmd":"clip","id":"r10","node":"n7","module":"line-controller"}
{"cmd":"unclip","id":"r11","node":"n7"}
{"cmd":"repair","id":"r12","node":"n7"}
{"cmd":"speed","value":5}
{"cmd":"history","id":"h1"}
{"cmd":"tune","id":"r13","path":"C:/Users/me/balance.toml"}
{"cmd":"tune","id":"r14","reset":true}
{"cmd":"tune-dump","id":"r15","path":"C:/Users/me/balance.toml"}
{"cmd":"quit"}
```

Knob values are clamped to the knob's range and snapped to its step. `set` with `"module": true` sets a knob of the clipped line controller (`wait_input`, `hold_full`, `power_saver`, `run_enable`, `batch`, `high_water`).

**Balance file.** `tune` lays a TOML balance file over the built-in catalog; `reset` goes back to the built-in values; `tune-dump` writes every tunable with its current effective value. The file has a `[tuning]` table (`wear_per_hour`, `repair_fe_kg`, `pipe_kg_min`, `controller_w`, `goal_frames`) and `[[kind]]` entries with `kind`, `params = { … }` and `knobs = { … }` (knob defaults). Unknown names, values below 0 or not finite, or knob defaults outside the knob's range are `bad-request` and change nothing; a missing file is `io`. The overrides are stored in the world and saved (`"tuning"` in the save file; older saves without it load with the built-in values). After a `tune`, a `catalog` request returns the tuned params. `systems-cli run … --tune <file>` applies the same file.

## Replies

- `pong`: `{"type":"pong","protocol":1,"version":"0.1.0","engine":"systems-engine"}`
- `ack`: `{"type":"ack","id":"r4","node":"n1"}`. `place` adds `node`; `connect` adds `link`.
- `catalog`: `{"type":"catalog","id":"c1","kinds":[{kind,name,category,order,w,h,ports:[{id,side,dir,kind,volts?,accepts}],knobs:[{id,label,min,max,step,default}],readouts:[{id,label,unit}],params}],"modules":[{"id":"line-controller","name":"Line controller","knobs":[…]}]}`
  `category` is one of `power`, `ore`, `manufacturing`, `storage`, `logistics`, `control`, `test` (parts-menu group); `order` is the kind's position in the catalog file (kinds are listed by id).
- `layout` (after any layout change and after `new`/`load`):
  `{"type":"layout","seq":3,"nodes":[{"id":"n1","kind":"press","x":420,"y":180,"module":"line-controller"}],"links":[{"id":"l1","kind":"belt","from":{"node":"n1","port":"out"},"to":{"node":"n2","port":"in"},"path":[x,y,x,y,…],"length":140}]}`
  The engine routes every link and owns its length (a belt's length sets travel time). Routes are right-angled: port → stub → each bend point in `via` → stub → port. `via` (world px, omitted when empty) is set with `route`: at most 16 points, each a finite `[x, y]` within ±100000, else `bad-request` and nothing changes; bend points stay put when nodes move and are saved with the link (older saves have none). Without bend points, cables and data lines leaving one side of a node turn 8 px further out per port index, so parallel runs sit side by side; belts and pipes keep the plain 20 px stub.
- `frame`:
  `{"type":"frame","seq":9,"t":21780,"day":1,"clock":"06:03","speed":1,"sun":0.01,"wind":0.4,"sun_pct":1,"wind_pct":40,"nets":[{"id":0,"v_nom":48,"v":48,"w_gen":600,"w_use":580,"r":1,"batt_pct":51.2,"r_pct":100}],"nodes":[{"id":"n1","state":"blocked","w":150,"a":3.1,"dur":0.97,"buf_in":20,"buf_out":1,"readouts":{"state":3,"w":150,"dur":97,"buf":20},"knobs":{"power":1,"speed":1,"channel":0},"ctl":{"status":"held","pull":false,"knobs":{"wait_input":0,"hold_full":1}}}],"belts":[{"id":"l1","items":[[96.0,"plate"],[72.0,"plate"]],"blocked":true}],"pipes":[{"id":"l2","rate":4.9,"element":"Fe"}],"goals":[{"id":"frames","label":"Ship frames to the crate","value":12,"target":800,"done":false}]}`
  `sun_pct`, `wind_pct` and `r_pct` are the same values ×100, so the app shows percentages without arithmetic. Networks are solved again after every layout change and after `new`/`load`, so frames carry `nets` even while paused. `state` and `dur` appear only on machines, `ctl` only with a controller, `venting: true` only while a byproduct is discarded, `a_in` only on converters (input-side current; their `a` is the output side). Machine states: `running`, `starved`, `blocked`, `low-power`, `off`, `held`, `broken`. Belt item positions are px from the belt's start, head first. `knobs` holds every knob's current value (catalog knobs plus `channel`), and `ctl.knobs` the controller's, so panels show what the engine holds and never what the app last sent. Added in the slice; protocol stays 1 because fields are only added.
- `history`: `{"type":"history","id":"h1","every_s":600,"samples":[{"t":22200,"day":1,"clock":"06:10","nets":[{"id":2,"v_nom":48,"w_gen":575.8,"w_use":575.8,"batt_pct":49.3,"r_pct":100}],"goal":3,"goal_per_h":18,"machines":{"n16":{"kind":"press","share":{"running":0.735,"starved":0.215,"held":0.05},"share_pct":{"running":73.5,"starved":21.5,"held":5},"made":13}}}]}`. One sample every 10 game minutes (200 ticks), the last 432 kept (3 game days); net figures are averages over the window, `share` is the fraction of the window in each state (sums to 1) and `share_pct` the same ×100, `made` is parts (press, assembler) or kg (source: ore, smelter: Fe) made in the window, `goal_per_h` is the goal's rise per game hour. Only nodes and nets that still exist appear. A sample's net `id` names a series, not the frame's net number: frame net numbers shift when parts come and go, while a series follows one network (identified by its lowest node and port) across samples; a network that loses that terminal starts a new series. History is not saved. `systems-cli run … --csv <file>` writes the same samples as CSV. Each sample also carries `waste_kg` (kg vented so far by material: tanks on Relief or Open, and smelters with an output unconnected; test sinks are not waste) and `waste_window_kg` (its rise over that sample).
- `error`: see Rules.

## Parts with special rules

- **Breakers** (`breaker-12`, `breaker-24`, `breaker-48`): `pin` and `pout` join one power network while the breaker is closed: knob `on` = 1 and, if `run` is wired, its value > 0 (an unwired `run` is ignored). Open, the two sides are separate networks. The converter-loop check counts every breaker as closed. Readouts: `state` (1 closed, 0 open) and `w`, the signed watts passing from the in side to the out side (what the out side uses less what it supplies; 0 when open).
- **Set-aside lines**: `unplug` frees one end of a line (normal or set aside) at x,y; the line moves from `layout.links` to `layout.loose` with the same id, `{id, kind, from, to, path, via?, volts?}`, each end `{"port":{node, port}}` or `{"at":[x, y]}`. A set-aside line carries nothing (no power, material or belt movement; belt items stay put and still appear in `frame.belts`), and its plugged end still holds its port, so `connect` refuses that port. `plug` plugs an end into a port: with the other end free, any free port of the line's kind takes it (a cable takes that port's voltage for its bands); with both ends plugged, every `connect` check applies and the line is a normal link again, keeping its id, bend points and belt items (clamped to the new length). An output at the `to` end or an input at the `from` end turns the line round. Refusals change nothing. `disconnect` and removing a machine delete set-aside lines too; moving a machine reroutes their plugged ends. `layout.loose` is omitted when empty.
- **Bus bars** (`bus-12`, `bus-24`, `bus-48`): ports `in1..in12` and `out1..out12`, of which `in1..in{inputs}` and `out1..out{outputs}` are active (default 4 in, 6 out; 1 to 12 each). Inactive taps are refused by `connect` and `plug`, carry no power and are not drawn. Layout nodes carry `h` (every node's height; a bus bar's is `20 * max(inputs, outputs) + 40`) and, on bus bars, `taps: {inputs, outputs}`; active ports spread evenly over that height. `set_taps` grows a side freely. Shrinking moves cables on taps above `n` onto the lowest free taps (in order); if the side holds more lines than `n` (set-aside lines' plugged ends count), it is refused with `needs-confirm` naming the lines on the highest taps, and with `force` those are set aside, their bus end free a stub's length (20 px) out from where the tap was, clear of the taps that remain.
- **Tank venting** (`tank-fe`, `tank-o`, knob `vent`): 0 Closed (a full tank blocks its input; also how saves without the knob load), 1 Relief (takes all inflow and vents anything above `cap_kg`, so it never blocks), 2 Open (also drains `vent_kg_min` = 30 kg/min until empty). Readout `vented` is kg vented since start; the node frame has `venting: true` on a tick the tank let anything go.
- **Crate** (`crate`): holds what arrives on `in`; with `out` belted on, passes items on oldest first. Readout `count` and the frame's `contents` (crates only, `{type: count}`, omitted when empty) are the items held now; the frames goal counts frames held in crates and stays done once reached.
- **Test sinks** (category `test`): `load-12`, `load-24`, `load-48` (cable `pin`; knob `watts` 0–2000, default 200; a consumer that gets its share `r` on a short network; readouts `w` drawn and `wh` total), `drain` (pipe `in`, any material; knob `rate` 0–120 kg/min, default 30; takes up to `rate` and discards it; readouts `rate` kg/min last tick and `taken` kg total), `item-sink` (belt `in`, any item; knob `rate` 0–60 items/min, default 10; takes no faster than `rate` and backs the belt up otherwise; readouts `rate`, items taken over the last game minute, and `taken`). All have knob `on` (default 1), data inputs `run` (as for breakers) and `set` (when wired, replaces the rate knob, clamped to its range), and `d`. What sinks take is neither waste nor goal progress. Belts carry at most 2.5 items a game minute, so item-sink rates above that take everything that arrives.
- **Splice**: `splice` places a breaker or valve centred at x,y and replaces the line with two (from → part, part → to); bend points before the drop point (along the line) go to the first, the rest to the second. The part must take that line's kind and voltage; any refusal changes nothing.
- **Valve** (`valve`): passes any material from `in` to `out` through a 5 kg buffer while knob `open` = 1 and `run` (if wired) is high; closed, its buffer fills and upstream backs up. Readout `flow` is the out pipe's kg/min.
