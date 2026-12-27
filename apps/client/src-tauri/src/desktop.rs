use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
    Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH},
};
static STORAGE_LOCK: Mutex<()> = Mutex::new(());
static NOTIFICATION_LOCK: Mutex<()> = Mutex::new(());

pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
pub fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}
pub fn free_space(path: &std::path::Path) -> u64 {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut available = 0;
    if unsafe {
        windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut available,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    } == 0
    {
        return 0;
    }
    available
}
fn store_path(app: &tauri::AppHandle, key: &str) -> Result<PathBuf, String> {
    if key.is_empty()
        || key.len() > 64
        || !key.bytes().all(|v| v.is_ascii_alphanumeric() || v == b'_')
    {
        return Err("Invalid storage key".into());
    }
    let path = data_dir(app)?.join("secure");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path.join(format!("{key}.bin")))
}
fn protect(bytes: &[u8], decrypt: bool) -> Result<Vec<u8>, String> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    unsafe {
        let result = if decrypt {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if result == 0 {
            return Err("Windows could not unlock the local data.".into());
        }
        let data = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(data)
    }
}
pub fn read(app: &tauri::AppHandle, key: &str) -> Result<Option<String>, String> {
    let _lock = STORAGE_LOCK.lock().map_err(|e| e.to_string())?;
    read_record(&store_path(app, key)?)
}

