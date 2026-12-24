use sg_core::time::{Clock, Env, GAME_S_PER_TICK, TICKS_PER_REAL_S};

fn clock_at(h: f64) -> Clock {
    Clock { game_s: h * 3600.0 }
}

#[test]
fn starts_day1_0600() {
    let c = Clock::default();
    assert_eq!(c.day(), 1);
    assert_eq!(c.hhmm(), (6, 0));
}

#[test]
fn tick_is_3_game_seconds() {
    assert_eq!(GAME_S_PER_TICK, 3.0);
    assert_eq!(TICKS_PER_REAL_S, 20);
    let mut c = Clock::default();
    for _ in 0..20 {
        c.advance();
    }
    assert_eq!(c.hhmm(), (6, 1));
}

#[test]
fn sun_zero_at_night() {
    let mut e = Env::default();
    for h in [0.0, 5.0 + 59.0 / 60.0, 18.0, 23.0] {
        e.update(&clock_at(h), 1);
        assert!(e.sun.abs() < 1e-9, "sun at {h} = {}", e.sun);
    }
}

#[test]
fn sun_peak_noon() {
    let mut e = Env::default();
    e.update(&clock_at(12.0), 1);
    assert!((e.sun - 1.0).abs() < 1e-9);
}

#[test]
fn wind_in_range_and_deterministic() {
    let sample = |seed: u64| -> Vec<f64> {
        let mut e = Env::default();
        let mut c = Clock::default();
        (0..1000)
            .map(|_| {
                for _ in 0..60 {
                    c.advance();
                }
                e.update(&c, seed);
                e.wind
            })
            .collect()
    };
    let a = sample(1);
    assert!(a.iter().all(|w| (0.0..=1.0).contains(w)));
    assert_eq!(a, sample(1));
    assert_ne!(a, sample(2));
}

#[test]
fn wind_is_smooth() {
    let mut e = Env::default();
    let mut c = Clock::default();
    e.update(&c, 7);
    let mut last = e.wind;
    for _ in 0..20_000 {
        c.advance();
        e.update(&c, 7);
        assert!((e.wind - last).abs() < 0.01);
        last = e.wind;
    }
}
