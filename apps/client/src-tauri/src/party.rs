//! The native player keeps synchronizing when the Android WebView is suspended.
//! Requests are single-flight. They never contain the stream or its headers.
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::sync::oneshot;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Correction {
    pub seek: Option<f64>,
    pub pause: Option<bool>,
    pub speed: Option<f64>,
}

#[derive(Clone, Copy)]
pub struct State {
    pub position: f64,
    pub paused: bool,
    pub speed: f64,
}

fn correction(local: State, remote: &Value, delay: f64) -> Option<Correction> {
    let paused = remote["paused"].as_bool()?;
    let speed = remote["speed"].as_f64()?;
    let position = remote["position"].as_f64()?;
    if !(0.25..=4.0).contains(&speed) || !(0.0..=86430.0).contains(&position) {
        return None;
    }
    let target = position + if paused { 0.0 } else { speed * delay.min(1.0) };
    let tolerance = if paused { 0.35 } else { 1.5 };
    Some(Correction {
        seek: ((local.position - target).abs() > tolerance).then_some(target),
        pause: (local.paused != paused).then_some(paused),
        speed: ((local.speed - speed).abs() > 0.01).then_some(speed),
    })
}

pub struct Party {
    code: String,
    account: String,
    control: bool,
    waiting: bool,
    revision: u64,
    seen: u64,
    history: Option<u64>,
    next: Instant,
    last_was_command: bool,
    pending: Option<oneshot::Receiver<(Value, Instant)>>,
    commands: std::collections::VecDeque<Value>,
    view: Option<Value>,
    roster: Value,
    closed: bool,
}

impl Party {
    pub fn new(extra: &Value, context: &Value) -> Option<Self> {
        let party = &extra["party"];
        let code = party["code"].as_str()?;
        if code.len() != 16
            || !code
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
        {
            return None;
        }
        let revision = party["revision"].as_u64().unwrap_or(0);
        Some(Self {
            code: code.into(),
            account: context["accountId"].as_str()?.into(),
            control: party["host"].as_bool()? && revision == 0,
            waiting: revision > 0,
            // A new player must first consume the authoritative position.
            revision: 0,
            seen: party["lastMessage"].as_u64().unwrap_or(0),
            history: None,
            next: Instant::now(),
            last_was_command: false,
            pending: None,
            commands: Default::default(),
            view: None,
            roster: Value::Null,
            closed: false,
        })
    }

    pub fn command(&mut self, data: &Value) {
        if self.closed {
            return;
        }
        let command = match data["action"].as_str() {
            Some("chat")
                if data["text"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 240) =>
            {
                json!({"action":"chat","text":data["text"]})
            }
            Some("control" | "kick")
                if data["target"]
                    .as_str()
                    .is_some_and(|s| s.len() == 16 && s.bytes().all(|c| c.is_ascii_hexdigit())) =>
            {
                json!({"action":data["action"],"target":data["target"]})
            }
            _ => {
                self.view = Some(json!({"error":true}));
                return;
            }
        };
        if self.commands.len() < 4 {
            self.commands.push_back(command);
        } else {
            self.view = Some(json!({"error":true}));
        }
    }

    pub fn take_view(&mut self) -> Option<Value> {
        self.view.take()
    }

    fn receive(&mut self, local: State, data: &Value, delay: f64) -> Option<Correction> {
        if data["code"] != self.code {
            self.view = Some(json!({"error":data["error"]==true,"offline":data["error"]!=true}));
            self.roster = Value::Null;
            return None;
        }
        let control = data["control"].as_bool().unwrap_or(data["host"] == true);
        let revision = data["revision"].as_u64().unwrap_or(0);
        let waiting = data["waiting"] == true;
        let follow = !control
            || waiting
            || self.waiting
            || control != self.control
            || self.revision != revision;
        self.control = control;
        self.waiting = waiting;
        self.revision = revision;
        let roster = json!({"host":data["host"],"me":data["me"],"participants":data["participants"],
            "waiting":waiting,"readyCount":data["readyCount"],"count":data["count"]});
        if self.roster != roster || data["messages"].is_array() {
            self.roster = roster.clone();
            let mut view = roster;
            if let Some(messages) = data["messages"].as_array() {
                view["messages"] = json!(messages);
                let notices: Vec<_> = messages
                    .iter()
                    .filter(|m| {
                        m["id"].as_u64().unwrap_or(0) > self.seen && m["author"] != data["me"]
                    })
                    .collect();
                view["notices"] = json!(notices);
                self.history = data["lastMessage"].as_u64();
                self.seen = self.history.unwrap_or(self.seen);
            }
            self.view = Some(view);
        }
        if follow {
            correction(local, data, delay)
        } else {
            None
        }
    }

