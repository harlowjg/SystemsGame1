//! Errors returned by world commands; codes match the protocol.
use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    BadRequest,
    Refused,
    NotFound,
    Io,
    Engine,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SimError {
    pub code: ErrorCode,
    pub message: String,
}

impl SimError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        SimError { code, message: message.into() }
    }
    pub fn refused(m: impl Into<String>) -> Self { Self::new(ErrorCode::Refused, m) }
    pub fn not_found(m: impl Into<String>) -> Self { Self::new(ErrorCode::NotFound, m) }
    pub fn bad_request(m: impl Into<String>) -> Self { Self::new(ErrorCode::BadRequest, m) }
}

impl fmt::Display for SimError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}: {}", self.code, self.message)
    }
}

impl std::error::Error for SimError {}
