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

fn run_args(args: &[&str]) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_systems-cli")).args(args).output().unwrap()
}

#[test]
fn tune_flag_applies() {
    let path = std::env::temp_dir().join(format!("sg-cli-tune-{}.toml", std::process::id()));
    std::fs::write(&path, "[tuning]\nwear_per_hour = 0\n").unwrap();
    let out = run_args(&["run", SCRIPT, "--hours", "6", "--json", "--tune", path.to_str().unwrap()]);
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let v: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(v["wear_avg"], 0.0, "{v}");
    std::fs::write(&path, "[tuning]\nwear_per_hour = -1\n").unwrap();
    let out = run_args(&["run", SCRIPT, "--tune", path.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&out.stderr).contains("wear_per_hour"));
}

/// The reference line rewired through bus bars gives the slice's numbers exactly
/// (recorded from the pre-bus-bar script, 24 game hours).
#[test]
fn rewired_line_same_numbers() {
    let (_, s) = run(SCRIPT, 24);
    assert_eq!(s["errors"], 0, "{s}");
    assert_eq!(s["frames_shipped"].as_f64().unwrap(), 912.0, "{s}");
    assert!((s["battery_min_pct"].as_f64().unwrap() - 38.478).abs() < 1e-6, "{s}");
    assert!((s["energy_gen_wh"].as_f64().unwrap() - 17669.644).abs() < 1e-6, "{s}");
    assert!((s["energy_use_wh"].as_f64().unwrap() - 13512.875).abs() < 1e-6, "{s}");
    assert!((s["wear_avg"].as_f64().unwrap() - 0.13).abs() < 1e-6, "{s}");
}

#[test]
fn csv_written() {
    let path = std::env::temp_dir().join(format!("sg-cli-{}.csv", std::process::id()));
    let out = run_args(&["run", SCRIPT, "--hours", "2", "--json", "--csv", path.to_str().unwrap()]);
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let text = std::fs::read_to_string(&path).unwrap();
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 13, "{text}");
    assert!(lines[0].starts_with("t,day,clock,goal,goal_per_h"), "{}", lines[0]);
    let cols = lines[0].split(',').count();
    for l in &lines[1..] {
        assert_eq!(l.split(',').count(), cols);
    }
}