fn read_record(path: &std::path::Path) -> Result<Option<String>, String> {
    let data = match fs::read(path) {
        Ok(data) => data,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    String::from_utf8(protect(&data, true)?)
        .map(Some)
        .map_err(|e| e.to_string())
}
pub fn write(app: &tauri::AppHandle, key: &str, value: &str) -> Result<(), String> {
    let _lock = STORAGE_LOCK.lock().map_err(|e| e.to_string())?;
    let path = store_path(app, key)?;
    let temp = path.with_extension("tmp");
    fs::write(&temp, protect(value.as_bytes(), false)?).map_err(|e| e.to_string())?;
    use std::os::windows::ffi::OsStrExt;
    let from: Vec<u16> = temp.as_os_str().encode_wide().chain(Some(0)).collect();
    let to: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    if unsafe {
        MoveFileExW(
            from.as_ptr(),
            to.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    } == 0
    {
        return Err("Could not save local data".into());
    }
    Ok(())
}
pub fn detail_cache(app: &tauri::AppHandle, clear: bool) -> Result<u64, String> {
    let _lock = STORAGE_LOCK.lock().map_err(|e| e.to_string())?;
    let mut total = 0;
    for i in 0..16 {
        let path = store_path(app, &format!("detailCache_{i:x}"))?;
        match fs::symlink_metadata(&path) {
            Ok(info) if info.is_file() => {
                if clear {
                    fs::remove_file(path).map_err(|e| e.to_string())?;
                } else {
                    total += info.len();
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            _ => return Err("Cache unavailable".into()),
        }
    }
    Ok(total)
}
pub fn resource(app: &tauri::AppHandle, relative: &str) -> Result<PathBuf, String> {
    let root = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("windows");
    let installed = root.join(relative);
    if installed.exists() {
        return Ok(installed);
    }
    #[cfg(debug_assertions)]
    {
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources/windows")
            .join(relative);
        if dev.exists() {
            return Ok(dev);
        }
    }
    Err(format!("Missing Primio resource: {relative}"))
}
pub fn call(app: &tauri::AppHandle, command: &str, args: Value) -> Result<Value, String> {
    match command {
        "openLink" => {
            app.opener()
                .open_url(args["url"].as_str().ok_or("Invalid URL")?, None::<&str>)
                .map_err(|e| e.to_string())?;
            Ok(json!({}))
        }
        "copyText" => {
            arboard::Clipboard::new()
                .map_err(|e| e.to_string())?
                .set_text(args["text"].as_str().unwrap_or(""))
                .map_err(|e| e.to_string())?;
            Ok(json!({}))
        }
        "play" => crate::desktop_player::start(app, args),
        "updateMedia" => crate::desktop_player::update_media(args),
        "downloadStart" => crate::desktop_downloads::start(app, args),
        "inspectDownload" => crate::desktop_downloads::inspect(app, args),
        "downloadList" => crate::desktop_downloads::list(app),
        "downloadRemove" => {
            crate::desktop_downloads::remove(app, args["id"].as_str().unwrap_or(""))
        }
        "playDownload" => crate::desktop_downloads::play(app, args),
        "notificationConfig" => {
            let raw = args["value"]
                .as_str()
                .ok_or("Missing notification configuration")?;
            let config: Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
            let key = if config["kind"] == "evenings" {
                "nativeEvenings"
            } else {
                "nativeNotificationConfig"
            };
            if read(app, key)?.as_deref() != Some(raw) {
                write(app, key, raw)?;
            }
            check_notifications(app);
            Ok(json!({}))
        }
        "notificationPermission" => {
            let state = app
                .notification()
                .permission_state()
                .map_err(|e| e.to_string())?;
            Ok(json!({"enabled":state==tauri_plugin_notification::PermissionState::Granted}))
        }
        _ => Err("Unsupported Windows operation".into()),
    }
}
pub fn check_notifications(app: &tauri::AppHandle) {
    let Ok(_guard) = NOTIFICATION_LOCK.lock() else {
        return;
    };
    check_schedule(app, "nativeEvenings");
    check_schedule(app, "nativeNotificationConfig");
}

fn active_episode_scope(config: &Value, session: Option<&Value>, state: &Value) -> bool {
    let Some(profile) = state["activeProfileId"]
        .as_str()
        .filter(|id| !id.is_empty())
    else {
        return false;
    };
    if state["settings"]["episodeNotifications"] != true {
        return false;
    }
    let owner = match session {
        None => "local",
        Some(s) if s.is_object() && s["pendingLogout"] != true && s["pendingLogin"].is_null() => {
            match (s["token"].as_str(), s["email"].as_str()) {
                (Some(token), Some(email)) if !token.is_empty() && !email.is_empty() => email,
                (Some(""), Some("")) => "local",
                _ => return false,
            }
        }
        _ => return false,
    };
    config["scope"] == format!("{owner}:{profile}")
}

fn still_active(app: &tauri::AppHandle, config: &Value) -> bool {
    let Ok(raw) = read(app, "session") else {
        return false;
    };
    let Ok(session) = raw
        .as_deref()
        .map(serde_json::from_str::<Value>)
        .transpose()
    else {
        return false;
    };
    let Ok(Some(state)) = read(app, "state") else {
        return false;
    };
    serde_json::from_str::<Value>(&state)
        .is_ok_and(|state| active_episode_scope(config, session.as_ref(), &state))
}

// Only a missing ledger denotes a first run. On a read or format error,
// defer notifications rather than replaying and replacing existing receipts.
fn notification_receipts(raw: Result<Option<String>, String>) -> Option<Vec<String>> {
    match raw.ok()? {
        Some(text) => serde_json::from_str(&text).ok(),
        None => Some(Vec::new()),
    }
}

fn check_schedule(app: &tauri::AppHandle, key: &str) {
    let Ok(Some(raw)) = read(app, key) else {
        return;
    };
    let Ok(config) = serde_json::from_str::<Value>(&raw) else {
        return;
    };
    let evening = key == "nativeEvenings";
    if evening {
        let Some(account) = config["account"].as_str().filter(|s| !s.is_empty()) else {
            return;
        };
        let session = read(app, "session")
            .ok()
            .flatten()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok());
        if !session.is_some_and(|s| s["email"] == account) {
            return;
        }
    } else if config["episodes"].as_bool() != Some(true) {
        return;
    }
    let scope = if evening {
        "evening"
    } else {
        config["scope"].as_str().unwrap_or("")
    };
    let Some(mut seen) = notification_receipts(read(app, "nativeNotificationSeen")) else {
        return;
    };
    let time = now();
    let since = if evening {
        0
    } else {
        config["since"].as_u64().unwrap_or(time)
    };
    // The timer may run before the WebView has refreshed a previous profile's
    // notification configuration. Read the active state only for a due entry.
    let mut verified = evening;
    let initial = seen.len();
    for entry in config["entries"].as_array().into_iter().flatten() {
        let at = entry["at"].as_u64().unwrap_or(0);
        let id = format!("{}:{}", scope, entry["id"].as_str().unwrap_or(""));
        if at >= since
            && at <= time
            && (!evening || entry["until"].as_u64().is_some_and(|until| time < until))
            && time - at < 86400000
            && !seen.contains(&id)
        {
            if !verified {
                if !still_active(app, &config) {
                    return;
                }
                verified = true;
            }
            if app
                .notification()
                .builder()
                .title(entry["title"].as_str().unwrap_or("Primio"))
                .body(entry["body"].as_str().unwrap_or(""))
                .show()
                .is_ok()
            {
                seen.push(id);
            }
        }
    }
    if seen.len() == initial {
        return;
    }
    if seen.len() > 2000 {
        seen.drain(0..seen.len() - 2000);
    }
    let _ = write(
        app,
        "nativeNotificationSeen",
        &serde_json::to_string(&seen).unwrap_or_default(),
    );
}
pub fn report_error(app: &tauri::AppHandle, error: String) {
    let _ = app.emit("player-error", error);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn episode_notifications_require_the_active_account_and_profile_after_restart() {
        let config = json!({"scope":"lab:p1"});
        let session = json!({"email":"lab","token":"synthetic"});
        let mut state = json!({"activeProfileId":"p1","settings":{"episodeNotifications":true}});
        assert!(active_episode_scope(&config, Some(&session), &state));
        assert!(!active_episode_scope(&config, None, &state));
        assert!(!active_episode_scope(
            &config,
            Some(&json!({"email":"new","token":"synthetic"})),
            &state
        ));
        assert!(!active_episode_scope(
            &config,
            Some(&json!({"email":"lab","token":""})),
            &state
        ));
        let local = json!({"scope":"local:p1"});
        assert!(active_episode_scope(&local, None, &state));
        assert!(active_episode_scope(
            &local,
            Some(&json!({"email":"","token":""})),
            &state
        ));
        assert!(!active_episode_scope(
            &local,
            Some(&json!({"email":"","token":"","pendingLogout":true})),
            &state
        ));
        assert!(!active_episode_scope(
            &local,
            Some(
                &json!({"email":"","token":"","pendingLogin":{"email":"lab","token":"synthetic","version":1}})
            ),
            &state
        ));
        state["activeProfileId"] = json!("p2");
        assert!(!active_episode_scope(&config, Some(&session), &state));
        state["activeProfileId"] = json!("p1");
        state["settings"]["episodeNotifications"] = json!(false);
        assert!(!active_episode_scope(&config, Some(&session), &state));
    }
    #[test]
    fn receipt_errors_do_not_start_a_new_notification_ledger() {
        assert_eq!(notification_receipts(Ok(None)), Some(Vec::new()));
        assert_eq!(
            notification_receipts(Ok(Some(r#"["a","b"]"#.into()))),
            Some(vec!["a".to_string(), "b".to_string()])
        );
        assert_eq!(notification_receipts(Err("blocked".into())), None);
        for raw in ["[", "{}", "[null]"] {
            assert_eq!(notification_receipts(Ok(Some(raw.into()))), None);
        }
    }

    #[test]
    fn distinguishes_a_missing_record_from_an_unreadable_or_corrupt_record() {
        let dir =
            std::env::temp_dir().join(format!("primio-record-{}-{}", std::process::id(), now()));
        fs::create_dir(&dir).unwrap();
        let file = dir.join("synthetic.bin");
        assert_eq!(read_record(&file).unwrap(), None);
        assert!(read_record(&dir).is_err());
        fs::write(&file, b"broken").unwrap();
        assert!(read_record(&file).is_err());
        fs::write(&file, protect(b"[]", false).unwrap()).unwrap();
        assert_eq!(read_record(&file).unwrap().as_deref(), Some("[]"));
        fs::remove_file(file).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn windows_encryption_roundtrip_and_tamper() {
        let encrypted = protect(b"private-test-session", false).unwrap();
        assert_ne!(encrypted, b"private-test-session");
        assert_eq!(protect(&encrypted, true).unwrap(), b"private-test-session");
        let mut modified = encrypted;
        let n = modified.len() - 1;
        modified[n] ^= 1;
        assert!(protect(&modified, true).is_err());
    }
}
