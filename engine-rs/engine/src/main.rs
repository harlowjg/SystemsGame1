//! systems-engine: protocol 1 over stdin/stdout (logs on stderr only).
use sg_engine::session::Session;
use std::io::{BufRead, Write};
use std::sync::mpsc::{self, TryRecvError};
use std::time::{Duration, Instant};

fn write_all(out: &mut impl Write, values: &[serde_json::Value]) {
    for v in values {
        let _ = writeln!(out, "{v}");
    }
    let _ = out.flush();
}

fn main() {
    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            match line {
                Ok(l) => {
                    if tx.send(l).is_err() {
                        break;
                    }
                }
                Err(e) => {
                    eprintln!("stdin: {e}");
                    break;
                }
            }
        }
    });
    let mut session = Session::new();
    let stdout = std::io::stdout();
    let mut last = Instant::now();
    eprintln!("systems-engine {} ready", env!("CARGO_PKG_VERSION"));
    loop {
        loop {
            match rx.try_recv() {
                Ok(line) => {
                    let replies = session.handle_line(line.trim_end_matches('\r'));
                    write_all(&mut stdout.lock(), &replies);
                    if session.quit {
                        return;
                    }
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return,
            }
        }
        let now = Instant::now();
        let ms = now.duration_since(last).as_millis() as u64;
        if ms > 0 {
            last += Duration::from_millis(ms);
            let frames = session.advance(ms.min(1000));
            write_all(&mut stdout.lock(), &frames);
        }
        std::thread::sleep(Duration::from_millis(16));
    }
}
