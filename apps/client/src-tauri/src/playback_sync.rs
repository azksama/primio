use serde_json::{json, Value};
use std::{collections::VecDeque, sync::Mutex};

#[derive(Default)]
struct UploadQueue {
    running: bool,
    pending: VecDeque<Value>,
}

impl UploadQueue {
    fn enqueue(&mut self, event: &Value) -> bool {
        // Native players include the cumulative watched changes in each event.
        // Keep the latest snapshot for a playback while preserving other profiles
        // and episodes when the user switches before an upload completes.
        if let Some(pending) = self.pending.iter_mut().find(|pending| {
            let previous = &pending["context"];
            let next = &event["context"];
            [
                "accountId",
                "profileId",
                "videoId",
                "sourceFingerprint",
                "sessionId",
                "playbackSession",
            ]
            .iter()
            .all(|key| previous[key] == next[key])
                && previous["meta"]["id"] == next["meta"]["id"]
                && previous["meta"]["type"] == next["meta"]["type"]
        }) {
            if event["updatedAt"].as_u64() >= pending["updatedAt"].as_u64() {
                *pending = event.clone();
            }
        } else {
            self.pending.push_back(event.clone());
        }
        let start_worker = !self.running;
        self.running = true;
        start_worker
    }

    fn next(&mut self) -> Option<Value> {
        let event = self.pending.pop_front();
        if event.is_none() {
            self.running = false;
        }
        event
    }
}

static UPLOADS: Mutex<UploadQueue> = Mutex::new(UploadQueue {
    running: false,
    pending: VecDeque::new(),
});

// Native playback continues while the Android WebView is suspended.
pub fn publish(app: &tauri::AppHandle, event: &Value) {
    if event["duration"].as_f64().unwrap_or(0.0) <= 0.0
        && event["watchedChanges"]
            .as_array()
            .is_none_or(|changes| changes.is_empty())
    {
        return;
    }
    let start_worker = UPLOADS
        .lock()
        .map(|mut queue| queue.enqueue(event))
        .unwrap_or(false);
    if !start_worker {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let event = UPLOADS.lock().ok().and_then(|mut queue| queue.next());
            let Some(event) = event else { break };
            // Do not retry an uncertain mutation. Newer queued snapshots still
            // need their own attempt, including the final player-close event.
            let _ = upload(app.clone(), event).await;
        }
    });
}

async fn upload(app: tauri::AppHandle, event: Value) -> Result<(), String> {
    let raw = crate::secure_read(app.clone(), "session".into())
        .await?
        .ok_or("No session")?;
    let session: Value = serde_json::from_str(&raw).map_err(|_| "Invalid session")?;
    let token = session["token"]
        .as_str()
        .filter(|v| !v.is_empty())
        .ok_or("No session")?;
    let context = &event["context"];
    if context["accountId"] != session["email"] {
        return Err("Account changed".into());
    }
    let snapshot = if needs_history(&event) {
        crate::secure_read(app, "state".into())
            .await?
            .map(|raw| serde_json::from_str::<Value>(&raw).map_err(|_| "Invalid playback history"))
            .transpose()?
    } else {
        None
    };
    let Some(body) = progress_payload(&event, snapshot.as_ref()) else {
        return Ok(());
    };
    crate::network::api_request("/account/progress", "POST", body, Some(token.into()))
        .await
        .map_err(|e| e.message)?;
    Ok(())
}

// Plain playheads are self-contained. Every manual mark, including one for
// the active episode, must first be reconciled with any later deletion.
fn needs_history(event: &Value) -> bool {
    event["watchedChanges"]
        .as_array()
        .is_some_and(|changes| !changes.is_empty())
}

fn progress_payload(event: &Value, snapshot: Option<&Value>) -> Option<Value> {
    let context = &event["context"];
    let progress = playback_items(event, snapshot);
    let first = progress.first()?;
    // The relay displays the first entry. A status edit for a different
    // episode before file-loaded must never advertise it as the active one.
    let relay = event["closed"] == true
        || (event["duration"].as_f64().is_some_and(|d| d > 0.0)
            && first["videoId"] == context["videoId"]);
    let mut body = json!({"profiles":[{"id":context["profileId"],"progress":progress}]});
    if !relay {
        return Some(body);
    }
    if let (Some(mode @ ("app" | "title")), Some(session)) = (
        context["discordRelay"].as_str(),
        context["sessionId"].as_str(),
    ) {
        body["presence"] = json!({"mode":mode,"session":session,"closed":event["closed"]==true});
    }
    if let (Some(session), Some(platform @ ("windows" | "android" | "tv"))) = (
        context["playbackSession"]
            .as_str()
            .filter(|v| !v.is_empty()),
        context["platform"].as_str(),
    ) {
        let mut playback = json!({
            "session": session,
            "platform": platform,
            "closed": event["closed"] == true,
        });
        if event["paused"].is_boolean() {
            playback["paused"] = event["paused"].clone();
        }
        body["playback"] = playback;
    }
    Some(body)
}

