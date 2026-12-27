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

fn party_token<'a>(session: &'a Value, account: &str) -> Option<&'a str> {
    if session["email"] != account || session["pendingLogout"] == true {
        return None;
    }
    session["token"].as_str().filter(|token| !token.is_empty())
}

const MAX_COMMANDS: usize = 4;

pub struct Party {
    code: String,
    account: String,
    epoch: u64,
    last_reaction: u64,
    reduce_motion: bool,
    next_video: Option<String>,
    automatic: bool,
    advanced: bool,
    can_switch: bool,
    transition: Option<String>,
    control: bool,
    waiting: bool,
    revision: u64,
    seen: u64,
    history: Option<u64>,
    next: Instant,
    last_was_command: bool,
    pending: Option<oneshot::Receiver<(Value, Instant, u64)>>,
    round_trip: Option<u64>,
    commands: std::collections::VecDeque<Value>,
    view: Option<Value>,
    roster: Value,
    closed: bool,
    disconnected: bool,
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
            epoch: party["epoch"].as_u64().unwrap_or(0),
            last_reaction: party["lastReaction"].as_u64().unwrap_or(0),
            reduce_motion: extra["reduceMotion"] == true,
            next_video: extra["nextVideoId"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(str::to_owned),
            automatic: party["autoNext"] == true,
            advanced: false,
            can_switch: party["canSwitch"] == true,
            transition: None,
            control: party["host"].as_bool()? && revision == 0,
            waiting: revision > 0,
            // A new player must first consume the authoritative position.
            revision: 0,
            seen: party["lastMessage"].as_u64().unwrap_or(0),
            history: None,
            next: Instant::now(),
            last_was_command: false,
            pending: None,
            round_trip: None,
            commands: Default::default(),
            view: None,
            roster: Value::Null,
            closed: false,
            disconnected: false,
        })
    }

    pub fn command(&mut self, data: &Value) {
        if self.closed {
            return;
        }
        let command = match data["action"].as_str() {
            Some("react")
                if !self.waiting
                    && matches!(
                        data["emoji"].as_str(),
                        Some("❤️" | "😂" | "😮" | "😢" | "👏" | "🔥")
                    ) =>
            {
                json!({"action":"react","emoji":data["emoji"]})
            }
            Some("next" | "episode") if self.can_switch && self.control && !self.waiting => {
                let id = if data["action"] == "episode" {
                    data["videoId"].as_str()
                } else {
                    self.next_video.as_deref()
                };
                let Some(id) = id.filter(|s| !s.is_empty() && s.len() <= 256) else {
                    return;
                };
                if self.commands.iter().any(|c| c["action"] == "next") {
                    return;
                }
                json!({"action":"next","videoId":id,"revision":self.revision})
            }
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
        if self.commands.len() < MAX_COMMANDS {
            self.commands.push_back(command);
        } else {
            self.view = Some(json!({"error":true}));
        }
    }

    // A remote "next" obeys the same authority as the local controls. A
    // closed party releases the local player back to standalone playback.
    #[cfg(target_os = "windows")]
    pub fn request_remote_next(&mut self) -> bool {
        if self.closed {
            return false;
        }
        self.command(&json!({"action":"next"}));
        true
    }

    pub fn take_view(&mut self) -> Option<Value> {
        self.view.take()
    }

    pub fn take_transition(&mut self) -> Option<String> {
        self.transition.take()
    }

    // At EOF the controller advances once. Followers stay connected even if
    // their version of the episode is a few seconds shorter.
    pub fn hold_end(&mut self) -> bool {
        if self.closed || !self.can_switch || self.next_video.is_none() {
            return false;
        }
        if self.control && !self.waiting && self.automatic && !self.advanced {
            // Re-evaluate only if the command has never entered the queue.
            // A sent command with an uncertain response must not be replayed.
            if self.commands.len() < MAX_COMMANDS {
                self.command(&json!({"action":"next"}));
            }
            self.advanced = self.commands.iter().any(|c| c["action"] == "next");
        }
        true
    }

    fn receive(&mut self, local: State, data: &Value, delay: f64) -> Option<Correction> {
        if data["code"] != self.code {
            if data["error"] != true {
                self.disconnected = true;
            }
            self.view = Some(json!({"error":data["error"]==true,"offline":data["error"]!=true}));
            self.roster = Value::Null;
            return None;
        }
        if data["epoch"].as_u64().unwrap_or(0) > self.epoch {
            if let Some(video) = data["videoId"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 256)
            {
                self.transition = Some(video.to_owned());
                self.commands.clear();
                self.closed = true;
                return Some(Correction {
                    pause: Some(true),
                    ..Default::default()
                });
            }
            return None;
        }
        self.can_switch = data["canSwitch"] == true;
        let control = data["control"].as_bool().unwrap_or(data["host"] == true);
        let revision = data["revision"].as_u64().unwrap_or(0);
        let waiting = data["waiting"] == true;
        let recovered = std::mem::take(&mut self.disconnected);
        let follow = recovered
            || !control
            || waiting
            || self.waiting
            || control != self.control
            || self.revision != revision;
        self.control = control;
        self.waiting = waiting;
        self.revision = revision;
        let mut reactions = Vec::new();
        for r in data["reactions"].as_array().into_iter().flatten().take(32) {
            let id = r["id"].as_u64().unwrap_or(0);
            if id > self.last_reaction
                && matches!(
                    r["emoji"].as_str(),
                    Some("❤️" | "😂" | "😮" | "😢" | "👏" | "🔥")
                )
            {
                reactions.push(json!({"id":id,"emoji":r["emoji"]}));
                self.last_reaction = id;
            }
        }
        self.last_reaction = self
            .last_reaction
            .max(data["lastReaction"].as_u64().unwrap_or(0));
        let roster = json!({"host":data["host"],"me":data["me"],"participants":data["participants"],
            "canChoose":self.can_switch && control && !waiting,
            "canAdvance":self.can_switch && control && !waiting && self.next_video.is_some(),
            "reduceMotion":self.reduce_motion,
            "reconnected":recovered,"waiting":waiting,"readyCount":data["readyCount"],"count":data["count"]});
        if self.roster != roster || data["messages"].is_array() || !reactions.is_empty() {
            self.roster = roster.clone();
            let mut view = roster;
            if !reactions.is_empty() {
                view["reactions"] = json!(reactions);
            }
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
                Err(_) => (Value::Null, Instant::now(), 0),
            };
            self.pending = None;
            let (data, at, ms) = response;
            self.round_trip = (ms > 0).then_some(ms);
            if data["closed"] == true {
                self.closed = true;
                self.view = Some(json!({"closed":true}));
                let _ = app.emit("party-closed", &self.code);
                return None;
            }
            // Let mpv apply the correction before sampling another tick.
            return self.receive(
                local,
                &data,
                at.elapsed().as_secs_f64() + ms.min(1000) as f64 / 2000.,
            );
        }
        let mut body = if Instant::now() >= self.next
            && (self.last_was_command || self.commands.is_empty())
        {
            self.next = Instant::now() + Duration::from_secs(1);
            let mut tick = json!({"action":if self.disconnected{"status"}else{"tick"},"revision":self.revision});
            if self.control && !self.waiting && !self.disconnected {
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
        if let Some(ms) = self.round_trip {
            body["rtt"] = json!(ms)
        }
        body["code"] = json!(self.code);
        body["protocol"] = json!(3);
        body["epoch"] = json!(self.epoch);
        body["afterReaction"] = json!(self.last_reaction);
        body["after"] = json!(self.history);
        let mutation = body["action"] != "tick" && body["action"] != "status";
        self.last_was_command = mutation;
        let app = app.clone();
        let account = self.account.clone();
        let (mut tx, rx) = oneshot::channel();
        self.pending = Some(rx);
        tauri::async_runtime::spawn(async move {
            let sent = Instant::now();
            let request = async {
                // An unavailable vault is transient. A successful read with
                // no session or an explicitly cleared session ends the party.
                let Some(raw) = crate::secure_read(app, "session".into()).await.ok()? else {
                    return Some(json!({"closed":true}));
                };
                let session: Value = serde_json::from_str(&raw).ok()?;
                let Some(token) = party_token(&session, &account).map(str::to_owned) else {
                    return Some(json!({"closed":true}));
                };
                let reconnect = if !mutation {
                    Some(json!({"action":"join","protocol":3,"code":body["code"]}))
                } else {
                    None
                };
                match crate::network::api_request(
                    "/account/party",
                    "POST",
                    body,
                    Some(token.clone()),
                )
                .await
                {
                    Ok(data) => Some(data),
                    Err(error) if error.status == 403 && reconnect.is_some() => {
                        // Only restore expired membership. The API still checks kicks, privacy and capacity.
                        match crate::network::api_request(
                            "/account/party",
                            "POST",
                            reconnect?,
                            Some(token),
                        )
                        .await
                        {
                            Ok(data) => Some(data),
                            Err(e) if matches!(e.status, 401 | 403 | 404 | 409) => {
                                Some(json!({"closed":true}))
                            }
                            _ => None,
                        }
                    }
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
                    let elapsed=sent.elapsed().as_millis().clamp(1,10000) as u64;
                    let _=tx.send((value,Instant::now(),elapsed));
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
    fn reactions_are_ephemeral_and_episode_changes_are_authoritative() {
        let config = json!({"party":{"host":true,"code":"abcdefghijklmnop","revision":1,"lastReaction":3,
            "epoch":2,"autoNext":true,"canSwitch":true},"nextVideoId":"s2","reduceMotion":true});
        let mut p = Party::new(&config, &json!({"accountId":"fixture"})).unwrap();
        let local = State {
            position: 60.,
            paused: false,
            speed: 1.,
        };
        let mut snapshot = json!({"code":"abcdefghijklmnop","host":true,"control":true,"revision":7,"epoch":2,
            "canSwitch":true,"waiting":false,"position":60.0,"paused":false,"speed":1.0,
            "reactions":[{"id":3,"emoji":"👏"},{"id":4,"emoji":"🔥"},{"id":5,"emoji":"no"}],"lastReaction":5});
        p.receive(local, &snapshot, 0.);
        let view = p.take_view().unwrap();
        assert_eq!(view["reactions"], json!([{"id":4,"emoji":"🔥"}]));
        assert_eq!(view["canAdvance"], true);
        assert_eq!(view["reduceMotion"], true);
        p.receive(local, &snapshot, 0.);
        assert!(p.take_view().is_none());
        p.command(&json!({"action":"react","emoji":"script"}));
        assert!(p.commands.is_empty());
        p.command(&json!({"action":"react","emoji":"😂","url":"forbidden"}));
        assert_eq!(
            p.commands.pop_front().unwrap(),
            json!({"action":"react","emoji":"😂"})
        );
        assert!(p.hold_end());
        assert!(p.hold_end());
        assert_eq!(p.commands.len(), 1);
        assert_eq!(
            p.commands.pop_front().unwrap(),
            json!({"action":"next","videoId":"s2","revision":7})
        );
        snapshot["epoch"] = json!(3);
        snapshot["videoId"] = json!("s2");
        snapshot["position"] = json!(0);
        let change = p.receive(local, &snapshot, 0.).unwrap();
        assert_eq!(change.pause, Some(true));
        assert_eq!(change.seek, None);
        assert_eq!(p.take_transition().as_deref(), Some("s2"));
        assert!(p.take_transition().is_none());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn remote_next_cannot_bypass_authority_or_restart_a_closed_party() {
        let config = json!({"party":{"host":false,"code":"abcdefghijklmnop","canSwitch":true},"nextVideoId":"s2"});
        let mut p = Party::new(&config, &json!({"accountId":"local-test"})).unwrap();
        assert!(p.request_remote_next());
        assert!(p.commands.is_empty());
        p.control = true;
        p.waiting = true;
        assert!(p.request_remote_next());
        assert!(p.commands.is_empty());
        p.waiting = false;
        p.revision = 13;
        assert!(p.request_remote_next());
        assert_eq!(
            p.commands.pop_front().unwrap(),
            json!({"action":"next","videoId":"s2","revision":13})
        );
        p.closed = true;
        assert!(!p.request_remote_next());
        assert!(p.commands.is_empty());
    }
    #[test]
    fn full_chat_queue_only_defers_the_automatic_next_until_a_slot_is_available() {
        let config = json!({"party":{"host":true,"code":"abcdefghijklmnop","canSwitch":true,"autoNext":true},"nextVideoId":"s2"});
        let mut p = Party::new(&config, &json!({"accountId":"test"})).unwrap();
        for _ in 0..4 {
            p.command(&json!({"action":"chat","text":"a"}));
        }
        assert!(p.hold_end());
        assert_eq!(p.commands.len(), 4);
        assert!(!p.advanced);
        p.commands.pop_front();
        assert!(p.hold_end());
        assert_eq!(p.commands.len(), 4);
        assert_eq!(p.commands.back().unwrap()["action"], "next");
        assert!(p.advanced);
        p.commands.clear();
        assert!(p.hold_end());
        assert!(p.commands.is_empty());
    }
    #[test]
    fn logout_and_account_changes_discard_the_party_credential() {
        for session in [
            json!({"token":"","email":"test"}),
            json!({"token":"test","email":"other"}),
            json!({"token":"test","email":"test","pendingLogout":true}),
        ] {
            assert!(party_token(&session, "test").is_none());
        }
        assert_eq!(
            party_token(&json!({"token":"test","email":"test"}), "test"),
            Some("test")
        );
    }
    #[test]
    fn followers_wait_at_end_without_sending_a_next_command() {
        let config = json!({"party":{"host":false,"code":"abcdefghijklmnop","autoNext":true,"canSwitch":true},"nextVideoId":"ep2"});
        let mut p = Party::new(&config, &json!({"accountId":"guest"})).unwrap();
        p.command(&json!({"action":"next"}));
        assert!(p.hold_end());
        assert!(p.commands.is_empty());
        p.closed = true;
        assert!(!p.hold_end());
    }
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
    fn host_resyncs_to_the_room_after_an_interruption_even_at_the_same_revision() {
        let config = json!({"party":{"host":true,"code":"abcdefghijklmnop","revision":1}});
        let mut party = Party::new(&config, &json!({"accountId":"fixture"})).unwrap();
        let local = State {
            position: 100.,
            paused: false,
            speed: 1.,
        };
        let room = json!({"code":"abcdefghijklmnop","control":true,"revision":1,"waiting":false,
          "position":42.0,"paused":true,"speed":1.0});
        party.receive(local, &room, 0.);
        assert_eq!(party.receive(local, &room, 0.), None);
        party.receive(local, &Value::Null, 0.);
        assert!(party.disconnected);
        let correction = party.receive(local, &room, 0.).unwrap();
        assert_eq!(correction.seek, Some(42.0));
        assert_eq!(correction.pause, Some(true));
        assert_eq!(party.take_view().unwrap()["reconnected"], true);
        assert!(!party.disconnected);
        assert_eq!(party.receive(local, &room, 0.), None);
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
