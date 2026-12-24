//! Save files: `{"format":1, …world…}` as JSON.
use crate::error::SimError;
use crate::world::World;
use serde::Serialize;

pub const SAVE_FORMAT: u64 = 1;

#[derive(Serialize)]
struct SaveRef<'a> {
    format: u64,
    #[serde(flatten)]
    world: &'a World,
}

impl World {
    pub fn save_json(&self) -> String {
        serde_json::to_string(&SaveRef { format: SAVE_FORMAT, world: self }).expect("world serializes")
    }

    /// Build a world from a save. Malformed JSON or another format is a bad request.
    pub fn load_json(s: &str) -> Result<World, SimError> {
        let mut v: serde_json::Value =
            serde_json::from_str(s).map_err(|e| SimError::bad_request(format!("save is not valid JSON: {e}")))?;
        match v.get("format").and_then(|f| f.as_u64()) {
            Some(SAVE_FORMAT) => {}
            other => return Err(SimError::bad_request(format!("unsupported save format {other:?}"))),
        }
        v.as_object_mut().unwrap().remove("format");
        serde_json::from_value(v).map_err(|e| SimError::bad_request(format!("save is damaged: {e}")))
    }
}
