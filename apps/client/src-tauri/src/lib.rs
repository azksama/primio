mod casting;
mod chatgpt;
#[cfg(target_os = "windows")]
mod desktop;
#[cfg(target_os = "windows")]
mod desktop_artwork;
#[cfg(target_os = "windows")]
mod desktop_downloads;
#[cfg(target_os = "windows")]
mod desktop_media;
#[cfg(target_os = "windows")]
mod desktop_player;
#[cfg(target_os = "windows")]
mod discord;
mod extensions;
mod lumio;
mod media_extras;
mod media_tools;
mod network;
mod party;
mod playback_sync;
#[cfg(target_os = "android")]
mod player;
mod provider_reads;
mod stream_warmup;
mod subtitle_fonts;
mod updates;
#[cfg(target_os = "windows")]
mod windows_cast;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::Manager;
#[cfg(target_os = "android")]
struct Mobile(tauri::plugin::PluginHandle<tauri::Wry>);
#[derive(Debug, Serialize)]
pub struct ApiError {
    message: String,
    status: u16,
    data: Value,
}
// Optional metadata can arrive after the player has opened. Apply the same URL
// checks as play_media and bind each update to one invocation, not the content ID.
#[tauri::command]
async fn update_media(
    app: tauri::AppHandle,
    session: String,
    subtitles: Option<Vec<Subtitle>>,
    skip_segments: Option<Value>,
    release_episode: Option<bool>,
) -> Result<(), String> {
    if session.is_empty() || session.len() > 80 {
        return Err("Invalid media session".into());
    }
    let mut patch = json!({"session": session});
    if release_episode == Some(true) {
        patch["releaseEpisode"] = json!(true);
    }
    if let Some(subs) = subtitles {
        let safe: Vec<_> = subs
            .into_iter()
            .filter(|s| network::validate_media(&s.url).is_ok())
            .take(200)
            .collect();
        patch["subtitles"] = json!(safe);
    }
    if let Some(segments) = skip_segments {
        let items = segments.as_array().ok_or("Invalid segments")?;
        if items.len() > 200 || items.iter().any(|s| {
            !matches!((s["start"].as_f64(), s["end"].as_f64()), (Some(a), Some(b)) if a >= 0. && b > a)
        }) {
            return Err("Invalid segments".into());
        }
        patch["skipSegments"] = segments;
    }
    let value = patch.to_string();
    if value.len() > 500_000 {
        return Err("Player update too large".into());
    }
    mobile_call(&app, "updateMedia", json!({"value":value}))?;
    Ok(())
}
#[cfg(target_os = "windows")]
static DICTATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
#[tauri::command]
fn stop_dictation() {
    #[cfg(target_os = "windows")]
    DICTATION.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

#[tauri::command]
async fn voice_reply(app: tauri::AppHandle, text: String, language: String) -> Result<(), String> {
    if text.len() > 16000
        || language.len() > 20
        || !language
            .chars()
            .all(|c| c.is_ascii_alphabetic() || c == '-')
    {
        return Err("voice".into());
    }
    #[cfg(target_os = "android")]
    mobile_call(
        &app,
        "voiceReply",
        json!({"text":json!({"text":text,"language":language}).to_string()}),
    )?;
    #[cfg(not(target_os = "android"))]
    let _ = app;
    Ok(())
}
#[tauri::command]
async fn voice_search(app: tauri::AppHandle, language: String) -> Result<String, String> {
    if language.len() > 20
        || !language
            .chars()
            .all(|c| c.is_ascii_alphabetic() || c == '-')
    {
        return Err("Invalid language".into());
    }
    #[cfg(target_os = "android")]
    return Ok(
        mobile_call(&app, "voiceSearch", json!({"text":language}))?["text"]
            .as_str()
            .unwrap_or("")
            .to_owned(),
    );
    #[cfg(target_os = "windows")]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(move || {
            use std::os::windows::process::CommandExt;
            let script = r#"$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); Add-Type -AssemblyName System.Speech; $info=[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -like ($env:PRIMIO_SPEECH_LANG+'*') } | Select-Object -First 1; if($info){$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new($info)}else{$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new()}; try { $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new()); $engine.SetInputToDefaultAudioDevice(); $engine.InitialSilenceTimeout=[TimeSpan]::FromSeconds(8); $engine.BabbleTimeout=[TimeSpan]::FromSeconds(8); $result=$engine.Recognize([TimeSpan]::FromSeconds(15)); if($result){[Console]::Write($result.Text)} } finally { $engine.Dispose() }"#;
            use std::{process::Stdio,time::Instant,sync::atomic::Ordering};
            let id=DICTATION.fetch_add(1,Ordering::SeqCst)+1;
            let mut child=std::process::Command::new("powershell.exe")
                .args(["-NoProfile","-NonInteractive","-Command",script])
                .env("PRIMIO_SPEECH_LANG",language).creation_flags(0x08000000)
                .stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_|"Voice recognition unavailable".to_string())?;
            let start=Instant::now();
            while child.try_wait().map_err(|_|"voice")?.is_none() {
                if DICTATION.load(Ordering::SeqCst)!=id || start.elapsed().as_secs()>35 {
                    let _=child.kill();
                    let _=child.wait();
                    return Ok(String::new());
                }
                std::thread::sleep(std::time::Duration::from_millis(80));
            }
            let output=child.wait_with_output().map_err(|_|"voice")?;
            if !output.status.success(){return Err("Voice recognition unavailable: check the microphone and installed speech language".to_string())}
            Ok(String::from_utf8_lossy(&output.stdout).trim().chars().take(500).collect())
        }).await.map_err(|e|e.to_string())?
    }
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        let _ = (app, language);
        Err("Voice recognition unavailable".into())
    }
}
#[tauri::command]
fn cancel_fetch(request_id: String) {
    provider_reads::cancel(request_id);
}

