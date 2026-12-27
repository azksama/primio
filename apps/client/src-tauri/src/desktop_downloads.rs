use crate::desktop;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::Duration,
};
use tokio::io::AsyncWriteExt;

static LOCK: Mutex<()> = Mutex::new(());
static JOBS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static IDS: AtomicU64 = AtomicU64::new(0);
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() < 80 && id.bytes().all(|v| v.is_ascii_alphanumeric() || v == b'-')
}
fn path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid download".into());
    }
    let dir = desktop::data_dir(app)?.join("downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{id}.media")))
}
fn decode_records(raw: Option<&str>) -> Result<Vec<Value>, String> {
    let Some(raw) = raw else {
        return Ok(Vec::new());
    };
    let items: Vec<Value> = serde_json::from_str(raw).map_err(|_| "Invalid downloads catalog")?;
    let mut ids = std::collections::HashSet::new();
    for item in &items {
        let id = item["id"]
            .as_str()
            .filter(|id| valid_id(id))
            .ok_or("Invalid downloads catalog")?;
        if !ids.insert(id) || !item["status"].is_string() {
            return Err("Invalid downloads catalog".into());
        }
    }
    Ok(items)
}
fn records(app: &tauri::AppHandle) -> Result<Vec<Value>, String> {
    decode_records(desktop::read(app, "offlineDownloads")?.as_deref())
}
fn save(app: &tauri::AppHandle, items: &[Value]) -> Result<(), String> {
    desktop::write(
        app,
        "offlineDownloads",
        &serde_json::to_string(items).map_err(|e| e.to_string())?,
    )
}
fn update(
    app: &tauri::AppHandle,
    id: &str,
    status: &str,
    bytes: u64,
    total: u64,
) -> Result<(), String> {
    let _lock = LOCK.lock().map_err(|e| e.to_string())?;
    let mut items = records(app)?;
    let item = items
        .iter_mut()
        .find(|v| v["id"] == id)
        .ok_or("Download not found")?;
    if item["status"] == status && item["bytes"] == bytes && item["total"] == total {
        return Ok(());
    }
    item["status"] = json!(status);
    item["bytes"] = json!(bytes);
    item["total"] = json!(total);
    if status == "complete" && item["completedAt"].as_u64().unwrap_or(0) == 0 {
        item["completedAt"] = json!(desktop::now());
    }
    save(app, &items)
}

fn reconcile(
    items: &mut [Value],
    exists: impl Fn(&str) -> Result<bool, String>,
) -> Result<bool, String> {
    let mut changed = false;
    for item in items {
        if ["downloading", "queued", "paused"].contains(&item["status"].as_str().unwrap_or("")) {
            item["status"] = json!("failed");
            changed = true;
        }
        if item["status"] != "complete" {
            continue;
        }
        if !exists(item["id"].as_str().ok_or("Invalid download")?)? {
            item["status"] = json!("missing");
            changed = true;
        } else if item["completedAt"].as_u64().unwrap_or(0) == 0 {
            // Migrate old records exactly once, starting retention at recovery.
            item["completedAt"] = json!(desktop::now());
            changed = true;
        }
    }
    Ok(changed)
}
pub fn recover(app: &tauri::AppHandle) -> Result<(), String> {
    let _lock = LOCK.lock().map_err(|e| e.to_string())?;
    let mut items = records(app)?;
    if reconcile(&mut items, |id| {
        path(app, id)?.try_exists().map_err(|e| e.to_string())
    })? {
        save(app, &items)?;
    }
    Ok(())
}

fn content_length(
    status: reqwest::StatusCode,
    range: Option<&reqwest::header::HeaderValue>,
    length: Option<u64>,
) -> Result<u64, String> {
    if status == reqwest::StatusCode::OK && range.is_none() {
        return Ok(length.unwrap_or(0));
    }
    // A server can send 206 even without a range request. Only accept the
    // complete representation, not the byte count of the returned fragment.
    if status == reqwest::StatusCode::PARTIAL_CONTENT {
        if let Some((end, size)) = range
            .and_then(|r| r.to_str().ok())
            .and_then(|r| r.strip_prefix("bytes 0-"))
            .and_then(|r| r.split_once('/'))
            .and_then(|(end, size)| Some((end.parse::<u64>().ok()?, size.parse::<u64>().ok()?)))
        {
            if end.checked_add(1) == Some(size) && length.is_none_or(|n| n == size) {
                return Ok(size);
            }
        }
    }
    Err("Incomplete download".into())
}

