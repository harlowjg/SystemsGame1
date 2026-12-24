//! Protocol 1 session: request lines in, reply values out (see docs/ENGINE_PROTOCOL.md).
use serde_json::{json, Map, Value};
use sg_core::control::{controller_knobs, MODULE};
use sg_core::error::{ErrorCode, SimError};
use sg_core::ids::{LinkId, NodeId};
use sg_core::time::TICKS_PER_REAL_S;
use sg_core::world::{PortRef, World};

pub const PROTOCOL: u32 = 1;
pub const FRAME_MS: u64 = 100;
pub const SPEEDS: [u32; 5] = [0, 1, 2, 5, 20];

pub struct Session {
    pub world: World,
    pub speed: u32,
    pub quit: bool,
    seq: u64,
    tick_frac: f64,
    since_frame_ms: u64,
}

impl Default for Session {
    fn default() -> Self {
        Self::new()
    }
}

/// What a command did, so the session knows which messages follow the reply.
struct Done {
    reply: Map<String, Value>,
    layout_changed: bool,
}

fn ok() -> Done {
    Done { reply: Map::new(), layout_changed: false }
}

fn changed() -> Done {
    Done { reply: Map::new(), layout_changed: true }
}

fn bad(m: impl Into<String>) -> SimError {
    SimError::bad_request(m)
}

fn str_field<'a>(o: &'a Map<String, Value>, k: &str) -> Result<&'a str, SimError> {
    o.get(k).and_then(Value::as_str).ok_or_else(|| bad(format!("missing text field {k}")))
}

/// `via`: an array of [x, y] number pairs.
fn via_field(o: &Map<String, Value>) -> Result<Vec<[f64; 2]>, SimError> {
    let arr = o.get("via").and_then(Value::as_array).ok_or_else(|| bad("missing via (an array of [x, y])"))?;
    arr.iter()
        .map(|p| match p.as_array().map(|a| a.iter().map(Value::as_f64).collect::<Vec<_>>()) {
            Some(v) if v.len() == 2 && v.iter().all(Option::is_some) => Ok([v[0].unwrap(), v[1].unwrap()]),
            _ => Err(bad("each bend point is [x, y]")),
        })
        .collect()
}

fn num_field(o: &Map<String, Value>, k: &str) -> Result<f64, SimError> {
    o.get(k).and_then(Value::as_f64).ok_or_else(|| bad(format!("missing number field {k}")))
}

fn node_field(o: &Map<String, Value>, k: &str) -> Result<NodeId, SimError> {
    let s = str_field(o, k)?;
    NodeId::parse(s).ok_or_else(|| bad(format!("bad node id {s}")))
}

fn port_field(o: &Map<String, Value>, k: &str) -> Result<PortRef, SimError> {
    let p = o.get(k).and_then(Value::as_object).ok_or_else(|| bad(format!("missing {k} {{node, port}}")))?;
    Ok(PortRef { node: node_field(p, "node")?, port: str_field(p, "port")?.to_string() })
}

fn end_field(o: &Map<String, Value>) -> Result<sg_core::loose::EndName, SimError> {
    let s = str_field(o, "end")?;
    sg_core::loose::EndName::parse(s).ok_or_else(|| bad(format!("end must be \"from\" or \"to\", not {s:?}")))
}

fn io_err(e: std::io::Error) -> SimError {
    SimError::new(ErrorCode::Io, e.to_string())
}

impl Session {
    pub fn new() -> Session {
        Session {
            world: World::new_scenario("slice", 1).expect("slice scenario"),
            speed: 1,
            quit: false,
            seq: 0,
            tick_frac: 0.0,
            since_frame_ms: 0,
        }
    }

    fn next_seq(&mut self) -> u64 {
        self.seq += 1;
        self.seq
    }

    pub fn frame(&mut self) -> Value {
        let seq = self.next_seq();
        let mut f = self.world.frame(seq);
        f.speed = self.speed as f64;
        let mut v = serde_json::to_value(f).unwrap();
        v["type"] = json!("frame");
        v
    }

    pub fn layout(&mut self) -> Value {
        let seq = self.next_seq();
        let mut v = serde_json::to_value(self.world.layout(seq)).unwrap();
        v["type"] = json!("layout");
        v
    }

