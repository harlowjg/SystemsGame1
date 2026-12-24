use serde_json::{json, Value};
use sg_engine::session::{Session, PROTOCOL};

fn send(s: &mut Session, v: Value) -> Vec<Value> {
    s.handle_line(&v.to_string())
}

fn first(s: &mut Session, v: Value) -> Value {
    send(s, v).remove(0)
}

fn place(s: &mut Session, kind: &str, x: f64) -> String {
    let r = first(s, json!({"cmd":"place","id":"p","kind":kind,"x":x,"y":0}));
    assert_eq!(r["type"], "ack", "{r}");
    r["node"].as_str().unwrap().to_string()
}

fn connect(s: &mut Session, a: &str, ap: &str, b: &str, bp: &str) -> Value {
    first(s, json!({"cmd":"connect","id":"c","from":{"node":a,"port":ap},"to":{"node":b,"port":bp}}))
}

fn ok(r: Value) {
    assert_eq!(r["type"], "ack", "{r}");
}

/// solar ×2 → bus → 12→48 V → battery → bus → source → smelter → Fe tank.
fn small_line(s: &mut Session) {
    let c = place(s, "conv-12-48", 0.0);
    let b12 = place(s, "bus-12", 100.0);
    ok(connect(s, &b12, "out1", &c, "pin"));
    for i in 0..2 {
        let p = place(s, "solar", 200.0 * i as f64);
        ok(connect(s, &p, "pout", &b12, &format!("in{}", i + 1)));
    }
    let b = place(s, "battery", 400.0);
    ok(connect(s, &c, "pout", &b, "pin"));
    let src = place(s, "hematite-source", 600.0);
    let sm = place(s, "smelter", 800.0);
    let t = place(s, "tank-fe", 1000.0);
    let b48 = place(s, "bus-48", 500.0);
    ok(connect(s, &b, "pout", &b48, "in1"));
    ok(connect(s, &b48, "out1", &src, "pin"));
    ok(connect(s, &b48, "out2", &sm, "pin"));
    connect(s, &src, "out", &sm, "in");
    connect(s, &sm, "out_fe", &t, "in");
}

fn save(s: &mut Session, path: &std::path::Path) -> String {
    let r = first(s, json!({"cmd":"save","id":"s","path":path}));
    assert_eq!(r["type"], "ack", "{r}");
    std::fs::read_to_string(path).unwrap()
}

fn tmp(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("sg-engine-test-{}-{name}.json", std::process::id()))
}

#[test]
fn ping_pong() {
    let mut s = Session::new();
    let r = first(&mut s, json!({"cmd":"ping"}));
    assert_eq!(r["type"], "pong");
    assert_eq!(r["protocol"], PROTOCOL);
    assert_eq!(PROTOCOL, 1);
}

#[test]
fn garbage_is_bad_request_and_engine_lives() {
    let mut s = Session::new();
    for line in ["not json", "", r#"{"cmd":"warp"}"#] {
        let r = s.handle_line(line);
        assert_eq!(r.len(), 1, "{line}");
        assert_eq!(r[0]["type"], "error");
        assert_eq!(r[0]["code"], "bad-request");
    }
    assert_eq!(first(&mut s, json!({"cmd":"ping"}))["type"], "pong");
}

#[test]
fn ids_echoed() {
    let mut s = Session::new();
    let r = first(&mut s, json!({"cmd":"place","id":"r4","kind":"press","x":420,"y":180}));
    assert_eq!(r["id"], "r4");
    assert_eq!(r["node"], "n1");
}

#[test]
fn unknown_fields_ignored() {
    let mut s = Session::new();
    assert_eq!(first(&mut s, json!({"cmd":"ping","extra":1}))["type"], "pong");
}

#[test]
fn refused_connect_has_code() {
    let mut s = Session::new();
    let (a, b) = (place(&mut s, "solar", 0.0), place(&mut s, "battery", 200.0));
    let r = connect(&mut s, &a, "pout", &b, "pin");
    assert_eq!(r["type"], "error");
    assert_eq!(r["code"], "refused");
    assert_eq!(r["id"], "c");
}

#[test]
fn command_followed_by_layout_and_frame() {
    let mut s = Session::new();
    let r = send(&mut s, json!({"cmd":"place","id":"x","kind":"press","x":0,"y":0}));
    let types: Vec<&str> = r.iter().map(|v| v["type"].as_str().unwrap()).collect();
    assert_eq!(types, ["ack", "layout", "frame"]);
    let r = send(&mut s, json!({"cmd":"set","id":"y","node":"n1","knob":"speed","value":0.5}));
    let types: Vec<&str> = r.iter().map(|v| v["type"].as_str().unwrap()).collect();
    assert_eq!(types, ["ack", "frame"]);
}

