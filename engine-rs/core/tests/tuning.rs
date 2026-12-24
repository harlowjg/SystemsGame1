mod common;
use common::*;
use sg_core::catalog::Catalog;
use sg_core::error::ErrorCode;
use sg_core::machine::update_states_and_wear;
use sg_core::tuning::Tuning;
use sg_core::world::World;

const FILE: &str = "[tuning]\nwear_per_hour = 0.01\n[[kind]]\nkind = \"press\"\nparams = { watts = 200 }\nknobs = { speed = 0.5 }\n";

#[test]
fn defaults_match_constants() {
    let t = Tuning::default();
    assert_eq!(t.wear_per_hour, sg_core::machine::WEAR_PER_HOUR);
    assert_eq!(t.repair_fe_kg, sg_core::machine::REPAIR_FE_KG);
    assert_eq!(t.pipe_kg_min, sg_core::flow::PIPE_KG_MIN);
    assert_eq!(t.controller_w, sg_core::control::CONTROLLER_W);
    assert_eq!(t.goal_frames, sg_core::snapshot::SLICE_GOAL);
}

#[test]
fn override_param_and_global() {
    let mut w = world();
    let t = Tuning::from_toml(FILE, &Catalog::builtin()).unwrap();
    w.set_tuning(t);
    assert_eq!(w.catalog.get("press").unwrap().param("watts"), 200.0);
    let p = at(&mut w, "press");
    assert_eq!(w.nodes[&p].knobs["speed"], 0.5);
    power_on(&mut w, p);
    for _ in 0..1200 {
        update_states_and_wear(&mut w, 3.0);
    }
    assert!((w.nodes[&p].st.dur - (1.0 - 0.01)).abs() < 1e-9, "{}", w.nodes[&p].st.dur);
}

#[test]
fn bad_files_rejected() {
    let base = Catalog::builtin();
    let bad = [
        "[[kind]]\nkind = \"pres\"\nparams = { watts = 1 }\n",
        "[[kind]]\nkind = \"press\"\nparams = { wats = 1 }\n",
        "[[kind]]\nkind = \"press\"\nknobs = { sped = 1 }\n",
        "[tuning]\nwear_per_hour = -1\n",
        "[tuning]\npipe_kg_min = nan\n",
        "[tuning]\nwear_per_hr = 0.1\n",
        "[[kind]]\nkind = \"press\"\nparams = { watts = inf }\n",
        "not toml at all [",
    ];
    for f in bad {
        let e = Tuning::from_toml(f, &base).unwrap_err();
        assert_eq!(e.code, ErrorCode::BadRequest, "{f}");
        assert!(!e.message.is_empty());
    }
}

#[test]
fn tuning_survives_save_load() {
    let mut w = world();
    w.set_tuning(Tuning::from_toml(FILE, &Catalog::builtin()).unwrap());
    let b = World::load_json(&w.save_json()).unwrap();
    assert_eq!(b.catalog.get("press").unwrap().param("watts"), 200.0);
    assert_eq!(b.tuning.wear_per_hour, 0.01);
}

#[test]
fn old_save_loads_with_defaults() {
    let w = world();
    let mut v: serde_json::Value = serde_json::from_str(&w.save_json()).unwrap();
    v.as_object_mut().unwrap().remove("tuning");
    let b = World::load_json(&v.to_string()).unwrap();
    assert_eq!(b.tuning, Tuning::default());
}

#[test]
fn dump_round_trips() {
    let base = Catalog::builtin();
    let t = Tuning::from_toml(FILE, &base).unwrap();
    let d = Tuning::from_toml(&t.to_toml(&base), &base).unwrap();
    assert_eq!(d.apply(&base), t.apply(&base));
    assert_eq!(
        (d.wear_per_hour, d.repair_fe_kg, d.pipe_kg_min, d.controller_w, d.goal_frames),
        (t.wear_per_hour, t.repair_fe_kg, t.pipe_kg_min, t.controller_w, t.goal_frames)
    );
}

#[test]
fn goal_target_follows() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    w.set_tuning(Tuning::from_toml("[tuning]\ngoal_frames = 100\n", &Catalog::builtin()).unwrap());
    assert_eq!(w.goals[0].target, 100.0);
}

// The engine divides by these (or makes something from nothing at 0): 0 would fill frames and
// the CSV with NaN, so a balance file must keep them above 0.
#[test]
fn divisor_params_must_be_positive() {
    let base = Catalog::builtin();
    for (kind, p) in [("conv-12-48", "eff"), ("press", "cycle_s"), ("press", "kg_per"), ("battery", "wh"), ("assembler", "need")] {
        let f = format!("[[kind]]\nkind = \"{kind}\"\nparams = {{ {p} = 0 }}\n");
        let e = Tuning::from_toml(&f, &base).unwrap_err();
        assert_eq!(e.code, ErrorCode::BadRequest, "{f}");
        assert!(e.message.contains(&format!("{kind}.{p}")) && e.message.contains("> 0"), "{}", e.message);
    }
    // Other params may still be 0.
    Tuning::from_toml("[[kind]]\nkind = \"press\"\nparams = { watts = 0 }\n", &base).unwrap();
}