#[tauri::command]
async fn fetch_json(url: String, request_id: Option<String>) -> Result<Value, String> {
    let mut response = if let Some(id) = request_id {
        provider_reads::run(id, network::fetch_json(&url)).await?
    } else {
        network::fetch_json(&url).await?
    };
    for extension in extensions::registry() {
        response = extension.resource(&url, response)?;
    }
    Ok(response)
}
#[tauri::command]
async fn provider_request(operation: String, body: Value) -> Result<Value, String> {
    network::provider_request(&operation, body).await
}
#[tauri::command]
async fn crash_report(app: tauri::AppHandle) -> Result<String, String> {
    #[cfg(target_os = "android")]
    return Ok(mobile_call(&app, "crashReport", json!({}))?["report"]
        .as_str()
        .unwrap_or("")
        .to_owned());
    #[cfg(not(target_os = "android"))]
    {
        let path = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("native-crash.txt");
        Ok(std::fs::read_to_string(path)
            .unwrap_or_default()
            .chars()
            .take(32768)
            .collect())
    }
}
// A recreated WebView must not start a second opening (or interrupt playback).
#[tauri::command]
async fn opening_policy(app: tauri::AppHandle) -> Result<Value, String> {
    use std::sync::atomic::{AtomicBool, Ordering};
    static CLAIMED: AtomicBool = AtomicBool::new(false);
    let first = !CLAIMED.swap(true, Ordering::Relaxed);
    #[cfg(target_os = "android")]
    {
        let mut policy = mobile_call(&app, "openingPolicy", json!({}))?;
        if !first {
            policy["play"] = Value::Bool(false);
        }
        Ok(policy)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(json!({ "play": first && cfg!(target_os = "windows") }))
    }
}
#[tauri::command]
async fn tv_navigation_sound(app: tauri::AppHandle, direction: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    mobile_call(&app, "tvNavigationSound", json!({"text":direction}))?;
    #[cfg(not(target_os = "android"))]
    let _ = (app, direction);
    Ok(())
}
#[tauri::command]
async fn tv_device(app: tauri::AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    return Ok(mobile_call(&app, "tvDevice", json!({}))?["tv"]
        .as_bool()
        .unwrap_or(false));
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(false)
    }
}
#[tauri::command]
async fn scan_tv_code(app: tauri::AppHandle) -> Result<Value, String> {
    mobile_call(&app, "scanTvCode", json!({}))
}
#[tauri::command]
async fn google_cast(app: tauri::AppHandle, action: String, data: Value) -> Result<Value, String> {
    #[cfg(target_os = "windows")]
    {
        let _ = app;
        windows_cast::control(&action, &data).await
    }
    #[cfg(not(target_os = "windows"))]
    mobile_call(
        &app,
        "googleCast",
        json!({"action":action,"data":data.to_string()}),
    )
}
#[tauri::command]
async fn api_request(
    path: String,
    method: String,
    body: Value,
    token: Option<String>,
) -> Result<Value, ApiError> {
    network::api_request(&path, &method, body, token).await
}
fn mobile_call(app: &tauri::AppHandle, command: &str, args: Value) -> Result<Value, String> {
    #[cfg(target_os = "android")]
    {
        app.state::<Mobile>()
            .0
            .run_mobile_plugin(command, args)
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "windows")]
    {
        desktop::call(app, command, args)
    }
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        let _ = (app, command, args);
        Err("Cette fonction native est disponible sur Android.".into())
    }
}
#[tauri::command]
async fn notification_config(app: tauri::AppHandle, data: String) -> Result<Value, String> {
    if data.len() > 1_000_000 {
        return Err("Notification data too large".into());
    }
    mobile_call(&app, "notificationConfig", json!({"value":data}))
}
#[tauri::command]
async fn notification_permission(app: tauri::AppHandle, request: bool) -> Result<Value, String> {
    mobile_call(&app, "notificationPermission", json!({"request":request}))
}
#[tauri::command]
async fn native_auth(app: tauri::AppHandle, register: bool) -> Result<Value, String> {
    loop {
        let input = mobile_call(&app, "authForm", json!({"register": register}))?;
        if input["cancelled"].as_bool().unwrap_or(false) {
            return Ok(input);
        }
        let signup = input["register"].as_bool().unwrap_or(false);
        let path = if signup {
            "/auth/signup"
        } else {
            "/auth/login"
        };
        match network::api_request(path, "POST", input.clone(), None).await {
            Ok(mut result) => {
                mobile_call(&app, "authComplete", json!({"success": true}))?;
                result["email"] = input["email"].clone();
                result["register"] = json!(signup);
                return Ok(result);
            }
            Err(error) => {
                mobile_call(
                    &app,
                    "authComplete",
                    json!({"success": false, "message": error.message}),
                )?;
            }
        }
    }
}
fn writable_storage_key(key: &str) -> bool {
    // Limit local detail pages to sixteen cache files regardless of addon input.
    matches!(
        key.strip_prefix("detailCache_").map(str::as_bytes),
        Some([b'0'..=b'9' | b'a'..=b'f'])
    ) || [
        "state",
        "session",
        "plugins",
        "accountSync",
        "profilePinAttempts",
        "notifications",
        "onboarding",
        "startupProfile",
        "downloadPolicy",
        "smartDownloads",
        "profileTools",
        "homeSnapshot",
        "catalogPages",
        "searchHistory",
        "libraryBin",
        "sourceHealth",
        "tasteMemory",
        "familyRules",
        "metadataCredentials",
        "lumioSessions",
        "discordConfig",
        "updateChannel",
        "liveChannels",
        "simklLinks",
    ]
    .contains(&key)
}

