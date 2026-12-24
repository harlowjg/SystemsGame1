use serde_json::Value;
use std::process::Command;

const SCRIPT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/scripts/slice-line.json");

fn run(script: &str, hours: u32) -> (String, Value) {
    let out = Command::new(env!("CARGO_BIN_EXE_systems-cli"))
        .args(["run", script, "--hours", &hours.to_string(), "--json"])
        .output()
        .unwrap();
    assert!(out.status.success(), "stderr: {}", String::from_utf8_lossy(&out.stderr));
    let text = String::from_utf8(out.stdout).unwrap();
    let v: Value = serde_json::from_str(text.trim()).unwrap();
    (text, v)
}

#[test]
fn golden_slice_two_days() {
    let (_, s) = run(SCRIPT, 48);
    assert_eq!(s["errors"], 0, "{s}");
    assert!(s["frames_shipped"].as_f64().unwrap() >= sg_core::snapshot::SLICE_GOAL, "{s}");
    assert!(s["battery_min_pct"].as_f64().unwrap() > 0.0, "{s}");
}

#[test]
fn deterministic_output() {
    assert_eq!(run(SCRIPT, 6).0, run(SCRIPT, 6).0);
}

#[test]
fn without_controllers_more_wear() {
    let text = std::fs::read_to_string(SCRIPT).unwrap();
    let reqs: Vec<Value> = serde_json::from_str(&text).unwrap();
    let kept: Vec<&Value> = reqs.iter().filter(|r| r["cmd"] != "clip" && r.get("module").is_none()).collect();
    let path = std::env::temp_dir().join(format!("sg-cli-noctl-{}.json", std::process::id()));
    std::fs::write(&path, serde_json::to_string(&kept).unwrap()).unwrap();
    let (_, with) = run(SCRIPT, 24);
    let (_, without) = run(path.to_str().unwrap(), 24);
    assert!(without["wear_avg"].as_f64().unwrap() > with["wear_avg"].as_f64().unwrap(), "{with} vs {without}");
}