#[test]
fn speed_changes_do_not_change_results() {
    let mut a = Session::new();
    small_line(&mut a);
    first(&mut a, json!({"cmd":"speed","value":20}));
    a.advance(10_000);
    let mut b = Session::new();
    small_line(&mut b);
    b.advance(200_000);
    assert_eq!(save(&mut a, &tmp("a")), save(&mut b, &tmp("b")));
}

#[test]
fn frames_rate_limited() {
    let mut s = Session::new();
    let out = s.advance(1000);
    assert_eq!(out.iter().filter(|v| v["type"] == "frame").count(), 10);
}

#[test]
fn load_missing_file_io_error() {
    let mut s = Session::new();
    small_line(&mut s);
    let before = save(&mut s, &tmp("before"));
    let r = first(&mut s, json!({"cmd":"load","id":"l","path":"Z:/definitely/missing/save.json"}));
    assert_eq!(r["code"], "io");
    assert_eq!(save(&mut s, &tmp("after")), before);
}

#[test]
fn catalog_lists_kinds_and_controller() {
    let mut s = Session::new();
    let r = first(&mut s, json!({"cmd":"catalog","id":"c1"}));
    assert_eq!(r["type"], "catalog");
    assert!(r["kinds"].as_array().unwrap().iter().any(|k| k["kind"] == "press"));
    assert_eq!(r["modules"][0]["id"], "line-controller");
}

fn press_watts(s: &mut Session) -> f64 {
    let c = first(s, json!({"cmd":"catalog","id":"k"}));
    let kinds = c["kinds"].as_array().unwrap();
    let p = kinds.iter().find(|k| k["kind"] == "press").unwrap();
    p["params"]["watts"].as_f64().unwrap()
}

#[test]
fn tune_and_dump() {
    let mut s = Session::default();
    first(&mut s, json!({"cmd":"new","id":"n","scenario":"slice"}));
    let path = tmp("tune.toml");
    let r = first(&mut s, json!({"cmd":"tune-dump","id":"d","path":path}));
    assert_eq!(r["type"], "ack", "{r}");
    let text = std::fs::read_to_string(&path).unwrap();
    assert!(text.contains("[tuning]") && text.contains("kind = \"press\""), "{text}");
    let base = press_watts(&mut s);
    let at = text.find("kind = \"press\"").unwrap();
    let edited = format!("{}{}", &text[..at], text[at..].replacen(&format!("watts = {:?}", base), "watts = 321.0", 1));
    assert_ne!(edited, text, "dump has no press watts line");
    std::fs::write(&path, edited).unwrap();
    let r = first(&mut s, json!({"cmd":"tune","id":"t","path":path}));
    assert_eq!(r["type"], "ack", "{r}");
    assert_eq!(press_watts(&mut s), 321.0);
    let r = first(&mut s, json!({"cmd":"tune","id":"r","reset":true}));
    assert_eq!(r["type"], "ack", "{r}");
    assert_eq!(press_watts(&mut s), base);
    let r = first(&mut s, json!({"cmd":"tune","id":"m","path":tmp("missing-balance.toml")}));
    assert_eq!(r["code"], "io", "{r}");
    std::fs::write(&path, "[tuning]\nwear_per_hour = -2\n").unwrap();
    let r = first(&mut s, json!({"cmd":"tune","id":"b","path":path}));
    assert_eq!(r["code"], "bad-request", "{r}");
    assert_eq!(press_watts(&mut s), base);
}

#[test]
fn paused_changes_show_nets() {
    let mut s = Session::default();
    first(&mut s, json!({"cmd":"new","id":"n","scenario":"slice"}));
    first(&mut s, json!({"cmd":"speed","id":"z","value":0}));
    let p = place(&mut s, "solar", 0.0);
    let c = place(&mut s, "conv-12-48", 200.0);
    let out = send(&mut s, json!({"cmd":"connect","id":"c","from":{"node":p,"port":"pout"},"to":{"node":c,"port":"pin"}}));
    let frame = out.iter().find(|v| v["type"] == "frame").unwrap();
    assert!(!frame["nets"].as_array().unwrap().is_empty(), "{frame}");
    assert_eq!(s.speed, 0);
}

#[test]
fn history_reply() {
    let mut s = Session::default();
    small_line(&mut s);
    first(&mut s, json!({"cmd":"speed","id":"f","value":20}));
    s.advance(30_000);
    let r = first(&mut s, json!({"cmd":"history","id":"h"}));
    assert_eq!(r["type"], "history", "{r}");
    assert_eq!(r["id"], "h");
    assert_eq!(r["every_s"], 600);
    assert!(!r["samples"].as_array().unwrap().is_empty());
}