    /// Handle one request line; returns the reply, then a layout if it changed, then a frame.
    pub fn handle_line(&mut self, line: &str) -> Vec<Value> {
        let parsed: Result<Map<String, Value>, _> = serde_json::from_str(line);
        let Ok(obj) = parsed else {
            return vec![error_value(&Value::Null, &bad("request is not a JSON object"))];
        };
        let id = obj.get("id").cloned().unwrap_or(Value::Null);
        let cmd = obj.get("cmd").and_then(Value::as_str).unwrap_or("").to_string();
        match cmd.as_str() {
            "ping" => {
                let mut v = json!({"type":"pong","protocol":PROTOCOL,"version":env!("CARGO_PKG_VERSION"),"engine":"systems-engine"});
                if !id.is_null() {
                    v["id"] = id;
                }
                return vec![v];
            }
            "catalog" => {
                let cat = &self.world.catalog;
                let kinds: Vec<_> = cat.kinds.values().collect();
                return vec![json!({
                    "type":"catalog","id":id,"kinds":kinds,
                    "modules":[{"id":MODULE,"name":"Line controller","knobs":controller_knobs()}]
                })];
            }
            "history" => {
                let samples: Vec<_> = self.world.history.samples().iter().collect();
                let every = sg_core::history::SAMPLE_TICKS as f64 * sg_core::time::GAME_S_PER_TICK;
                return vec![json!({"type":"history","id":id,"every_s":every as u64,"samples":samples})];
            }
            "quit" => {
                self.quit = true;
                return vec![];
            }
            _ => {}
        }
        match self.command(&cmd, &obj) {
            Ok(done) => {
                let mut reply = done.reply;
                reply.insert("type".into(), json!("ack"));
                reply.insert("id".into(), id);
                let mut out = vec![Value::Object(reply)];
                if done.layout_changed {
                    // Show the new wiring's power figures now (matters while paused),
                    // not at the next tick; dt = 0 changes no stored energy.
                    self.world.refresh_nets();
                }
                if done.layout_changed {
                    out.push(self.layout());
                }
                out.push(self.frame());
                out
            }
            Err(e) => vec![error_value(&id, &e)],
        }
    }

