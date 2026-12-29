//! Only the native player can choose an mDNS receiver and hand off its own media.
//! The webview gets an opaque handle for the resulting remote control.
use oxicast::{
    types::{Capability, CastApp, MediaInfo, MediaMetadata, PlayerState},
    CastClient, DeviceInfo,
};
use serde_json::{json, Value};
use std::{net::IpAddr, time::Duration};
use tokio::{sync::Mutex, time::timeout};
use url::Url;

pub fn allowed(args: &Value, extra: &Value, url: &str) -> bool {
    extra["canCast"] == true
        && !extra["party"].is_object()
        && !args["downloadId"].is_string()
        && (args["headers"].is_null()
            || args["headers"]
                .as_object()
                .is_some_and(|headers| headers.is_empty()))
        && Url::parse(url).is_ok_and(|u| {
            matches!(u.scheme(), "http" | "https")
                && u.username().is_empty()
                && u.password().is_none()
                && u.host_str()
                    .is_some_and(|h| !matches!(h, "localhost" | "127.0.0.1" | "[::1]"))
        })
}

fn local_receiver(ip: IpAddr, port: u16) -> bool {
    matches!(ip, IpAddr::V4(addr) if addr.is_private()) && port == 8009
}

pub async fn discover() -> Vec<DeviceInfo> {
    let mut list = oxicast::discovery::discover_devices(Duration::from_secs(3))
        .await
        .unwrap_or_default();
    list.retain(|d| {
        local_receiver(d.ip, d.port) && d.capabilities.contains(&Capability::VideoOutput)
    });
    list.sort_by_key(|d| d.ip);
    list.dedup_by_key(|d| d.ip);
    list.truncate(32);
    for device in &mut list {
        device.name = device
            .name
            .chars()
            .filter(|c| {
                !c.is_control()
                    && !matches!(c,'{'|'}'|'\\'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
            })
            .take(44)
            .collect();
        if device.name.trim().is_empty() {
            device.name = "Chromecast".to_owned();
        }
    }
    list
}

pub struct Session {
    id: String,
    client: CastClient,
    media_id: i32,
    url: String,
}
static ACTIVE: Mutex<Option<Session>> = Mutex::const_new(None);

fn mime(url: &str) -> &'static str {
    let path = url
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if path.ends_with(".m3u8") {
        "application/x-mpegURL"
    } else if path.ends_with(".mpd") {
        "application/dash+xml"
    } else if path.ends_with(".webm") {
        "video/webm"
    } else if path.ends_with(".mkv") {
        "video/x-matroska"
    } else {
        "video/mp4"
    }
}

pub async fn start(
    device: DeviceInfo,
    url: String,
    title: String,
    position: f64,
) -> Option<Session> {
    timeout(Duration::from_secs(22), async {
        let client = device.connect().await.ok()?;
        client
            .launch_app(&CastApp::DefaultMediaReceiver)
            .await
            .ok()?;
        let info = MediaInfo::new(&url, mime(&url)).metadata(MediaMetadata::Generic {
            title: Some(title),
            subtitle: None,
            images: vec![],
        });
        let loaded = client
            .load_media(&info, true, position.max(0.), None)
            .await
            .ok()?;
        if loaded.player_state == PlayerState::Idle {
            return None;
        }
        Some(Session {
            id: format!("google:{}", uuid::Uuid::new_v4()),
            client,
            media_id: loaded.media_session_id,
            url,
        })
    })
    .await
    .ok()
    .flatten()
}

pub async fn attach(session: Session) -> String {
    let id = session.id.clone();
    *ACTIVE.lock().await = Some(session);
    id
}

pub async fn control(action: &str, data: &Value) -> Result<Value, String> {
    let gone = json!({"connected":false});
    let mut active = ACTIVE.lock().await;
    let Some(s) = active.as_ref().filter(|s| data["id"] == s.id) else {
        return Ok(gone);
    };
    if action == "detach" {
        *active = None;
        return Ok(gone);
    }
    let result=timeout(Duration::from_secs(6),async {
        let Some(status)=s.client.media_status().await.map_err(|_|())? else{return Ok(gone.clone())};
        if status.media_session_id!=s.media_id || status.player_state==PlayerState::Idle
            || status.media.is_some_and(|m| !m.content_id.is_empty() && m.content_id!=s.url) {return Ok(gone.clone())}
        match action {
            "status"=>return Ok(json!({"connected":true,"position":status.current_time,"duration":status.duration.unwrap_or_default()})),
            "play"=>s.client.play().await,
            "pause"=>s.client.pause().await,
            "stop"=>s.client.stop_media().await,
            "seek"=>s.client.seek(data["position"].as_f64().filter(|p|*p>=0.).ok_or(())?).await,
            _=>return Err(())
        }.map_err(|_|())?;
        Ok(json!({"connected":action!="stop"}))
    }).await.ok().and_then(Result::ok).ok_or("Chromecast unavailable")?;
    if result["connected"] == false {
        *active = None;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_direct_eligible_playback() {
        let player = json!({"canCast":true});
        let stream = "https://example.org/a.m3u8?format=mp4";
        assert!(allowed(&json!({"headers":{}}), &player, stream));
        assert_eq!(mime(stream), "application/x-mpegURL");
        for url in [
            "file:///tmp/x",
            "https://user@example.org/path",
            "http://127.0.0.1/path",
        ] {
            assert!(!allowed(&json!({}), &player, url));
        }
        for args in [
            json!({"headers":{"Referer":"x"}}),
            json!({"downloadId":"x"}),
        ] {
            assert!(!allowed(&args, &player, stream));
        }
        for extra in [json!({}), json!({"canCast":true,"party":{}})] {
            assert!(!allowed(&json!({}), &extra, stream));
        }
    }
    #[test]
    fn only_lan_cast_port() {
        let lan = "192.168.1.34".parse().unwrap();
        assert!(local_receiver(lan, 8009));
        assert!(!local_receiver(lan, 80));
        for ip in ["127.0.0.1", "169.254.1.1", "192.0.2.1", "::1"] {
            assert!(!local_receiver(ip.parse().unwrap(), 8009));
        }
    }
}
