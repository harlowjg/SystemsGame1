//! systems-cli: run a scripted layout headless and print stats.
//!
//! Usage: systems-cli run <script.json> [--hours N] [--json] [--tune balance.toml] [--csv out.csv]
//! The script is a JSON array of protocol requests. A request whose "id" starts
//! with "$" names its result (node or link id); later string values equal to that
//! name are replaced by the real id.
use sg_core::catalog::Catalog;
use sg_core::tuning::Tuning;
use sg_core::history::Sample;
use sg_core::ids::NodeId;
use serde_json::{json, Value};
use sg_core::machine::is_machine;
use sg_core::time::GAME_S_PER_TICK;
use sg_engine::session::Session;
use std::collections::BTreeMap;
use std::process::ExitCode;

fn substitute(v: &mut Value, names: &BTreeMap<String, String>) {
    match v {
        Value::String(s) if s.starts_with('$') => {
            if let Some(real) = names.get(s.as_str()) {
                *s = real.clone();
            }
        }
        Value::Array(a) => a.iter_mut().for_each(|x| substitute(x, names)),
        Value::Object(o) => {
            for (k, x) in o.iter_mut() {
                if k != "id" {
                    substitute(x, names);
                }
            }
        }
        _ => {}
    }
}

#[derive(Default)]
struct Stats {
    errors: u64,
    energy_gen_wh: f64,
    energy_use_wh: f64,
    battery_min_pct: f64,
}

fn run(script: &str, hours: f64, tune: Option<&Tuning>, csv: Option<&str>) -> Result<Value, String> {
    let text = std::fs::read_to_string(script).map_err(|e| format!("{script}: {e}"))?;
    let reqs: Vec<Value> = serde_json::from_str(&text).map_err(|e| format!("{script}: {e}"))?;
    let mut s = Session::new();
    if let Some(t) = tune {
        s.world.set_tuning(t.clone());
    }
    let mut names = BTreeMap::new();
    let mut st = Stats { battery_min_pct: 100.0, ..Default::default() };
    for mut r in reqs {
        substitute(&mut r, &names);
        let name = r.get("id").and_then(Value::as_str).filter(|i| i.starts_with('$')).map(String::from);
        let reply = s.handle_line(&r.to_string());
        if let (Some(t), Some("new")) = (tune, r.get("cmd").and_then(Value::as_str)) {
            s.world.set_tuning(t.clone());
        }
        let Some(first) = reply.first() else { continue };
        if first["type"] == "error" {
            st.errors += 1;
            eprintln!("script error: {r} → {first}");
        } else if let Some(n) = name {
            if let Some(id) = first.get("node").or_else(|| first.get("link")).and_then(Value::as_str) {
                names.insert(n, id.to_string());
            }
        }
    }
    let ticks = (hours * 3600.0 / GAME_S_PER_TICK).round() as u64;
    let dt_h = GAME_S_PER_TICK / 3600.0;
    let mut samples: Vec<Sample> = vec![];
    for _ in 0..ticks {
        let before = s.world.history.samples().back().map(|x| x.t);
        s.world.step();
        if let Some(last) = s.world.history.samples().back() {
            if Some(last.t) != before {
                samples.push(last.clone());
            }
        }
        for n in s.world.nodes.values() {
            match n.kind.as_str() {
                "solar" | "wind" => st.energy_gen_wh += n.st.watts * dt_h,
                k if is_machine(k) || k == "readout" => st.energy_use_wh += n.st.watts * dt_h,
                _ => {}
            }
        }
        for net in &s.world.nets {
            if let Some(p) = net.batt_pct {
                st.battery_min_pct = st.battery_min_pct.min(p);
            }
        }
    }
    if let Some(path) = csv {
        std::fs::write(path, to_csv(&samples)).map_err(|e| format!("{path}: {e}"))?;
    }
    let machines: Vec<f64> =
        s.world.nodes.values().filter(|n| is_machine(&n.kind)).map(|n| 1.0 - n.st.dur).collect();
    let wear_avg = if machines.is_empty() { 0.0 } else { machines.iter().sum::<f64>() / machines.len() as f64 };
    let frames = s.world.goals.iter().find(|g| g.id == "frames").map_or(0.0, |g| g.value);
    let r3 = |x: f64| (x * 1000.0).round() / 1000.0;
    Ok(json!({
        "frames_shipped": frames,
        "energy_gen_wh": r3(st.energy_gen_wh),
        "energy_use_wh": r3(st.energy_use_wh),
        "battery_min_pct": r3(st.battery_min_pct),
        "wear_avg": r3(wear_avg),
        "errors": st.errors,
        "hours": hours,
    }))
}