#[test]
fn limits_secure_write_keys() {
    for key in ["detailCache_0", "detailCache_f", "state", "session"] {
        assert!(writable_storage_key(key));
    }
    for key in [
        "detailCache_",
        "detailCache_10",
        "detailCache_g",
        "detailCache_../",
        "playerProgress",
    ] {
        assert!(!writable_storage_key(key));
    }
}

#[tauri::command]
async fn detail_cache(app: tauri::AppHandle, clear: bool) -> Result<u64, String> {
    #[cfg(target_os = "android")]
    return mobile_call(&app, "detailCache", json!({"value":clear.to_string()}))?["size"]
        .as_u64()
        .ok_or_else(|| "Cache unavailable".into());
    #[cfg(target_os = "windows")]
    return desktop::detail_cache(&app, clear);
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    Ok(0)
}
#[tauri::command]
async fn secure_read(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    if key != "playerProgress" && !writable_storage_key(&key) {
        return Err("Clé invalide".into());
    }
    #[cfg(target_os = "android")]
    {
        let value = mobile_call(&app, "secureRead", json!({"key":key}))?;
        Ok(value["value"].as_str().map(str::to_owned))
    }
    #[cfg(target_os = "windows")]
    {
        desktop::read(&app, &key)
    }
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        let _ = app;
        Ok(None)
    }
}
#[tauri::command]
async fn secure_write(app: tauri::AppHandle, key: String, value: String) -> Result<(), String> {
    if !writable_storage_key(&key) || value.len() > 2_000_000 {
        return Err("Données invalides".into());
    }
    #[cfg(target_os = "android")]
    {
        mobile_call(&app, "secureWrite", json!({"key":key,"value":value}))?;
    }
    #[cfg(target_os = "windows")]
    {
        desktop::write(&app, &key, &value)?;
    }
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        let _ = (app, value);
    }
    Ok(())
}
#[derive(Serialize, Deserialize)]
pub struct Subtitle {
    pub id: String,
    pub url: String,
    pub lang: String,
}
#[tauri::command]
// Preserve the existing named IPC arguments used by released clients.
#[allow(clippy::too_many_arguments)]
async fn play_media(
    app: tauri::AppHandle,
    url: String,
    title: String,
    external: bool,
    position: f64,
    progress_context: String,
    player_extra: String,
    headers: std::collections::HashMap<String, String>,
    subtitles: Vec<Subtitle>,
    language: String,
    subtitle_language: String,
    seek_backward: u32,
    seek_forward: u32,
    subtitle_size: u32,
    playback_speed: f64,
    hardware_decoding: bool,
    cache_size_gb: f64,
    skip_segments: Value,
    auto_skip_intro: bool,
    show_subtitles: bool,
) -> Result<(), String> {
    let mut request = primio_plugin_sdk::PlaybackRequest {
        url,
        title,
        headers,
    };
    for extension in extensions::registry() {
        request = extension.before_play(request)?;
    }
    let primio_plugin_sdk::PlaybackRequest {
        url,
        title,
        headers,
    } = request;
    network::validate_media(&url)?;
    network::validate_headers(&headers)?;
    for s in &subtitles {
        network::validate_media(&s.url)?;
    }
    let extra: Value = serde_json::from_str(&player_extra).unwrap_or_default();
    let key = if !external && headers.is_empty() && position < 1.0 {
        extra["warmKey"].as_str()
    } else {
        None
    };
    let session = extra["mediaSession"].as_str();
    let url = stream_warmup::attach(&url, key, session)
        .await
        .unwrap_or(url);
    mobile_call(
        &app,
        "play",
        json!({"url":url,"title":title,"external":external,"position":position.max(0.0),"progressContext":progress_context,"playerExtra":player_extra,"headers":headers,"subtitles":subtitles,"language":language,"showSubtitles":show_subtitles,"subtitleLanguage":subtitle_language,"seekBackward":seek_backward.clamp(5,60),"seekForward":seek_forward.clamp(5,60),"subtitleSize":subtitle_size.clamp(24,72),"playbackSpeed":playback_speed.clamp(0.5,2.0),"hardwareDecoding":hardware_decoding,"cacheSizeGb":cache_size_gb.clamp(0.0,10.0),"skipSegments":skip_segments,"autoSkipIntro":auto_skip_intro}),
    ).inspect_err(|_|stream_warmup::close(session))?;
    Ok(())
}
#[tauri::command]
async fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "Lien invalide")?;
    if parsed.scheme() != "https" {
        return Err("HTTPS requis".into());
    }
    mobile_call(&app, "openLink", json!({"url":url}))?;
    Ok(())
}
#[tauri::command]
fn set_theme(app: tauri::AppHandle, theme: String) -> Result<(), String> {
    if theme.len() > 4096 {
        return Err("Theme too large".into());
    }
    let _: Value = serde_json::from_str(&theme).map_err(|_| "Invalid theme")?;
    #[cfg(target_os = "android")]
    mobile_call(&app, "setTheme", json!({"value":theme}))?;
    #[cfg(not(target_os = "android"))]
    let _ = (app, theme);
    Ok(())
}
#[tauri::command]
async fn wifi_connection() -> bool {
    #[cfg(target_os = "windows")]
    {
        return tauri::async_runtime::spawn_blocking(desktop_downloads::wifi)
            .await
            .unwrap_or(false);
    }
    #[cfg(not(target_os = "windows"))]
    false
}
#[tauri::command]
async fn download_start(
    app: tauri::AppHandle,
    url: String,
    title: String,
    metadata: Value,
    headers: std::collections::HashMap<String, String>,
    wifi_only: bool,
) -> Result<Value, String> {
    network::validate_media(&url)?;
    network::validate_headers(&headers)?;
    mobile_call(
        &app,
        "downloadStart",
        json!({"url":url,"title":title,"metadata":metadata.to_string(),"headers":headers,"wifiOnly":wifi_only}),
    )
}
#[tauri::command]
async fn download_list(app: tauri::AppHandle) -> Result<Value, String> {
    mobile_call(&app, "downloadList", json!({}))
}
#[tauri::command]
async fn private_audio(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    if !cfg!(target_os = "android")
        || payload["id"].as_str().is_none_or(|v| v.len() != 36)
        || payload.to_string().len() > 96000
    {
        return Err("Invalid receiver".into());
    }
    match payload["action"].as_str() {
        Some("start") => {
            let url = network::validate_media(payload["url"].as_str().ok_or("Missing source")?)?;
            if url.scheme() != "https" {
                return Err("Use an HTTPS source".into());
            }
            network::validate_headers(
                &serde_json::from_value(payload["headers"].clone())
                    .map_err(|_| "Invalid headers")?,
            )?;
        }
        Some("sync" | "stop") => {}
        _ => return Err("Invalid receiver command".into()),
    }
    mobile_call(&app, "privateAudio", json!({"text":payload.to_string()}))
}
#[tauri::command]
async fn inspect_download(
    app: tauri::AppHandle,
    id: String,
    profile_id: String,
    account_id: String,
) -> Result<Value, String> {
    static LIMIT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let permit = LIMIT.acquire().await.map_err(|_| "Inspection cancelled")?;
    if id.is_empty() || id.len() > 80 || account_id.is_empty() || profile_id.is_empty() {
        return Err("Invalid download".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _hold = permit;
        mobile_call(
            &app,
            "inspectDownload",
            json!({"id":id,"profileId":profile_id,"accountId":account_id}),
        )
    })
    .await
    .map_err(|_| "Inspection unavailable")?
}
#[tauri::command]
async fn download_remove(app: tauri::AppHandle, id: String) -> Result<Value, String> {
    mobile_call(&app, "downloadRemove", json!({"id":id}))
}
#[tauri::command]
async fn play_download(app: tauri::AppHandle, id: String, options: Value) -> Result<Value, String> {
    mobile_call(
        &app,
        "playDownload",
        json!({"id":id,"options":options.to_string()}),
    )
}
#[tauri::command]
async fn copy_text(app: tauri::AppHandle, text: String) -> Result<Value, String> {
    if text.len() > 16384 {
        return Err("Texte trop long".into());
    }
    mobile_call(&app, "copyText", json!({"text":text}))
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "windows")]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            if let Ok(directory) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&directory);
                let original = std::panic::take_hook();
                std::panic::set_hook(Box::new(move |info| {
                    let report = format!(
                        "Primio {} · Rust panic · {:?}\n{}\n{}",
                        env!("CARGO_PKG_VERSION"),
                        std::time::SystemTime::now(),
                        info.location()
                            .map(|p| format!("{}:{}", p.file(), p.line()))
                            .unwrap_or_default(),
                        std::backtrace::Backtrace::force_capture()
                    );
                    let _ = std::fs::write(
                        directory.join("native-crash.txt"),
                        report.chars().take(32768).collect::<String>(),
                    );
                    original(info);
                }));
            }
            updates::cleanup(app.handle());
            if let Err(error) = desktop_downloads::recover(app.handle()) {
                desktop::report_error(app.handle(), error);
            }
            #[cfg(target_os = "windows")]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
            }
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    desktop::check_notifications(&handle);
                    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                desktop_player::stop();
            }
        });
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("primio-native")
                .setup(|app, api| {
                    #[cfg(target_os = "android")]
                    {
                        let handle =
                            api.register_android_plugin("fr.azks.primio", "PrimioPlugin")?;
                        app.manage(Mobile(handle));
                        updates::cleanup(app);
                        player::APP.set(app.clone()).ok();
                    }
                    #[cfg(not(target_os = "android"))]
                    let _ = (app, api);
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            media_extras::simkl_request,
            media_extras::television,
            media_extras::export_preferences,
            subtitle_fonts::prepare_subtitle_font,
            subtitle_fonts::remove_subtitle_font,
            stream_warmup::probe_stream,
            stream_warmup::warm_episode,
            stream_warmup::unmetered_connection,
            fetch_json,
            cancel_fetch,
            voice_search,
            voice_reply,
            stop_dictation,
            provider_request,
            updates::update_check,
            updates::update_download,
            updates::update_install,
            api_request,
            native_auth,
            notification_config,
            notification_permission,
            crash_report,
            opening_policy,
            tv_device,
            tv_navigation_sound,
            scan_tv_code,
            google_cast,
            casting::cast_discover,
            casting::cast_control,
            #[cfg(target_os = "windows")]
            discord::discord_presence,
            chatgpt::chatgpt,
            detail_cache,
            secure_read,
            secure_write,
            play_media,
            update_media,
            open_link,
            set_theme,
            wifi_connection,
            download_start,
            download_list,
            inspect_download,
            private_audio,
            download_remove,
            play_download,
            copy_text
        ])
        .run(tauri::generate_context!())
        .expect("Primio could not start");
}