    fn command(&mut self, cmd: &str, o: &Map<String, Value>) -> Result<Done, SimError> {
        let w = &mut self.world;
        match cmd {
            "new" => {
                self.world = World::new_scenario(str_field(o, "scenario")?, 1)?;
                Ok(changed())
            }
            "load" => {
                let text = std::fs::read_to_string(str_field(o, "path")?).map_err(io_err)?;
                self.world = World::load_json(&text)?;
                Ok(changed())
            }
            "tune" => {
                let t = if o.get("reset").and_then(Value::as_bool) == Some(true) {
                    sg_core::tuning::Tuning::default()
                } else {
                    let text = std::fs::read_to_string(str_field(o, "path")?).map_err(io_err)?;
                    sg_core::tuning::Tuning::from_toml(&text, &sg_core::catalog::Catalog::builtin())?
                };
                w.set_tuning(t);
                Ok(ok())
            }
            "tune-dump" => {
                let text = w.tuning.to_toml(&sg_core::catalog::Catalog::builtin());
                std::fs::write(str_field(o, "path")?, text).map_err(io_err)?;
                Ok(ok())
            }
            "save" => {
                std::fs::write(str_field(o, "path")?, w.save_json()).map_err(io_err)?;
                Ok(ok())
            }
            "place" => {
                let n = w.place(str_field(o, "kind")?, num_field(o, "x")?, num_field(o, "y")?)?;
                let mut d = changed();
                d.reply.insert("node".into(), json!(n));
                Ok(d)
            }
            "move" => {
                w.move_node(node_field(o, "node")?, num_field(o, "x")?, num_field(o, "y")?)?;
                Ok(changed())
            }
            "remove" => {
                w.remove(node_field(o, "node")?)?;
                Ok(changed())
            }
            "connect" => {
                let l = w.connect(port_field(o, "from")?, port_field(o, "to")?)?;
                let mut d = changed();
                d.reply.insert("link".into(), json!(l));
                Ok(d)
            }
            "route" => {
                let s = str_field(o, "link")?;
                let link = LinkId::parse(s).ok_or_else(|| bad(format!("bad link id {s}")))?;
                let via = via_field(o)?;
                w.set_route(link, via)?;
                Ok(changed())
            }
            "splice" => {
                let s = str_field(o, "link")?;
                let link = LinkId::parse(s).ok_or_else(|| bad(format!("bad link id {s}")))?;
                let n = w.splice(str_field(o, "kind")?, link, num_field(o, "x")?, num_field(o, "y")?)?;
                let mut d = changed();
                d.reply.insert("node".into(), json!(n));
                Ok(d)
            }
            "set_taps" => {
                let node = node_field(o, "node")?;
                let side = match str_field(o, "side")? {
                    "in" => sg_core::catalog::Dir::In,
                    "out" => sg_core::catalog::Dir::Out,
                    s => return Err(bad(format!("side must be \"in\" or \"out\", not {s:?}"))),
                };
                let n = num_field(o, "n")?;
                if n.fract() != 0.0 || n < 0.0 {
                    return Err(bad("n must be a whole number"));
                }
                let force = o.get("force").and_then(Value::as_bool).unwrap_or(false);
                let gone = w.set_taps(node, side, n as u32, force)?;
                let mut d = changed();
                d.reply.insert("links".into(), json!(gone));
                Ok(d)
            }
            "unplug" => {
                let s = str_field(o, "link")?;
                let link = LinkId::parse(s).ok_or_else(|| bad(format!("bad link id {s}")))?;
                w.unplug(link, end_field(o)?, [num_field(o, "x")?, num_field(o, "y")?])?;
                Ok(changed())
            }
            "plug" => {
                let s = str_field(o, "link")?;
                let link = LinkId::parse(s).ok_or_else(|| bad(format!("bad link id {s}")))?;
                w.plug(link, end_field(o)?, port_field(o, "port")?)?;
                Ok(changed())
            }
            "disconnect" => {
                let s = str_field(o, "link")?;
                w.disconnect(LinkId::parse(s).ok_or_else(|| bad(format!("bad link id {s}")))?)?;
                Ok(changed())
            }
            "set" => {
                let (n, knob, v) = (node_field(o, "node")?, str_field(o, "knob")?, num_field(o, "value")?);
                if o.get("module").and_then(Value::as_bool).unwrap_or(false) {
                    w.set_module_knob(n, knob, v)?;
                } else {
                    w.set_knob(n, knob, v)?;
                }
                Ok(ok())
            }
            "clip" => {
                w.clip(node_field(o, "node")?, o.get("module").and_then(Value::as_str).unwrap_or(MODULE))?;
                Ok(changed())
            }
            "unclip" => {
                w.unclip(node_field(o, "node")?)?;
                Ok(changed())
            }
            "repair" => {
                w.repair(node_field(o, "node")?)?;
                Ok(ok())
            }
            "speed" => {
                let v = num_field(o, "value")?;
                let s = SPEEDS.iter().copied().find(|&s| s as f64 == v).ok_or_else(|| bad("speed must be 0, 1, 2, 5 or 20"))?;
                self.speed = s;
                Ok(ok())
            }
            "" => Err(bad("missing cmd")),
            other => Err(bad(format!("unknown cmd {other}"))),
        }
    }

    /// Advance real time: run speed × 20 ticks per real second and emit a frame every 100 ms.
    pub fn advance(&mut self, real_ms: u64) -> Vec<Value> {
        let mut out = vec![];
        let mut left = real_ms;
        while left > 0 {
            let chunk = left.min(FRAME_MS - self.since_frame_ms);
            left -= chunk;
            self.since_frame_ms += chunk;
            self.tick_frac += self.speed as f64 * TICKS_PER_REAL_S as f64 * chunk as f64 / 1000.0;
            while self.tick_frac >= 1.0 - 1e-9 {
                self.world.step();
                self.tick_frac -= 1.0;
            }
            if self.since_frame_ms >= FRAME_MS {
                self.since_frame_ms = 0;
                out.push(self.frame());
            }
        }
        out
    }
}

fn error_value(id: &Value, e: &SimError) -> Value {
    let mut v = json!({"type":"error","id":id,"code":e.code,"message":e.message});
    if !e.links.is_empty() {
        v["links"] = json!(e.links);
    }
    v
}