// Only content identifiers cross devices. The TV resolves its own streams.
#[cfg(target_os = "android")]
pub async fn send_to_tv(app: &tauri::AppHandle, ctx: &Value) -> Result<bool, String> {
    let raw = crate::secure_read(app.clone(), "session".into())
        .await?
        .ok_or("No session")?;
    let session: Value = serde_json::from_str(&raw).map_err(|_| "Invalid session")?;
    if ctx["platform"] != "android" || ctx["accountId"] != session["email"] || ctx["guest"] == true
    {
        return Ok(false);
    }
    let token = session["token"]
        .as_str()
        .filter(|v| !v.is_empty())
        .ok_or("No session")?;
    let meta = &ctx["meta"];
    let body = json!({
        "profileId": ctx["profileId"],
        "tv": {"op":"send","receiver":ctx["receiver"],"media":{
            "id":meta["id"], "name":meta["name"], "type":meta["type"],
            "videoId":ctx["videoId"], "position":ctx["position"],
        }}
    });
    let reply = crate::network::api_request("/account/presence", "POST", body, Some(token.into()))
        .await
        .map_err(|e| e.message)?;
    Ok(reply["ok"] == true)
}

// Ephemeral commands sent by another device for the currently active native player.
pub async fn poll_remote_commands(app: &tauri::AppHandle, context: &Value) -> Vec<Value> {
    let Ok(Some(raw)) = crate::secure_read(app.clone(), "session".into()).await else {
        return Vec::new();
    };
    let Ok(session) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let Some(token) = session["token"].as_str().filter(|value| !value.is_empty()) else {
        return Vec::new();
    };
    if context["accountId"] != session["email"] {
        return Vec::new();
    }
    let Some(profile_id) = context["profileId"]
        .as_str()
        .filter(|value| !value.is_empty())
    else {
        return Vec::new();
    };
    let Some(playback_session) = context["playbackSession"]
        .as_str()
        .filter(|value| !value.is_empty())
    else {
        return Vec::new();
    };
    let mut body = json!({
        "profileId": profile_id,
        "session": playback_session,
        "pollCommands": true,
    });
    if context["clock"].is_object() {
        body["clock"] = context["clock"].clone()
    }
    crate::network::api_request("/account/presence", "POST", body, Some(token.into()))
        .await
        .ok()
        .map(|response| {
            let mut rows = response["commands"].as_array().cloned().unwrap_or_default();
            if context["platform"] == "android" {
                let receiver = response["receiver"]
                    .as_str()
                    .filter(|v| v.len() == 36)
                    .unwrap_or("");
                rows.push(json!({"type":"tv_receiver","id":receiver}));
            }
            if let Some(id) = response["headphones"]["id"]
                .as_str()
                .filter(|v| v.len() == 36 && v.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-'))
            {
                if let Some(mode @ ("renew" | "lost" | "stop")) =
                    response["headphones"]["mode"].as_str()
                {
                    rows.push(json!({"type":"private_listening","id":id,"mode":mode}));
                }
            }
            rows
        })
        .unwrap_or_default()
}

// A broken connection can appear as EOF. Allow for imprecise durations and short clips.
pub(crate) fn interrupted(position: f64, duration: f64) -> bool {
    duration >= 60.0 && duration - position > 12.0_f64.max(duration * 0.03)
}

#[test]
fn detects_truncated_streams_without_restarting_at_the_credits() {
    assert!(interrupted(320.0, 1440.0));
    assert!(!interrupted(1433.0, 1440.0));
    assert!(!interrupted(10.0, 0.0));
}

fn playback_items(event: &Value, snapshot: Option<&Value>) -> Vec<Value> {
    let context = &event["context"];
    let meta = &context["meta"];
    let mut item = json!({"id":meta["id"],"type":meta["type"],"name":meta["name"],
        "videoId":context["videoId"],"position":event["position"],"duration":event["duration"],"updatedAt":event["updatedAt"]});
    for key in ["poster", "category", "seasonCount"] {
        if !meta[key].is_null() {
            item[key] = meta[key].clone();
        }
    }
    if let Some(video) = meta["videos"]
        .as_array()
        .and_then(|v| v.iter().find(|v| v["id"] == context["videoId"]))
    {
        for (from, to) in [
            ("thumbnail", "episodeThumbnail"),
            ("episode", "episode"),
            ("season", "season"),
        ] {
            if !video[from].is_null() {
                item[to] = video[from].clone();
            }
        }
    }
    let playing = event["duration"].as_f64().is_some_and(|d| d > 0.0);
    let mut items = Vec::new();
    if playing {
        items.push(item.clone());
    }
    let Some(changes) = event["watchedChanges"].as_array().filter(|v| !v.is_empty()) else {
        return items;
    };
    let profile = snapshot
        .and_then(|s| s["profiles"].as_array())
        .and_then(|profiles| profiles.iter().find(|p| p["id"] == context["profileId"]));
    let index = |field: &str| {
        profile
            .and_then(|p| p[field].as_array())
            .into_iter()
            .flatten()
            .filter(|entry| entry["type"] == meta["type"])
            .filter_map(|entry| Some((entry["videoId"].as_str()?, entry)))
            .collect::<std::collections::HashMap<_, _>>()
    };
    let previous = index("progress");
    let deleted = index("deletedProgress");
    let mut edits: Vec<_> = changes
        .iter()
        .filter_map(|change| {
            let id = change["videoId"].as_str().filter(|id| !id.is_empty())?;
            let time = change["updatedAt"].as_f64()?;
            change["watched"].as_bool()?;
            if time < 0.0
                || time > event["updatedAt"].as_f64()?
                || deleted
                    .get(id)
                    .and_then(|entry| entry["updatedAt"].as_f64())
                    .is_some_and(|t| t >= time)
            {
                return None;
            }
            Some((time, id, change))
        })
        .collect();
    // Legacy players may send a whole season in insertion order. Keep the
    // newest edit per episode, preferring the last one on equal timestamps.
    edits.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut seen = std::collections::HashSet::new();
    for (time, id, change) in edits.into_iter().rev() {
        if !seen.insert(id) {
            continue;
        }
        if playing && change["videoId"] == context["videoId"] {
            let passed_threshold = change["watched"].as_bool() == Some(false)
                && change["position"]
                    .as_f64()
                    .zip(change["duration"].as_f64())
                    .is_some_and(|(p, d)| d > 0.0 && p / d < 0.95)
                && event["position"]
                    .as_f64()
                    .zip(event["duration"].as_f64())
                    .is_some_and(|(p, d)| d > 0.0 && p / d >= 0.95);
            items[0]["watched"] = json!(passed_threshold || change["watched"] == true);
            continue;
        }
        // The API caps the whole array at 500, including the live playhead.
        if items.len() >= 500 {
            continue;
        }
        let old = previous.get(id).copied();
        // The WebView may already have persisted this exact same edit.
        // It is still due for upload unless the local state superseded it.
        if old.is_some_and(|entry| {
            entry["updatedAt"]
                .as_f64()
                .is_some_and(|t| t > time || (t == time && entry["watched"] != change["watched"]))
        }) {
            continue;
        }
        let mut status = old.cloned().unwrap_or_else(|| {
            let mut entry = item.clone();
            entry["position"] = json!(0);
            entry["duration"] = json!(1);
            if change["videoId"] != context["videoId"] {
                for key in ["episodeThumbnail", "season", "episode"] {
                    entry.as_object_mut().unwrap().remove(key);
                }
            }
            entry
        });
        status["videoId"] = change["videoId"].clone();
        status["watched"] = change["watched"].clone();
        status["updatedAt"] = change["updatedAt"].clone();
        for key in ["season", "episode"] {
            if !change[key].is_null() {
                status[key] = change[key].clone();
            }
        }
        items.push(status);
    }
    items
}

#[cfg(test)]
mod tests {
    use super::*;
    fn event() -> Value {
        json!({"context":{"profileId":"one","meta":{"id":"series","type":"series","name":"Series"},"videoId":"s3e5"},"position":980,"duration":1000,"updatedAt":20})
    }
    #[test]
    fn opening_the_same_episode_in_a_new_session_does_not_replace_the_close() {
        let mut queue = UploadQueue::default();
        for field in ["playbackSession", "sessionId"] {
            let mut first = event();
            first["context"][field] = json!("first");
            first["closed"] = json!(true);
            let mut second = event();
            second["context"][field] = json!("second");
            second["updatedAt"] = json!(21);
            queue.enqueue(&first);
            queue.enqueue(&second);
            assert_eq!(queue.next(), Some(first));
            assert_eq!(queue.next(), Some(second));
            assert!(queue.next().is_none());
        }
    }

    #[test]
    fn reserves_a_slot_for_playback_and_retains_the_newest_valid_edits() {
        let mut event = event();
        event["updatedAt"] = json!(800);
        let mut changes: Vec<_> = (0..501)
            .map(|i| {
                json!({
                    "videoId":format!("e{i}"),"watched":true,"updatedAt":if i==0{799}else{i}
                })
            })
            .collect();
        changes.push(json!({"videoId":"e500","watched":false,"updatedAt":500}));
        changes.push(json!({"videoId":"future","watched":true,"updatedAt":900}));
        changes.push(json!({"videoId":"s3e5","watched":false,"updatedAt":1}));
        event["watchedChanges"] = json!(changes);
        let list = playback_items(&event, None);
        assert_eq!(list.len(), 500);
        assert_eq!(list[0]["videoId"], "s3e5");
        assert_eq!(list[0]["watched"], false);
        assert_eq!(list[1]["videoId"], "e0");
        assert_eq!(list[2]["videoId"], "e500");
        assert_eq!(list[2]["watched"], false);
        assert_eq!(list.last().unwrap()["videoId"], "e3");
        let prior = json!({"profiles":[{"id":"one","progress":[{"type":"series","videoId":"e499","updatedAt":500}],"deletedProgress":[{"type":"series","videoId":"e0","updatedAt":799}]}]});
        let list = playback_items(&event, Some(&prior));
        assert_eq!(list.len(), 500);
        assert_eq!(list[1]["videoId"], "e500");
        assert_eq!(list.last().unwrap()["videoId"], "e1");
        assert!(!list
            .iter()
            .any(|p| p["videoId"] == "e0" || p["videoId"] == "e499"));
        event["duration"] = json!(0);
        let list = playback_items(&event, None);
        assert_eq!(list.len(), 500);
        assert_eq!(list.last().unwrap()["videoId"], "e2");
    }

    #[test]
    fn a_deleted_mark_does_not_follow_a_fresh_playhead() {
        let mut event = event();
        event["updatedAt"] = json!(21);
        event["position"] = json!(300);
        let mut state = json!({"profiles":[{"id":"one","deletedProgress":[
            {"type":"series","videoId":"s3e5","updatedAt":20}
        ]}]});
        for other in [false, true] {
            event["watchedChanges"] = json!([{"videoId":"s3e5","watched":true,"updatedAt":19}]);
            if other {
                event["watchedChanges"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({"videoId":"s3e4","watched":true,"updatedAt":19}));
            }
            for removed_at in [18, 19, 20] {
                state["profiles"][0]["deletedProgress"][0]["updatedAt"] = json!(removed_at);
                let items = playback_items(&event, needs_history(&event).then_some(&state));
                assert_eq!(items[0]["videoId"], "s3e5");
                assert_eq!(items[0]["position"], 300);
                assert_eq!(items[0]["updatedAt"], 21);
                assert_eq!(
                    items[0].get("watched").and_then(Value::as_bool),
                    (removed_at < 19).then_some(true),
                    "removed_at={removed_at}, other={other}"
                );
            }
        }
    }

    #[test]
    fn status_only_events_do_not_advertise_the_wrong_episode() {
        let mut event = event();
        event["context"]["platform"] = json!("windows");
        event["context"]["playbackSession"] = json!("session");
        assert!(!needs_history(&event));
        assert!(progress_payload(&event, None).unwrap()["playback"].is_object());
        event["watchedChanges"] = json!([{"videoId":"s3e5","watched":false,"updatedAt":19}]);
        assert!(needs_history(&event));
        event["duration"] = json!(0);
        assert!(needs_history(&event));
        event["watchedChanges"][0]["videoId"] = json!("s3e6");
        let body = progress_payload(&event, None).unwrap();
        assert_eq!(body["profiles"][0]["progress"][0]["videoId"], "s3e6");
        assert!(body.get("playback").is_none());
        event["closed"] = json!(true);
        assert_eq!(
            progress_payload(&event, None).unwrap()["playback"]["closed"],
            true
        );
    }
    #[test]
    fn queues_final_progress_while_an_upload_is_running() {
        let mut queue = UploadQueue::default();
        let mut event = event();
        assert!(queue.enqueue(&event));
        assert_eq!(queue.next().unwrap()["position"], 980);
        event["position"] = json!(990);
        event["updatedAt"] = json!(21);
        assert!(!queue.enqueue(&event));
        event["position"] = json!(1000);
        event["updatedAt"] = json!(22);
        event["closed"] = json!(true);
        event["watchedChanges"] = json!([{"videoId":"s3e5","watched":true,"updatedAt":22}]);
        assert!(!queue.enqueue(&event));
        let final_event = queue.next().unwrap();
        assert_eq!(final_event["position"], 1000);
        assert_eq!(final_event["watchedChanges"][0]["watched"], true);
        assert!(queue.next().is_none());
        assert!(queue.enqueue(&event));
    }
    #[test]
    fn queued_snapshots_stay_separate_by_account_profile_and_episode() {
        let mut queue = UploadQueue::default();
        let initial = event();
        queue.enqueue(&initial);
        for key in ["accountId", "profileId", "videoId"] {
            let mut next = initial.clone();
            next["context"][key] = json!("different");
            queue.enqueue(&next);
        }
        let mut stale = initial.clone();
        stale["updatedAt"] = json!(19);
        stale["position"] = json!(100);
        queue.enqueue(&stale);
        assert_eq!(queue.pending.len(), 4);
        assert_eq!(queue.next().unwrap()["position"], 980);
    }
    #[test]
    fn preserves_manual_unmark_at_completed_playhead() {
        let mut event = event();
        event["watchedChanges"] = json!([{"videoId":"s3e5","watched":false,"updatedAt":19,"position":970,"duration":1000}]);
        let progress = playback_items(&event, None);
        assert_eq!(progress.len(), 1);
        assert_eq!(progress[0]["watched"], false);
        assert_eq!(progress[0]["position"], 980);
        event["watchedChanges"][0]["position"] = json!(500);
        assert_eq!(playback_items(&event, None)[0]["watched"], true);
    }
    #[test]
    fn status_edits_preserve_another_episodes_progress() {
        let mut event = event();
        event["watchedChanges"] =
            json!([{"videoId":"s3e6","watched":true,"updatedAt":19,"season":3,"episode":6}]);
        let snapshot = json!({"profiles":[{"id":"one","progress":[{"id":"series","type":"series","videoId":"s3e6","position":450,"duration":1000,"updatedAt":10,"episodeThumbnail":"episode.jpg"}]}]});
        let progress = playback_items(&event, Some(&snapshot));
        assert_eq!(progress[1]["position"], 450);
        assert_eq!(progress[1]["duration"], 1000);
        assert_eq!(progress[1]["watched"], true);
        assert_eq!(progress[1]["season"], 3);
        assert_eq!(progress[1]["episodeThumbnail"], "episode.jpg");
    }
    #[test]
    fn a_locally_persisted_edit_is_not_an_upload_acknowledgement() {
        let mut event = event();
        event["watchedChanges"] = json!([{"videoId":"s3e6","watched":true,"updatedAt":19}]);
        let mut snapshot = json!({"profiles":[{"id":"one","progress":[{"type":"series","videoId":"s3e6","position":450,"duration":1000,"watched":true,"updatedAt":19}]}]});
        let p = playback_items(&event, Some(&snapshot));
        assert_eq!(p.len(), 2);
        assert_eq!(p[1]["position"], 450);
        snapshot["profiles"][0]["progress"][0]["watched"] = json!(false);
        assert_eq!(playback_items(&event, Some(&snapshot)).len(), 1);
    }
    #[test]
    fn sends_status_edits_when_media_has_no_duration() {
        let mut event = event();
        event["duration"] = json!(0);
        event["watchedChanges"] =
            json!([{"videoId":"s3e6","watched":false,"updatedAt":19,"season":3,"episode":6}]);
        let progress = playback_items(&event, None);
        assert_eq!(progress.len(), 1);
        assert_eq!(progress[0]["videoId"], "s3e6");
        assert_eq!(progress[0]["duration"], 1);
    }
}
