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
    host: bool,
    next: Instant,
    pending: Option<oneshot::Receiver<(Value, Instant)>>,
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
        Some(Self {
            code: code.into(),
            account: context["accountId"].as_str()?.into(),
            host: party["host"].as_bool()?,
            next: Instant::now(),
            pending: None,
            closed: false,
        })
    }

    pub fn tick(&mut self, app: &tauri::AppHandle, local: State) -> Option<Correction> {
        if self.closed {
            return None;
        }
        let mut result = None;
        if let Some(rx) = self.pending.as_mut() {
            match rx.try_recv() {
                Ok((data, at)) => {
                    if data["closed"] == true {
                        self.closed = true;
                        let _ = app.emit("party-closed", &self.code);
                        return None;
                    }
                    if !self.host && data["host"] == false && data["code"] == self.code {
                        result = correction(local, &data, at.elapsed().as_secs_f64());
                    }
                }
                Err(oneshot::error::TryRecvError::Empty) => return None,
                Err(_) => {}
            }
            self.pending = None;
        }
        if Instant::now() >= self.next {
            self.next = Instant::now() + Duration::from_secs(1);
            let mut body = json!({"action":"tick","code":self.code});
            if self.host {
                body["position"] = json!(local.position);
                body["paused"] = json!(local.paused);
                body["speed"] = json!(local.speed);
            }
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
                    match crate::network::api_request("/account/party", "POST", body, Some(token))
                        .await
                    {
                        Ok(data) => Some(data),
                        Err(error) if matches!(error.status, 401 | 403 | 404) => {
                            Some(json!({"closed":true}))
                        }
                        _ => None,
                    }
                };
                tokio::select! {
                    _=tx.closed()=>(),
                    response=tokio::time::timeout(Duration::from_secs(4),request)=>{
                        if let Ok(Some(value))=response {let _=tx.send((value,Instant::now()));}
                    }
                }
            });
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