    pub fn tick(&mut self, app: &tauri::AppHandle, local: State) -> Option<Correction> {
        if self.closed {
            return None;
        }
        let hold = (self.waiting && !local.paused).then_some(Correction {
            pause: Some(true),
            ..Default::default()
        });
        if let Some(rx) = self.pending.as_mut() {
            let response = match rx.try_recv() {
                Ok(pair) => pair,
                Err(oneshot::error::TryRecvError::Empty) => return hold,
                Err(_) => (Value::Null, Instant::now()),
            };
            self.pending = None;
            let (data, at) = response;
            if data["closed"] == true {
                self.closed = true;
                self.view = Some(json!({"closed":true}));
                let _ = app.emit("party-closed", &self.code);
                return None;
            }
            // Let mpv apply the correction before sampling another tick.
            return self.receive(local, &data, at.elapsed().as_secs_f64());
        }
        let mut body =
            if Instant::now() >= self.next && (self.last_was_command || self.commands.is_empty()) {
                self.next = Instant::now() + Duration::from_secs(1);
                let mut tick = json!({"action":"tick","revision":self.revision});
                if self.control && !self.waiting {
                    tick["position"] = json!(local.position);
                    tick["paused"] = json!(local.paused);
                    tick["speed"] = json!(local.speed);
                }
                tick
            } else if let Some(action) = self.commands.pop_front() {
                action
            } else {
                return hold;
            };
        body["code"] = json!(self.code);
        body["after"] = json!(self.history);
        let mutation = body["action"] != "tick";
        self.last_was_command = mutation;
        let app = app.clone();
        let account = self.account.clone();
        let (mut tx, rx) = oneshot::channel();
        self.pending = Some(rx);
        tauri::async_runtime::spawn(async move {
            let request = async {
                let raw = crate::secure_read(app, "session".into()).await.ok()??;
                let session: Value = serde_json::from_str(&raw).ok()?;
                if session["email"] != account {
                    return Some(json!({"closed":true}));
                }
                let token = session["token"].as_str()?.to_owned();
                match crate::network::api_request("/account/party", "POST", body, Some(token)).await
                {
                    Ok(data) => Some(data),
                    Err(error)
                        if matches!(error.status, 401 | 404)
                            || (error.status == 403 && !mutation) =>
                    {
                        Some(json!({"closed":true}))
                    }
                    _ => None,
                }
            };
            tokio::select! {
                _=tx.closed()=>(),
                response=tokio::time::timeout(Duration::from_secs(4),request)=>{
                    let value=response.ok().flatten().unwrap_or_else(||json!({"error":mutation}));
                    let _=tx.send((value,Instant::now()));
                }
            }
        });
        hold
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn readiness_release_and_handoff_apply_state_before_reporting_local_pause() {
        let config =
            json!({"party":{"host":true,"code":"abcdefghijklmnop","revision":1,"lastMessage":1}});
        let mut p = Party::new(&config, &json!({"accountId":"fixture"})).unwrap();
        let local = State {
            position: 12.,
            paused: true,
            speed: 1.,
        };
        let mut remote = json!({"code":"abcdefghijklmnop","me":"a","control":true,"host":true,"revision":1,"waiting":true,
            "position":12.0,"paused":true,"speed":1.0,"messages":[{"id":1,"author":"b"},{"id":2,"author":"a"},{"id":3,"author":"b"}],"lastMessage":3});
        assert_eq!(p.receive(local, &remote, 0.), Some(Correction::default()));
        let view = p.take_view().unwrap();
        assert_eq!(view["notices"], json!([{"id":3,"author":"b"}]));
        assert!(view.get("code").is_none());
        remote["revision"] = json!(2);
        remote["waiting"] = json!(false);
        remote["paused"] = json!(false);
        assert_eq!(p.receive(local, &remote, 0.).unwrap().pause, Some(false));
        assert_eq!(p.take_view().unwrap()["notices"], json!([]));
        assert!(p.receive(local, &remote, 0.).is_none());
        remote["revision"] = json!(3);
        remote["control"] = json!(false);
        remote["position"] = json!(51.);
        assert_eq!(p.receive(local, &remote, 0.).unwrap().seek, Some(51.));
        p.command(&json!({"action":"tick","code":"forged"}));
        p.command(&json!({"action":"chat","code":"forged","text":"Hello!"}));
        assert_eq!(p.commands.len(), 1);
        assert_eq!(
            p.commands.front().unwrap(),
            &json!({"action":"chat","text":"Hello!"})
        );
    }

    #[test]
    fn host_controls_play_pause_rate_and_seek_without_jitter() {
        let local = State {
            position: 100.0,
            paused: false,
            speed: 1.0,
        };
        let remote = json!({"position":100.5,"paused":false,"speed":1});
        assert_eq!(correction(local, &remote, 0.2), Some(Correction::default()));
        let stopped = json!({"position":42.0,"paused":true,"speed":1.25});
        assert_eq!(
            correction(local, &stopped, 0.5),
            Some(Correction {
                seek: Some(42.0),
                pause: Some(true),
                speed: Some(1.25)
            })
        );
        assert_eq!(
            correction(
                State {
                    paused: true,
                    ..local
                },
                &remote,
                0.1
            )
            .unwrap()
            .pause,
            Some(false)
        );
        assert!(correction(local, &json!({"position":-3,"paused":true,"speed":1}), 0.0).is_none());
        assert!(Party::new(&Value::Null, &Value::Null).is_none());
    }
}