pub(crate) fn wifi() -> bool {
    use windows::Networking::Connectivity::NetworkInformation;
    NetworkInformation::GetInternetConnectionProfile()
        .and_then(|p| p.IsWlanConnectionProfile())
        .unwrap_or(false)
}
pub fn start(app: &tauri::AppHandle, args: Value) -> Result<Value, String> {
    let url = args["url"].as_str().ok_or("Missing media")?.to_owned();
    let parsed = crate::network::validate_media(&url)?;
    if [".m3u8", ".mpd"]
        .iter()
        .any(|ext| parsed.path().to_lowercase().ends_with(ext))
    {
        return Err("Offline downloads require a direct media file.".into());
    }
    let meta: Value = serde_json::from_str(args["metadata"].as_str().unwrap_or("{}"))
        .map_err(|e| e.to_string())?;
    let id = format!("{}-{}", desktop::now(), IDS.fetch_add(1, Ordering::Relaxed));
    let destination = path(app, &id)?;
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let _lock = LOCK.lock().map_err(|e| e.to_string())?;
        let mut items = records(app)?;
        if meta["automatic"] == true {
            if let Some(existing) = items.iter().find(|item| {
                ["accountId", "profileId", "videoId"]
                    .iter()
                    .all(|k| item["meta"][*k] == meta[*k])
                    && item["meta"]["meta"]["type"] == meta["meta"]["type"]
                    && item["meta"]["meta"]["id"] == meta["meta"]["id"]
            }) {
                return Ok(json!({"id":existing["id"]}));
            }
        }
        items.push(json!({"id":id,"title":args["title"],"status":"queued","bytes":0,"total":0,"createdAt":desktop::now(),"meta":meta}));
        let mut jobs = JOBS.lock().map_err(|e| e.to_string())?;
        save(app, &items)?;
        jobs.insert(id.clone(), cancel.clone());
    }
    let handle = app.clone();
    let job_id = id.clone();
    tauri::async_runtime::spawn(async move {
        let result = transfer(&handle, &job_id, &url, &args, &destination, &cancel).await;
        if result.is_err() && !cancel.load(Ordering::Relaxed) {
            let fail = || -> Result<(), String> {
                let _guard = LOCK.lock().map_err(|e| e.to_string())?;
                let mut items = records(&handle)?;
                if let Some(item) = items.iter_mut().find(|v| v["id"] == job_id) {
                    item["status"] = json!("failed");
                    save(&handle, &items)?;
                }
                Ok(())
            };
            if let Err(error) = fail() {
                desktop::report_error(&handle, error);
            }
        }
        if let Ok(mut jobs) = JOBS.lock() {
            jobs.remove(&job_id);
        }
    });
    Ok(json!({"id":id}))
}
async fn transfer(
    app: &tauri::AppHandle,
    id: &str,
    url: &str,
    args: &Value,
    destination: &PathBuf,
    cancel: &AtomicBool,
) -> Result<(), String> {
    if args["wifiOnly"] == true && !wifi() {
        update(app, id, "paused", 0, 0)?;
        while !wifi() {
            if cancel.load(Ordering::Relaxed) {
                return Ok(());
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    }
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    let mut request = client.get(url);
    for (k, v) in args["headers"]
        .as_object()
        .into_iter()
        .flat_map(|v| v.iter())
    {
        request = request.header(k, v.as_str().unwrap_or(""));
    }
    let mut response = request
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let mime = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if mime.contains("mpegurl") || mime.contains("dash+xml") || mime.contains("text/html") {
        update(app, id, "unsupported", 0, 0)?;
        return Ok(());
    }
    let total = content_length(
        response.status(),
        response.headers().get(reqwest::header::CONTENT_RANGE),
        response.content_length(),
    )?;
    let mut bytes = 0;
    let mut last = std::time::Instant::now();
    if cancel.load(Ordering::Relaxed) {
        return Ok(());
    }
    let mut file = tokio::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(destination)
        .await
        .map_err(|e| e.to_string())?;
    let result = async {
        update(app, id, "downloading", bytes, total)?;
        loop {
            if args["wifiOnly"] == true && !wifi() {
                update(app, id, "paused", bytes, total)?;
                while !wifi() && !cancel.load(Ordering::Relaxed) {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            }
            if cancel.load(Ordering::Relaxed) {
                return Ok(());
            }
            let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? else {
                break;
            };
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            bytes += chunk.len() as u64;
            if last.elapsed() > Duration::from_secs(2) {
                update(app, id, "downloading", bytes, total)?;
                last = std::time::Instant::now();
            }
        }
        file.flush().await.map_err(|e| e.to_string())?;
        if (total > 0 && bytes != total) || bytes == 0 {
            return Err("Incomplete download".into());
        }
        update(app, id, "complete", bytes, bytes)
    }
    .await;
    drop(file);
    if result.is_err() || cancel.load(Ordering::Relaxed) {
        if let Err(error) = tokio::fs::remove_file(destination).await {
            if error.kind() != std::io::ErrorKind::NotFound {
                desktop::report_error(app, error.to_string())
            }
        }
    }
    result
}
pub fn remove(app: &tauri::AppHandle, id: &str) -> Result<Value, String> {
    let file = path(app, id)?;
    let _lock = LOCK.lock().map_err(|e| e.to_string())?;
    let mut items = records(app)?;
    if !items.iter().any(|v| v["id"] == id) {
        return Err("Download not found".into());
    }
    let downloading = if let Some(job) = JOBS.lock().map_err(|e| e.to_string())?.get(id) {
        job.store(true, Ordering::Relaxed);
        true
    } else {
        false
    };
    if let Err(e) = std::fs::remove_file(file) {
        if e.kind() != std::io::ErrorKind::NotFound && !downloading {
            return Err(e.to_string());
        }
    }
    items.retain(|v| v["id"] != id);
    save(app, &items)?;
    Ok(json!({}))
}
pub fn list(app: &tauri::AppHandle) -> Result<Value, String> {
    let policy: Value = desktop::read(app, "downloadPolicy")?
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or(Value::Null);
    let mut items = records(app)?;
    let mut removed = false;
    for item in &items {
        if item["status"] != "complete" || item["meta"]["accountId"] != policy["accountId"] {
            continue;
        }
        for profile in policy["profiles"].as_array().into_iter().flatten() {
            let days = profile["days"].as_u64().unwrap_or(0);
            if item["meta"]["profileId"] != profile["id"] {
                continue;
            }
            if profile["smart"]["pinned"]
                .as_array()
                .is_some_and(|ids| ids.contains(&item["id"]))
            {
                continue;
            }
            let seen = profile["watched"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|p| {
                    p["videoId"] == item["meta"]["videoId"]
                        && p["type"] == item["meta"]["meta"]["type"]
                        && (p["id"].is_null() || p["id"] == item["meta"]["meta"]["id"])
                });
            let playing =
                crate::desktop_player::playing_download(item["id"].as_str().unwrap_or(""));
            let now = desktop::now();
            if should_expire(item, days, seen.is_some(), playing, now)
                || smart_expiry(item, &profile["smart"], seen, playing, now)
            {
                remove(app, item["id"].as_str().unwrap_or(""))?;
                removed = true;
            }
        }
    }
    if removed {
        items = records(app)?;
    }
    Ok(json!({"items":items}))
}
fn smart_expiry(
    item: &Value,
    policy: &Value,
    seen: Option<&Value>,
    playing: bool,
    now: u64,
) -> bool {
    let hours = policy["hours"].as_u64().unwrap_or(0);
    let at = seen.and_then(|p| p["at"].as_u64()).unwrap_or(0);
    let completed = item["completedAt"].as_u64().unwrap_or(0);
    !playing
        && item["status"] == "complete"
        && policy["cleanup"] == true
        && item["meta"]["automatic"] == true
        && !policy["pinned"]
            .as_array()
            .is_some_and(|ids| ids.contains(&item["id"]))
        && (1..=168).contains(&hours)
        && at > 0
        && completed > 0
        && now.saturating_sub(at.max(completed)) >= hours * 3_600_000
}
fn should_expire(item: &Value, days: u64, watched: bool, playing: bool, now: u64) -> bool {
    let completed = item["completedAt"].as_u64().unwrap_or(0);
    item["status"] == "complete"
        && completed > 0
        && (1..=365).contains(&days)
        && !watched
        && !playing
        && now.saturating_sub(completed) >= days * 86_400_000
}
pub fn remove_watched(app: &tauri::AppHandle, context: &Value) -> Result<(), String> {
    for item in records(app)? {
        if item["meta"]["automatic"] != true
            && item["meta"]["accountId"] == context["accountId"]
            && item["meta"]["profileId"] == context["profileId"]
            && item["meta"]["videoId"] == context["videoId"]
            && item["meta"]["meta"]["type"] == context["meta"]["type"]
        {
            remove(app, item["id"].as_str().unwrap_or(""))?;
        }
    }
    Ok(())
}
fn correct_size(item: &Value, actual: u64) -> bool {
    actual > 0
        && item["bytes"].as_u64() == Some(actual)
        && item["total"].as_u64().unwrap_or(0) == actual
}
pub fn inspect(app: &tauri::AppHandle, args: Value) -> Result<Value, String> {
    let id = args["id"].as_str().ok_or("Download unavailable")?;
    let item = records(app)?
        .into_iter()
        .find(|row| {
            row["id"] == id
                && row["status"] == "complete"
                && row["meta"]["profileId"] == args["profileId"]
                && row["meta"]["accountId"] == args["accountId"]
        })
        .ok_or("Download unavailable")?;
    let file = path(app, id)?;
    let stat = std::fs::symlink_metadata(&file).map_err(|_| "Download unavailable")?;
    if !stat.is_file() || !correct_size(&item, stat.len()) {
        return Err("Incomplete file".into());
    }
    inspect_file(
        &desktop::resource(app, "mpv/primio-player.exe")?,
        &desktop::resource(app, "player/primio-travel.lua")?,
        &file,
    )
}
fn inspect_file(
    executable: &std::path::Path,
    script: &std::path::Path,
    file: &std::path::Path,
) -> Result<Value, String> {
    use std::{
        os::windows::process::CommandExt,
        process::{Command, Stdio},
    };
    let mut child = Command::new(executable)
        .creation_flags(0x08000000)
        .args([
            "--no-config",
            "--load-scripts=no",
            "--no-terminal",
            "--vo=null",
            "--ao=null",
            "--hwdec=no",
            "--sub-auto=no",
            "--audio-file-auto=no",
            "--ytdl=no",
            "--resume-playback=no",
            "--access-references=no",
            "--demuxer=lavf",
            "--demuxer-lavf-o=protocol_whitelist=none",
            "--frames=3",
            "--pause=no",
        ])
        .arg(format!("--script={}", script.display()))
        .arg("--")
        .arg(file)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "Player unavailable")?;
    let deadline = std::time::Instant::now() + Duration::from_secs(8);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if std::time::Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(40))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Offline check interrupted".into());
            }
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|_| "Offline check failed")?;
    let result = std::str::from_utf8(&output.stdout)
        .ok()
        .and_then(|v| v.lines().find_map(|s| s.strip_prefix("PRIMIO_TRAVEL ")))
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .ok_or("Unreadable download")?;
    if !output.status.success() || !result["audio"].is_array() || !result["subtitles"].is_array() {
        return Err("Missing tracks".into());
    }
    Ok(result)
}
#[test]
fn travel_rejects_truncated_file() {
    let item = json!({"bytes":1500,"total":1500});
    assert!(correct_size(&item, 1500));
    assert!(!correct_size(&item, 1499));
    assert!(!correct_size(&item, 0));
}
#[test]
fn travel_reads_test_tracks_when_fixture_is_available() {
    let Some(fixture) = std::env::var_os("PRIMIO_TRAVEL_FIXTURE") else {
        return;
    };
    let value = inspect_file(
        "resources/windows/mpv/primio-player.exe".as_ref(),
        "resources/windows/player/primio-travel.lua".as_ref(),
        fixture.as_ref(),
    )
    .unwrap();
    assert_eq!(value["audio"][0], "fra");
    assert_eq!(value["subtitles"], json!([]));
}
pub fn play(app: &tauri::AppHandle, args: Value) -> Result<Value, String> {
    let id = args["id"].as_str().ok_or("Missing download")?;
    let item = records(app)?
        .into_iter()
        .find(|v| v["id"] == id && v["status"] == "complete")
        .ok_or("Download unavailable")?;
    let file = path(app, id)?;
    if !file.exists() {
        return Err("Download file unavailable".into());
    }
    let mut options = crate::desktop_player::decoded(&args["options"])?;
    options["playerExtra"] = json!(options.to_string());
    options["progressContext"] = options["context"].clone();
    options["url"] = json!(file.to_string_lossy());
    options["title"] = item["title"].clone();
    options["downloadId"] = json!(id);
    crate::desktop_player::start(app, options)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cleanup_requires_opt_in_and_keeps_manual_pinned_and_playing() {
        let mut item =
            json!({"status":"complete","meta":{"automatic":true},"id":"a","completedAt":1});
        let mut policy = json!({"cleanup":true,"hours":24,"pinned":[]});
        let watched = json!({"at":100});
        let expired =
            |v: &Value, p: &Value, playing| smart_expiry(v, p, Some(&watched), playing, 86_400_100);
        assert!(expired(&item, &policy, false));
        assert!(!expired(&item, &policy, true));
        assert!(!smart_expiry(
            &item,
            &policy,
            Some(&watched),
            false,
            86_400_099
        ));
        policy["cleanup"] = json!(false);
        assert!(!expired(&item, &policy, false));
        policy["cleanup"] = json!(true);
        policy["pinned"] = json!(["a"]);
        assert!(!expired(&item, &policy, false));
        policy["pinned"] = json!([]);
        item["meta"]["automatic"] = json!(false);
        assert!(!expired(&item, &policy, false));
    }
    #[test]
    fn rejects_incomplete_responses_even_if_the_fragment_length_matches() {
        use reqwest::{header::HeaderValue, StatusCode};
        let partial = |r: &str, len| {
            content_length(
                StatusCode::PARTIAL_CONTENT,
                Some(&HeaderValue::from_str(r).unwrap()),
                len,
            )
        };
        assert!(partial("bytes 0-4095/8192", Some(4096)).is_err());
        assert!(partial("bytes 4096-8191/8192", Some(4096)).is_err());
        assert!(partial("bytes 0-4095/*", None).is_err());
        assert!(partial("bytes 0-4095/4096", Some(4095)).is_err());
        assert!(partial("bytes 0-18446744073709551615/0", None).is_err());
        assert_eq!(partial("bytes 0-4095/4096", None).unwrap(), 4096);
        assert_eq!(partial("bytes 0-4095/4096", Some(4096)).unwrap(), 4096);
        assert_eq!(content_length(StatusCode::OK, None, None).unwrap(), 0);
        assert_eq!(
            content_length(StatusCode::OK, None, Some(4096)).unwrap(),
            4096
        );
        assert!(content_length(StatusCode::NO_CONTENT, None, None).is_err());
    }
    #[test]
    fn only_a_missing_catalog_is_initialized_as_empty() {
        assert!(decode_records(None).unwrap().is_empty());
        assert!(decode_records(Some("[]")).unwrap().is_empty());
        for raw in [
            "[{",
            "{}",
            "[null]",
            r#"[{"id":"a"}]"#,
            r#"[{"id":"a","status":"failed"},{"id":"a","status":"queued"}]"#,
        ] {
            assert!(decode_records(Some(raw)).is_err());
        }
    }
    #[test]
    fn recovery_is_idempotent_and_does_not_confuse_io_errors_with_missing_media() {
        let mut items=decode_records(Some(r#"[{"id":"a","status":"complete"},{"id":"b","status":"complete"},{"id":"c","status":"queued"}]"#)).unwrap();
        let initial = items.clone();
        assert!(reconcile(&mut items, |_| Err("blocked".into())).is_err());
        assert_eq!(items, initial);
        assert!(reconcile(&mut items, |id| Ok(id == "a")).unwrap());
        assert!(items[0]["completedAt"].as_u64().unwrap() > 0);
        assert_eq!(items[1]["status"], "missing");
        assert_eq!(items[2]["status"], "failed");
        let stable = items.clone();
        assert!(!reconcile(&mut items, |_| Ok(true)).unwrap());
        assert_eq!(items, stable);
    }
    #[test]
    fn rejects_download_path_traversal() {
        for bad in ["../secret", "C:\\secret", "", "a/b", "a.b", "../", "a:b"] {
            assert!(!valid_id(bad));
        }
        assert!(valid_id("172222222-3"));
    }
    #[test]
    fn retention_starts_at_completion_and_preserves_playing_or_watched_files() {
        let day = 86_400_000;
        let item = json!({"status":"complete","createdAt":1,"completedAt":day * 3});
        assert!(!should_expire(&item, 1, false, false, day * 3 + 1));
        assert!(should_expire(&item, 1, false, false, day * 4));
        assert!(!should_expire(&item, 1, false, true, day * 4));
        assert!(!should_expire(&item, 1, true, false, day * 4));
        assert!(!should_expire(&item, 0, false, false, day * 4));
        assert!(!should_expire(&item, u64::MAX, false, false, u64::MAX));
        assert!(!should_expire(&item, 1, false, false, day * 2));
        assert!(!should_expire(
            &json!({"status":"complete"}),
            1,
            false,
            false,
            day * 4
        ));
        assert!(!should_expire(
            &json!({"status":"downloading","completedAt":1}),
            1,
            false,
            false,
            day * 4
        ));
    }
}