/// Samples as CSV: fixed columns, then per net and per machine (union of ids seen).
fn to_csv(samples: &[Sample]) -> String {
    let mut nets: BTreeMap<u32, u32> = BTreeMap::new();
    let mut machines: BTreeMap<NodeId, String> = BTreeMap::new();
    let mut states: std::collections::BTreeSet<String> = Default::default();
    for s in samples {
        for n in &s.nets {
            nets.insert(n.id, n.v_nom);
        }
        for (id, m) in &s.machines {
            machines.insert(*id, m.kind.clone());
            states.extend(m.share.keys().cloned());
        }
    }
    let mut head = vec!["t".to_string(), "day".into(), "clock".into(), "goal".into(), "goal_per_h".into()];
    for (id, v) in &nets {
        for f in ["w_gen", "w_use", "batt_pct", "r_pct"] {
            head.push(format!("net{id}_{v}v_{f}"));
        }
    }
    for (id, kind) in &machines {
        for st in &states {
            head.push(format!("{id}_{kind}_{st}"));
        }
        head.push(format!("{id}_{kind}_made"));
    }
    let opt = |x: Option<f64>| x.map(|v| v.to_string()).unwrap_or_default();
    let mut out = head.join(",") + "\n";
    for s in samples {
        let mut row = vec![s.t.to_string(), s.day.to_string(), s.clock.clone(), opt(s.goal), opt(s.goal_per_h)];
        for id in nets.keys() {
            let n = s.nets.iter().find(|n| n.id == *id);
            row.push(opt(n.map(|n| n.w_gen)));
            row.push(opt(n.map(|n| n.w_use)));
            row.push(opt(n.and_then(|n| n.batt_pct)));
            row.push(opt(n.map(|n| n.r_pct)));
        }
        for id in machines.keys() {
            let m = s.machines.get(id);
            for st in &states {
                row.push(opt(m.map(|m| m.share.get(st).copied().unwrap_or(0.0))));
            }
            row.push(opt(m.map(|m| m.made)));
        }
        out += &(row.join(",") + "\n");
    }
    out
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) != Some("run") || args.len() < 2 {
        eprintln!("usage: systems-cli run <script.json> [--hours N] [--json] [--tune balance.toml] [--csv out.csv]");
        return ExitCode::from(2);
    }
    let mut hours = 24.0;
    let mut as_json = false;
    let mut tune = None;
    let mut csv = None;
    let mut i = 2;
    while i < args.len() {
        match args[i].as_str() {
            "--hours" => {
                i += 1;
                hours = args.get(i).and_then(|h| h.parse().ok()).unwrap_or(hours);
            }
            "--json" => as_json = true,
            "--csv" => {
                i += 1;
                csv = args.get(i).cloned();
                if csv.is_none() {
                    eprintln!("--csv needs a file");
                    return ExitCode::from(2);
                }
            }
            "--tune" => {
                i += 1;
                let Some(path) = args.get(i) else {
                    eprintln!("--tune needs a file");
                    return ExitCode::from(2);
                };
                let parsed = std::fs::read_to_string(path)
                    .map_err(|e| format!("{path}: {e}"))
                    .and_then(|t| Tuning::from_toml(&t, &Catalog::builtin()).map_err(|e| e.message));
                match parsed {
                    Ok(t) => tune = Some(t),
                    Err(e) => {
                        eprintln!("{e}");
                        return ExitCode::from(2);
                    }
                }
            }
            other => {
                eprintln!("unknown option {other}");
                return ExitCode::from(2);
            }
        }
        i += 1;
    }
    match run(&args[1], hours, tune.as_ref(), csv.as_deref()) {
        Ok(v) => {
            if as_json {
                println!("{v}");
            } else {
                for (k, x) in v.as_object().unwrap() {
                    println!("{k:>16}: {x}");
                }
            }
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
