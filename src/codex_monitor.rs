use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};

pub(crate) const SOURCE: &str = "lumiisle.codex-monitor";
const LINK_MS: i64 = 20_000;
const TASK_MS: i64 = 120_000;

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
enum Phase {
    Running,
    Completed,
    Aborted,
    Unknown,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Message {
    instance_id: String,
    last_seen_at: i64,
    source: String,
    session_id: Option<String>,
    turn_id: Option<String>,
    updated_at: Option<i64>,
    state: Option<Phase>,
}

fn valid(id: &str) -> bool {
    (1..=48).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

#[cfg(test)]
#[test]
fn codex_monitor_link_and_task_expire_independently() {
    let mut store = Store::default();
    let link = |at, source: &str| {
        serde_json::from_value(json!({"instanceId":"i","lastSeenAt":at,"source":source})).unwrap()
    };
    let task = |at, turn: &str, state: &str, source: &str| {
        serde_json::from_value(json!({"instanceId":"i","sessionId":"s","turnId":turn,"updatedAt":at,"lastSeenAt":at,"state":state,"source":source})).unwrap()
    };
    store.receive(link(0, "connect"), 0).unwrap();
    store
        .receive(task(1, "t", "Running", "onStatus"), 1)
        .unwrap();
    assert!(store
        .receive(task(2, "t", "Completed", "onStatus"), 2)
        .is_err());
    for t in (5000..=125000).step_by(5000) {
        store.receive(link(t, "heartbeat"), t).unwrap();
    }
    let snapshot = store.snapshot(125000).unwrap();
    assert_eq!(snapshot["connected"], true);
    assert_eq!(snapshot["sessions"][0]["state"], "Unknown");
    store
        .receive(task(126000, "t", "Running", "activity"), 126000)
        .unwrap();
    assert_eq!(
        store.snapshot(126000).unwrap()["sessions"][0]["state"],
        "Running"
    );
    let offline = store.snapshot(146000).unwrap();
    assert_eq!(offline["connected"], false);
    assert_eq!(offline["sessions"][0]["state"], "Unknown");
    assert_eq!(offline["events"], json!([]));
    store.receive(link(147000, "connect"), 147000).unwrap();
    assert_eq!(
        store.snapshot(147000).unwrap()["sessions"][0]["state"],
        "Unknown"
    );
    store
        .receive(task(148000, "new", "Running", "onStatus"), 148000)
        .unwrap();
    store
        .receive(task(149000, "t", "Completed", "turn/complete"), 149000)
        .unwrap();
    assert_eq!(
        store.snapshot(149000).unwrap()["sessions"][0]["state"],
        "Running"
    );
}

#[derive(Default)]
pub(super) struct Store {
    links: HashMap<String, i64>,
    rows: HashMap<(String, String), Message>,
    recent: VecDeque<(String, String, String)>,
    events: VecDeque<Value>,
    pub(super) dirty: bool,
}

impl Store {
    fn disconnect(&mut self, instance: &str) {
        self.links.remove(instance);
        self.events.retain(|e| e["instanceId"] != instance);
        for row in self.rows.values_mut().filter(|r| r.instance_id == instance) {
            row.state = Some(Phase::Unknown);
        }
        self.dirty = true;
    }

    pub(super) fn expire(&mut self, now: i64) {
        let expired: Vec<_> = self
            .links
            .iter()
            .filter(|(_, t)| now - **t >= LINK_MS || now < **t)
            .map(|(id, _)| id.clone())
            .collect();
        for id in expired {
            self.disconnect(&id);
        }
        for row in self.rows.values_mut() {
            if row.state == Some(Phase::Running) && now - row.last_seen_at >= TASK_MS {
                row.state = Some(Phase::Unknown);
                self.dirty = true;
            }
        }
        self.events
            .retain(|e| now - e["lastSeenAt"].as_i64().unwrap_or(0) < LINK_MS);
    }

    pub(super) fn receive(&mut self, msg: Message, now: i64) -> Result<(), &'static str> {
        use Phase::*;
        let id = &msg.instance_id;
        if !valid(id) || id.len() > 16 || !(now - 5000..=now + 1000).contains(&msg.last_seen_at) {
            return Err("invalid_monitor");
        }
        self.expire(now);
        if msg.source == "connect" || msg.source == "heartbeat" {
            if msg.state.is_some()
                || msg.updated_at.is_some()
                || msg.session_id.is_some()
                || msg.turn_id.is_some()
            {
                return Err("invalid_monitor");
            }
            if msg.source == "connect" {
                if self.links.len() >= 16 && !self.links.contains_key(id) {
                    return Err("busy");
                }
                self.disconnect(id);
            } else if !self.links.contains_key(id) {
                return Err("reconnect");
            }
            self.links.insert(id.clone(), now);
            return Ok(());
        }
        let (Some(session), Some(turn), Some(state), Some(at)) =
            (&msg.session_id, &msg.turn_id, msg.state, msg.updated_at)
        else {
            return Err("invalid_monitor");
        };
        if !self.links.contains_key(id)
            || !valid(session)
            || !valid(turn)
            || !(now - 20000..=now + 1000).contains(&at)
            || !matches!(
                (state, msg.source.as_str()),
                (Running, "onStatus" | "activity")
                    | (Completed, "turn/complete")
                    | (Aborted, "turn/aborted")
                    | (Unknown, "onStatus")
            )
        {
            return Err("invalid_monitor");
        }
        let key = (id.clone(), session.clone());
        let triple = (id.clone(), session.clone(), turn.clone());
        if self.recent.contains(&triple) {
            return Ok(());
        }
        if let Some(prev) = self.rows.get(&key) {
            if prev.updated_at > Some(at) {
                return Ok(());
            }
            if prev.turn_id != msg.turn_id {
                if !matches!(state, Running) && prev.state == Some(Running) {
                    return Ok(());
                }
                self.recent
                    .push_back((id.clone(), session.clone(), prev.turn_id.clone().unwrap()));
            } else if prev.state == Some(state) && prev.updated_at == Some(at) {
                return Ok(());
            }
        } else if self.rows.len() >= 64 {
            let Some(old) = self
                .rows
                .iter()
                .filter(|(_, r)| r.state != Some(Running))
                .min_by_key(|(_, r)| r.updated_at)
                .map(|(k, _)| k.clone())
            else {
                return Err("busy");
            };
            self.rows.remove(&old);
        }
        if matches!(state, Completed | Aborted) {
            self.recent.push_back(triple);
        }
        while self.recent.len() > 256 {
            self.recent.pop_front();
        }
        if matches!(state, Completed | Aborted) || (state == Running && msg.source == "onStatus") {
            let mut event = json!(msg);
            event["id"] = json!(format!(
                "{id}:{session}:{turn}:{}",
                event["state"].as_str().unwrap()
            ));
            if self.events.len() == 32 {
                self.events.pop_front();
            }
            self.events.push_back(event);
        }
        self.rows.insert(key, msg);
        self.dirty = true;
        Ok(())
    }

    pub(super) fn snapshot(&mut self, now: i64) -> Option<Value> {
        self.expire(now);
        if !std::mem::take(&mut self.dirty) {
            return None;
        }
        let mut rows: Vec<_> = self.rows.values().collect();
        rows.sort_by_key(|r| {
            (
                r.state != Some(Phase::Running),
                std::cmp::Reverse(r.updated_at),
            )
        });
        Some(
            json!({"connected": !self.links.is_empty(), "sessions":rows,"events":self.events, "at":now}),
        )
    }
}