#[test]
fn route_request_acks_and_relayouts() {
    let mut s = Session::default();
    first(&mut s, json!({"cmd":"new","id":"n","scenario":"sandbox"}));
    let t = place(&mut s, "tank-fe", 0.0);
    let p = place(&mut s, "press", 400.0);
    let c = connect(&mut s, &t, "out", &p, "in");
    let link = c["link"].as_str().unwrap().to_string();
    let out = send(&mut s, json!({"cmd":"route","id":"r","link":link,"via":[[200,-100]]}));
    assert_eq!(out[0]["type"], "ack", "{}", out[0]);
    let layout = out.iter().find(|v| v["type"] == "layout").expect("a new layout");
    let l = layout["links"].as_array().unwrap().iter().find(|l| l["id"] == link.as_str()).unwrap();
    assert_eq!(l["via"], json!([[200.0, -100.0]]));
    let bad = first(&mut s, json!({"cmd":"route","id":"b","link":link,"via":[[1,2,3]]}));
    assert_eq!(bad["code"], "bad-request", "{bad}");
    let cleared = send(&mut s, json!({"cmd":"route","id":"x","link":link,"via":[]}));
    let l = cleared.iter().find(|v| v["type"] == "layout").unwrap()["links"][0].clone();
    assert!(l.get("via").is_none(), "{l}");
}

#[test]
fn splice_replies_node() {
    let mut s = Session::default();
    first(&mut s, json!({"cmd":"new","id":"n","scenario":"sandbox"}));
    let t = place(&mut s, "tank-fe", 0.0);
    let p = place(&mut s, "press", 400.0);
    let c = connect(&mut s, &t, "out", &p, "in");
    let link = c["link"].as_str().unwrap().to_string();
    let out = send(&mut s, json!({"cmd":"splice","id":"s","kind":"valve","link":link,"x":250,"y":40}));
    assert_eq!(out[0]["type"], "ack", "{}", out[0]);
    assert!(out[0]["node"].is_string(), "{}", out[0]);
    assert!(out.iter().any(|v| v["type"] == "layout"));
}

#[test]
fn unplug_and_plug_round_trip() {
    let mut s = Session::default();
    first(&mut s, json!({"cmd":"new","id":"n","scenario":"sandbox"}));
    let t = place(&mut s, "tank-fe", 0.0);
    let p = place(&mut s, "press", 400.0);
    let c = connect(&mut s, &t, "out", &p, "in");
    let link = c["link"].as_str().unwrap().to_string();
    let out = send(&mut s, json!({"cmd":"unplug","id":"u","link":link,"end":"to","x":300,"y":300}));
    assert_eq!(out[0]["type"], "ack", "{}", out[0]);
    let lay = out.iter().find(|v| v["type"] == "layout").unwrap();
    assert!(lay["links"].as_array().unwrap().is_empty());
    assert_eq!(lay["loose"][0]["to"], json!({"at":[300.0, 300.0]}));
    let out = send(&mut s, json!({"cmd":"plug","id":"p","link":link,"end":"to","port":{"node":p,"port":"in"}}));
    assert_eq!(out[0]["type"], "ack", "{}", out[0]);
    let lay = out.iter().find(|v| v["type"] == "layout").unwrap();
    assert_eq!(lay["links"].as_array().unwrap().len(), 1);
    assert!(lay.get("loose").is_none(), "{lay}");
}

#[test]
fn set_taps_needs_confirm_reply() {
    let mut s = Session::default();
    first(&mut s, json!({"cmd":"new","id":"n","scenario":"sandbox"}));
    let bus = place(&mut s, "bus-48", 0.0);
    for (i, port) in ["out1", "out2"].iter().enumerate() {
        let sm = place(&mut s, "smelter", 200.0 + 200.0 * i as f64);
        ok(connect(&mut s, &bus, port, &sm, "pin"));
    }
    let out = send(&mut s, json!({"cmd":"set_taps","id":"t","node":bus,"side":"out","n":1}));
    assert_eq!(out[0]["code"], "needs-confirm", "{}", out[0]);
    assert_eq!(out[0]["links"].as_array().unwrap().len(), 1);
    let out = send(&mut s, json!({"cmd":"set_taps","id":"t2","node":bus,"side":"out","n":1,"force":true}));
    assert_eq!(out[0]["type"], "ack", "{}", out[0]);
    assert_eq!(out[0]["links"].as_array().unwrap().len(), 1);
    let lay = out.iter().find(|v| v["type"] == "layout").unwrap();
    let n = lay["nodes"].as_array().unwrap().iter().find(|v| v["id"] == bus.as_str()).unwrap();
    assert_eq!(n["taps"], json!({"inputs":4,"outputs":1}));
    assert_eq!(n["h"], 120.0);
}
