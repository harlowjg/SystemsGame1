//! Set-aside lines: unplugged at one or both ends. They live in `World.loose`, outside
//! `World.links`, so power, flow and belt code never see them (they carry nothing and belt items
//! on them stay put); a plugged end still holds its port.
use crate::catalog::{Dir, LinkKind};
use crate::error::SimError;
use crate::ids::LinkId;
use crate::items::BeltItem;
use crate::world::{path_length, stub, PortRef, World, MAX_COORD};
use serde::{Deserialize, Serialize};

/// One end of a set-aside line: plugged into a port, or free at a point (world px).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum End {
    Port(PortRef),
    At([f64; 2]),
}

impl End {
    pub fn port(&self) -> Option<&PortRef> {
        match self {
            End::Port(p) => Some(p),
            End::At(_) => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndName {
    From,
    To,
}

impl EndName {
    pub fn parse(s: &str) -> Option<EndName> {
        match s {
            "from" => Some(EndName::From),
            "to" => Some(EndName::To),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LooseLine {
    pub id: LinkId,
    pub kind: LinkKind,
    pub from: End,
    pub to: End,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<BeltItem>,
    pub path: Vec<f64>,
    /// Cables: the voltage of the port it was last plugged into (for its bands).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volts: Option<u32>,
}

impl LooseLine {
    fn end_mut(&mut self, e: EndName) -> &mut End {
        match e {
            EndName::From => &mut self.from,
            EndName::To => &mut self.to,
        }
    }

    pub fn touches(&self, node: crate::ids::NodeId) -> bool {
        [&self.from, &self.to].iter().any(|e| e.port().is_some_and(|p| p.node == node))
    }

    /// Swap the ends: bend points run the other way, belt items keep their place on the line.
    fn reverse(&mut self) {
        std::mem::swap(&mut self.from, &mut self.to);
        self.via.reverse();
        let len = path_length(&self.path);
        self.items.reverse();
        for it in &mut self.items {
            it.pos = (len - it.pos).max(0.0);
        }
    }
}

impl World {
    /// A port already has a line: a normal one, or the plugged end of a set-aside one.
    pub fn port_taken(&self, r: &PortRef) -> bool {
        self.link_at(r).is_some() || self.loose.values().any(|l| l.from.port() == Some(r) || l.to.port() == Some(r))
    }

    /// The line `id` as a set-aside line (a copy; normal lines keep both ends plugged).
    fn as_loose(&self, id: LinkId) -> Result<LooseLine, SimError> {
        if let Some(l) = self.loose.get(&id) {
            return Ok(l.clone());
        }
        let l = self.links.get(&id).ok_or_else(|| SimError::not_found(format!("no link {id}")))?;
        let volts = if l.kind == LinkKind::Cable { self.port_def(&l.from)?.volts } else { None };
        Ok(LooseLine {
            id,
            kind: l.kind,
            from: End::Port(l.from.clone()),
            to: End::Port(l.to.clone()),
            via: l.via.clone(),
            items: l.items.clone(),
            path: l.path.clone(),
            volts,
        })
    }

    /// Free one end of a line at `at` (or move an end that is already free). A normal line
    /// becomes a set-aside line with the same id, bend points and items.
    pub fn unplug(&mut self, id: LinkId, end: EndName, at: [f64; 2]) -> Result<(), SimError> {
        if at.iter().any(|v| !v.is_finite() || v.abs() > MAX_COORD) {
            return Err(SimError::bad_request(format!("x and y must be finite numbers within ±{MAX_COORD}")));
        }
        let mut line = self.as_loose(id)?;
        *line.end_mut(end) = End::At(at);
        line.path = self.loose_path(&line);
        self.links.remove(&id);
        self.loose.insert(id, line);
        Ok(())
    }

    /// Plug one end of a line into `port`. With the other end free, any port of the line's kind
    /// that is free takes it; with both ends plugged, the line must pass every connect check and
    /// becomes a normal line again (same id, bend points, items clamped to the new length).
    /// An end that lands the wrong way round (start on an input, finish on an output) turns the
    /// line around. All or nothing: on refusal the world is unchanged.
    pub fn plug(&mut self, id: LinkId, end: EndName, port: PortRef) -> Result<(), SimError> {
        let mut line = self.as_loose(id)?;
        let pd = self.port_def(&port)?.clone();
        if !self.port_active(&port) {
            return Err(SimError::refused(format!("{}.{} is not an active tap (add taps on the bus bar)", port.node, port.port)));
        }
        if pd.kind != line.kind {
            return Err(SimError::refused(format!("can't plug a {:?} line into a {:?} port", line.kind, pd.kind).to_lowercase()));
        }
        *line.end_mut(end) = End::Port(port.clone());
        let dir = |e: &End| e.port().and_then(|p| self.port_def(p).ok()).map(|d| d.dir);
        if dir(&line.from) == Some(Dir::In) || dir(&line.to) == Some(Dir::Out) {
            line.reverse();
        }
        let mut trial = self.clone();
        trial.links.remove(&id);
        trial.loose.remove(&id);
        if let (End::Port(f), End::Port(t)) = (&line.from, &line.to) {
            let next = trial.next_link;
            let made = trial.connect(f.clone(), t.clone())?;
            let mut l = trial.links.remove(&made).expect("just connected");
            l.id = id;
            l.items = std::mem::take(&mut line.items);
            trial.links.insert(id, l);
            trial.next_link = next;
            trial.set_route(id, line.via)?;
        } else {
            let fans_out = pd.kind == LinkKind::Data && pd.dir == Dir::Out;
            if !fans_out && trial.port_taken(&port) {
                return Err(SimError::refused(format!("{}.{} is already connected", port.node, port.port)));
            }
            if pd.kind == LinkKind::Cable {
                line.volts = pd.volts;
            }
            line.path = trial.loose_path(&line);
            trial.loose.insert(id, line);
        }
        *self = trial;
        Ok(())
    }

    /// A set-aside line's drawn path: each end (a port, with its stub, or a free point) joined
    /// through the bend points with right-angle elbows.
    pub(crate) fn loose_path(&self, line: &LooseLine) -> Vec<f64> {
        let mut pts: Vec<(f64, f64)> = vec![];
        let at_port = |p: &PortRef| {
            let q = self.port_pos(p);
            (q, stub(q, self.port_def(p).expect("plugged ports exist").side))
        };
        match &line.from {
            End::Port(p) => {
                let (q, s) = at_port(p);
                pts.extend([q, s]);
            }
            End::At(a) => pts.push((a[0], a[1])),
        }
        pts.extend(line.via.iter().map(|v| (v[0], v[1])));
        match &line.to {
            End::Port(p) => {
                let (q, s) = at_port(p);
                pts.extend([s, q]);
            }
            End::At(a) => pts.push((a[0], a[1])),
        }
        let mut out: Vec<(f64, f64)> = vec![pts[0]];
        for &q in &pts[1..] {
            let p = *out.last().unwrap();
            if p.0 != q.0 && p.1 != q.1 {
                out.push((q.0, p.1));
            }
            if p != q {
                out.push(q);
            }
        }
        out.iter().flat_map(|p| [p.0, p.1]).collect()
    }
}
