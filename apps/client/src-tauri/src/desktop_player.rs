use crate::desktop;
use crate::desktop_artwork::{prepare_episode_image, prepare_logo};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::os::windows::process::CommandExt;
use std::{
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::Emitter;
use tauri::Manager;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::windows::named_pipe::ClientOptions;

// Accept only the window owned by the active mpv child, never a caller's HWND.
fn pip_region(child: &Arc<Mutex<Child>>, state: &Value) {
    use windows_sys::Win32::{
        Foundation::RECT,
        Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn},
        UI::WindowsAndMessaging::{GetWindowRect, GetWindowThreadProcessId},
    };
    let Some(hwnd) = state["hwnd"].as_u64().filter(|v| *v != 0) else {
        return;
    };
    let Ok(mut child) = child.lock() else { return };
    if !matches!(child.try_wait(), Ok(None)) {
        return;
    }
    let handle = hwnd as *mut std::ffi::c_void;
    let mut pid = 0;
    let mut rect = RECT::default();
    // SAFETY: verify window ownership before applying a region. Windows takes
    // ownership on success only. Restoring fullscreen removes the clipping.
    unsafe {
        if GetWindowThreadProcessId(handle, &mut pid) == 0
            || pid != child.id()
            || GetWindowRect(handle, &mut rect) == 0
        {
            return;
        }
        if state["pip"] != true {
            SetWindowRgn(handle, std::ptr::null_mut(), 1);
            return;
        }
        let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
        let radius = (w.min(h) / 12).clamp(10, 24);
        let region = CreateRoundRectRgn(0, 0, w + 1, h + 1, radius * 2, radius * 2);
        if !region.is_null() && SetWindowRgn(handle, region, 1) == 0 {
            DeleteObject(region);
        }
    }
}

struct ActivePlayer {
    child: Arc<Mutex<Child>>,
    download_id: Option<String>,
    session: Option<String>,
    updates: tokio::sync::mpsc::Sender<Value>,
}

static PLAYER: Mutex<Option<ActivePlayer>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);
static DISPLAY: Mutex<Option<String>> = Mutex::new(None);

pub fn update_media(args: Value) -> Result<Value, String> {
    let patch = decoded(&args["value"])?;
    if let Some(player) = PLAYER.lock().map_err(|e| e.to_string())?.as_ref() {
        if player.session.is_some() && player.session.as_deref() == patch["session"].as_str() {
            let _ = player.updates.try_send(patch);
        }
    }
    Ok(Value::Null)
}

pub fn stop() {
    if let Ok(mut current) = PLAYER.lock() {
        if let Some(player) = current.take() {
            if let Ok(mut child) = player.child.lock() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

pub fn playing_download(id: &str) -> bool {
    PLAYER.lock().ok().is_some_and(|player| {
        player.as_ref().is_some_and(|player| {
            player.download_id.as_deref() == Some(id)
                && player
                    .child
                    .lock()
                    .ok()
                    .is_some_and(|mut child| child.try_wait().is_ok_and(|status| status.is_none()))
        })
    })
}

pub(super) fn decoded(value: &Value) -> Result<Value, String> {
    let value = match value {
        Value::String(raw) => serde_json::from_str(raw).map_err(|_| "Invalid player options")?,
        Value::Null => json!({}),
        value => value.clone(),
    };
    if value.is_object() {
        Ok(value)
    } else {
        Err("Invalid player options".into())
    }
}

// mpv's Lua runtime cannot resolve Windows extended-length path prefixes.
fn player_path(path: &std::path::Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc}");
    }
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_owned()
}

pub fn start(app: &tauri::AppHandle, args: Value) -> Result<Value, String> {
    let executable = desktop::resource(app, "mpv/primio-player.exe")?;
    let config_dir = desktop::resource(app, "player")?;
    let url = args["url"].as_str().ok_or("Missing media")?.to_owned();
    let extra = decoded(&args["playerExtra"])?;
    let context = decoded(&args["progressContext"])?;
    stop();
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let pipe_name = format!(
        r"\\.\pipe\primio-{}-{}-{}",
        std::process::id(),
        desktop::now(),
        generation
    );
    // mpv can be terminated before the Lua shutdown callback runs. Keep every
    // preview, image and the config under one directory owned by this playback.
    let directory = desktop::data_dir(app)?;
    let logo_dir = directory.join(format!(
        "player-{}-{generation}-{}",
        std::process::id(),
        desktop::now()
    ));
    let config = logo_dir.join("settings.json");
    let mut settings = extra.clone();
    settings["canCast"] = json!(crate::windows_cast::allowed(&args, &extra, &url));
    settings["party"] = json!(extra["party"].is_object());
    let monitors = app.available_monitors().unwrap_or_default();
    settings["displays"] = json!(monitors
        .iter()
        .enumerate()
        .filter_map(|(index, monitor)| monitor.name().map(|name| {
            json!({"index": index, "name": name, "width": monitor.size().width, "height": monitor.size().height})
        }))
        .collect::<Vec<_>>());
    let display = DISPLAY
        .lock()
        .ok()
        .and_then(|saved| saved.clone())
        .filter(|name| monitors.iter().any(|monitor| monitor.name() == Some(name)))
        .or_else(|| {
            app.get_webview_window("main")
                .and_then(|window| window.current_monitor().ok().flatten())
                .and_then(|monitor| monitor.name().cloned())
        });
    settings["title"] = args["title"].clone();
    settings["previewExecutable"] = json!(player_path(&executable));
    settings["previewPath"] = json!(player_path(&logo_dir.join("preview.bgra")));
    settings["previewHeaders"] = json!(args["headers"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.iter())
        .map(|(k, v)| format!("{k}: {}", v.as_str().unwrap_or("")))
        .collect::<Vec<_>>());
    settings["audioLanguage"] = args["language"].clone();
    settings["subtitleLanguage"] = args["subtitleLanguage"].clone();
    settings["showSubtitles"] = args["showSubtitles"].clone();
    settings["logoPath"] = json!(player_path(&logo_dir));
    let episode_image_dir = logo_dir.join("episodes");
    settings["episodeImagePath"] = json!(player_path(&episode_image_dir));
    let logo_url = extra["logo"].as_str().unwrap_or("").to_owned();
    settings["skipSegments"] = args["skipSegments"].clone();
    settings["autoSkipIntro"] = args["autoSkipIntro"].clone();
    let cache = directory.join("cache");
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let cache_gb = args["cacheSizeGb"].as_f64().unwrap_or(0.0).clamp(0.0, 10.0);
    let cache_bytes = ((cache_gb * 1_000_000_000.0) as u64)
        .min(desktop::free_space(&cache).saturating_sub(256_000_000));
    settings["cacheLimitBytes"] = json!(cache_bytes);
    std::fs::create_dir(&logo_dir).map_err(|e| e.to_string())?;
    if let Err(error) = std::fs::write(&config, settings.to_string()) {
        let _ = std::fs::remove_dir_all(&logo_dir);
        return Err(error.to_string());
    }
    let mut command = Command::new(executable);
    if extra["trackPolicy"]["output"] == "passthrough" && extra["nightAudio"] != true {
        command.arg("--audio-spdif=ac3,eac3,dts,dts-hd,truehd");
    }
    if let Some(index) = display.and_then(|name| {
        monitors
            .iter()
            .position(|monitor| monitor.name() == Some(&name))
    }) {
        command.arg(format!("--screen={index}"));
        command.arg(format!("--fs-screen={index}"));
    }
    if let Some(directory) = extra["customFont"]["directory"].as_str() {
        command.arg(format!("--sub-fonts-dir={directory}"));
    }
    command
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .arg("--idle=yes")
        .arg("--force-window=immediate")
        .arg("--border=no")
        .arg("--osc=no")
        .arg("--osd-font=Inter")
        .arg("--input-default-bindings=yes")
        .arg(
            if extra["party"]["canSwitch"] == true
                && extra["nextVideoId"]
                    .as_str()
                    .is_some_and(|id| !id.is_empty())
            {
                "--keep-open=yes"
            } else {
                "--keep-open=no"
            },
        )
        .arg("--save-position-on-quit=no")
        .arg("--fullscreen=yes")
        .arg("--ontop=no")
        .arg("--geometry=50%:50%")
        .arg(format!("--config-dir={}", player_path(&config_dir)))
        .arg(format!("--input-ipc-server={pipe_name}"))
        .arg(format!(
            "--title={}",
            args["title"].as_str().unwrap_or("Primio")
        ))
        .arg(format!(
            "--hwdec={}",
            if args["hardwareDecoding"].as_bool().unwrap_or(true) {
                if args["ultrawide"] == true {
                    "auto-copy"
                } else {
                    "auto-safe"
                }
            } else {
                "no"
            }
        ))
        .arg(format!(
            "--speed={}",
            args["playbackSpeed"]
                .as_f64()
                .unwrap_or(1.0)
                .clamp(0.5, 2.0)
        ))
        .arg(format!(
            "--start={}",
            match extra["resumePercent"].as_f64() {
                Some(v)
                    if v > 0.0
                        && v < 100.0
                        && args["position"].as_f64().unwrap_or_default() == 0.0 =>
                    format!("{v}%"),
                _ => args["position"]
                    .as_f64()
                    .unwrap_or(0.0)
                    .max(0.0)
                    .to_string(),
            }
        ))
        .arg(format!(
            "--alang={}",
            args["language"]
                .as_str()
                .filter(|v| *v != "original" && *v != "auto")
                .unwrap_or("")
        ))
        .arg(format!(
            "--slang={}",
            args["subtitleLanguage"].as_str().unwrap_or("en")
        ))
        .arg(format!(
            "--sub-visibility={}",
            if args["showSubtitles"].as_bool().unwrap_or(true) {
                "yes"
            } else {
                "no"
            }
        ))
        .arg(format!("--demuxer-cache-dir={}", player_path(&cache)))
        .arg(format!(
            "--cache-on-disk={}",
            if cache_bytes > 128_000_000 {
                "yes"
            } else {
                "no"
            }
        ))
        .arg("--demuxer-max-bytes=64MiB")
        .arg("--demuxer-cache-unlink-files=immediate")
        .arg(format!(
            "--script-opt=uosc-languages={}",
            extra["locale"].as_str().unwrap_or("en")
        ))
        .env("PRIMIO_PLAYER_CONFIG", player_path(&config));
    if extra["party"]["revision"].as_u64().unwrap_or(0) > 0 {
        command.arg("--pause=yes");
    }
    let child = match command.spawn() {
        Ok(child) => Arc::new(Mutex::new(child)),
        Err(e) => {
            let _ = std::fs::remove_dir_all(&logo_dir);
            return Err(format!("Could not open the player: {e}"));
        }
    };
    let logo_task_dir = logo_dir.clone();
    let logo_task = tauri::async_runtime::spawn(async move {
        let _ = prepare_logo(&logo_url, &logo_task_dir).await;
    });
    let (updates, receiver) = tokio::sync::mpsc::channel(2);
    *PLAYER.lock().map_err(|e| e.to_string())? = Some(ActivePlayer {
        updates,
        session: extra["mediaSession"].as_str().map(str::to_owned),
        child: child.clone(),
        download_id: args["downloadId"].as_str().map(str::to_owned),
    });
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut context = context;
        let mut position = args["position"].as_f64().unwrap_or(0.0);
        let mut duration = 0.0;
        let result = run(
            &app,
            PlayerConnection {
                name: &pipe_name,
                updates: receiver,
                url: &url,
                args: &args,
                generation,
                child: &child,
                episode_image_dir: &episode_image_dir,
            },
            &mut context,
            &mut position,
            &mut duration,
        )
        .await;
        if let Ok(mut child) = child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if generation == GENERATION.load(Ordering::SeqCst) {
            if result.is_err() || context["playbackReady"] != true {
                context["sourceFailed"] = json!(true);
            }
            // Keep the failure, position and session together, even across a focus restore.
            let recoverable = result.is_err() && context["sessionId"].is_string();
            if recoverable {
                context["sourceError"] = json!(true);
                if context["playbackReady"] != true {
                    duration = 0.0;
                }
            }
            // Preserve a pending episode request in the durable progress journal
            // when the webview is suspended until after mpv has closed.
            let request = context
                .as_object_mut()
                .and_then(|o| o.remove("episodeRequest"));
            publish(&app, &context, position, duration, true, request.as_ref());
            if let Err(e) = result {
                if !recoverable {
                    desktop::report_error(&app, e);
                }
            }
            if extra["deleteWatched"].as_bool() == Some(true)
                && duration > 0.0
                && position >= duration * 0.95
            {
                if let Err(error) = crate::desktop_downloads::remove_watched(&app, &context) {
                    desktop::report_error(&app, error);
                }
            }
        }
        logo_task.abort();
        let _ = logo_task.await;
        // Deleting a long playback's previews must not stall Tokio's worker.
        let _ = tokio::fs::remove_dir_all(logo_dir).await;
    });
    Ok(json!({}))
}

// Keep the same policy for older Windows scripts that send every previous
// episode. The active playhead occupies one slot, including any manual edit.
fn infer_previous(context: &mut Value, edits: &Value) {
    let Some(rows) = edits.as_array() else {
        return;
    };
    let mut changes = match context["watchedChanges"].take() {
        Value::Array(values) => values,
        _ => Vec::new(),
    };
    let current = context["videoId"].as_str();
    let mut known: HashSet<_> = changes
        .iter()
        .filter_map(|row| row["videoId"].as_str())
        .collect();
    let budget = 499usize.saturating_sub(known.iter().filter(|id| Some(**id) != current).count());
    let inferred: Vec<_> = rows
        .iter()
        .rev()
        .filter(|row| {
            row["watched"] == true
                && row["videoId"]
                    .as_str()
                    .is_some_and(|id| !id.is_empty() && Some(id) != current && known.insert(id))
        })
        .take(budget)
        .collect();
    let now = desktop::now();
    for edit in inferred.into_iter().rev() {
        let mut change = edit.clone();
        change["updatedAt"] = json!(now);
        changes.push(change);
    }
    context["watchedChanges"] = Value::Array(changes);
}

pub fn publish(
    app: &tauri::AppHandle,
    context: &Value,
    position: f64,
    duration: f64,
    closed: bool,
    request: Option<&Value>,
) {
    if closed {
        crate::stream_warmup::close(context["playbackSession"].as_str());
    }
    let mut event = json!({"context":context,"position":position,"duration":duration,"updatedAt":desktop::now(),"closed":closed});
    event["sourceFailed"] = json!(context["sourceFailed"].as_bool().unwrap_or(false));
    event["paused"] = json!(context["paused"].as_bool().unwrap_or(false));
    if event["context"]["watchedChanges"].is_array() {
        // Consumers read the top-level list. Move the copy already owned by
        // this snapshot so the durable journal and IPC serialize it only once.
        if let Some(changes) = event["context"]
            .as_object_mut()
            .and_then(|ctx| ctx.remove("watchedChanges"))
        {
            event["watchedChanges"] = changes;
        }
    }
    if let Some(request) = request {
        event["requestedVideoId"] = request["id"].clone();
        event["autoPlay"] = request["auto"].clone();
        event["actionId"] = json!(format!("windows-{}", desktop::now()));
    }
    if context["guest"] != true {
        let _ = desktop::write(app, "playerProgress", &event.to_string());
        crate::playback_sync::publish(app, &event);
    }
    let _ = app.emit("player-progress", event);
}

async fn send(
    pipe: &mut (impl tokio::io::AsyncWrite + Unpin),
    command: Value,
) -> Result<(), String> {
    pipe.write_all(format!("{}\n", json!({"command":command})).as_bytes())
        .await
        .map_err(|e| e.to_string())
}

struct PlayerConnection<'a> {
    updates: tokio::sync::mpsc::Receiver<Value>,
    name: &'a str,
    url: &'a str,
    args: &'a Value,
    generation: u64,
    child: &'a Arc<Mutex<Child>>,
    episode_image_dir: &'a std::path::Path,
}

async fn run(
    app: &tauri::AppHandle,
    connection: PlayerConnection<'_>,
    context: &mut Value,
    position: &mut f64,
    duration: &mut f64,
) -> Result<(), String> {
    let PlayerConnection {
        mut updates,
        name,
        url,
        args,
        generation,
        child,
        episode_image_dir,
    } = connection;
    let mut connected = None;
    for _ in 0..100 {
        if generation != GENERATION.load(Ordering::SeqCst) {
            return Ok(());
        }
        if let Ok(pipe) = ClientOptions::new().open(name) {
            connected = Some(pipe);
            break;
        }
        if child
            .lock()
            .map_err(|e| e.to_string())?
            .try_wait()
            .map_err(|e| e.to_string())?
            .is_some()
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let mut pipe = connected.ok_or("The video player could not start.")?;
    let headers: Vec<String> = args["headers"]
        .as_object()
        .into_iter()
        .flat_map(|map| map.iter())
        .map(|(k, v)| format!("{k}: {}", v.as_str().unwrap_or("")))
        .collect();
    send(
        &mut pipe,
        json!(["set_property", "http-header-fields", headers]),
    )
    .await?;
    for (id, prop) in [
        (1, "time-pos"),
        (2, "duration"),
        (3, "user-data/primio/request"),
        (4, "user-data/primio/track-preferences"),
        (5, "user-data/primio/watched"),
        (6, "paused-for-cache"),
        (7, "user-data/primio/episode-images"),
        (8, "user-data/primio/inferred-watched"),
        (9, "user-data/primio/display"),
        (10, "pause"),
        (11, "chapter-list"),
        (20, "speed"),
        (21, "user-data/primio/party-command"),
        (22, "eof-reached"),
        (23, "user-data/primio/window"),
        (24, "user-data/primio/search"),
        (25, "user-data/primio/supply"),
        (26, "user-data/primio/lesson-sid"),
        (27, "user-data/primio/lesson-word"),
        (28, "user-data/primio/listener"),
        (29, "current-tracks/audio/lang"),
        (30, "user-data/primio/cast"),
        (31, "user-data/primio/pick-sub"),
        (32, "container-fps"),
    ] {
        send(&mut pipe, json!(["observe_property", id, prop])).await?;
    }
    let options = decoded(&args["playerExtra"])?;
    let auto = options["syncCues"] == true;
    let mut alignment = crate::media_tools::Alignment::default();
    let mut dual = false;
    let mut tracks = Vec::new();
    let mut sid = 0;
    let mut rows = Vec::new();
    let mut chapter_duration = 0.;
    if auto {
        send(
            &mut pipe,
            json!(["set_property", "secondary-sub-visibility", false]),
        )
        .await?;
        for (id, name) in [
            "track-list",
            "sid",
            "sub-start",
            "secondary-sub-start",
            "user-data/primio/manual-delay",
        ]
        .iter()
        .enumerate()
        {
            send(&mut pipe, json!(["observe_property", id + 12, name])).await?;
        }
    }
    send(&mut pipe, json!(["loadfile", url])).await?;
    let (read, mut writer) = tokio::io::split(pipe);
    let mut lines = BufReader::new(read).lines();
    let mut timer = tokio::time::interval(Duration::from_secs(2));
    let mut last_sent = None;
    let mut last_heartbeat = std::time::Instant::now();
    let mut loaded = false;
    let opened_at = std::time::Instant::now();
    let mut last_advance = opened_at;
    let mut buffering = false;
    let extra = decoded(&args["playerExtra"])?;
    let mut party = crate::party::Party::new(&extra, context);
    let mut at_end = false;
    let mut party_timer = tokio::time::interval(Duration::from_millis(240));
    let mut remote_timer = tokio::time::interval_at(
        tokio::time::Instant::now() + Duration::from_millis(1200),
        Duration::from_millis(1200),
    );
    remote_timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut command_polls = tokio::task::JoinSet::new();
    let poll_context = json!({
        "accountId":context["accountId"],"profileId":context["profileId"],
        "playbackSession":context["playbackSession"]
    });
    let remote_enabled = poll_context["playbackSession"].is_string()
        && poll_context["accountId"]
            .as_str()
            .is_some_and(|id| !id.is_empty() && id != "local");
    context["paused"] = json!(false);
    let mut paused = false;
    let mut speed = 1.0;
    let mut listener = String::new();
    let mut audio_language = String::new();
    let mut transit = 0_u64;
    let mut image_jobs = tokio::task::JoinSet::new();
    let image_limit = Arc::new(tokio::sync::Semaphore::new(2));
    let mut requested_images = HashSet::new();
    let mut updates_open = true;
    let can_cast = crate::windows_cast::allowed(args, &extra, url);
    let mut receivers: Vec<oxicast::DeviceInfo> = vec![];
    let mut cast_discovery = tokio::task::JoinSet::<Vec<oxicast::DeviceInfo>>::new();
    let mut cast_load = tokio::task::JoinSet::<Option<crate::windows_cast::Session>>::new();
    let mut frame_rate = None;
    let mut picker = tokio::task::JoinSet::new();
    let mut known_subtitles: HashSet<String> = args["subtitles"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| s["url"].as_str().map(str::to_owned))
        .collect();
    loop {
        while image_jobs.try_join_next().is_some() {}
        tokio::select! {
            result=picker.join_next(), if !picker.is_empty()=>{
                if let Some(Ok(Some(path)))=result {
                    send(&mut writer,json!(["script-message-to","primio","local-sub"])).await?;
                    send(&mut writer,json!(["sub-add",path,"select","Fichier local"])).await?;
                    send(&mut writer,json!(["set_property","sub-visibility",true])).await?;
                }
            },
            list=cast_discovery.join_next(), if !cast_discovery.is_empty()=>{
                receivers=list.and_then(Result::ok).unwrap_or_default();
                let devices:Vec<_>=receivers.iter().map(|d|json!({"name":d.name,"ip":d.ip})).collect();
                send(&mut writer,json!(["script-message","primio-cast-devices",json!(devices).to_string()])).await?;
            },
            result=cast_load.join_next(), if !cast_load.is_empty()=>{
                if generation!=GENERATION.load(Ordering::SeqCst){break}
                if let Some(Ok(Some(session)))=result {
                    context["castConnected"]=json!(crate::windows_cast::attach(session).await);
                    break;
                }
                send(&mut writer,json!(["script-message","primio-cast-error"])).await?;
            },
            update=updates.recv(), if loaded && updates_open =>{
                let Some(patch) = update else { updates_open = false; continue };
                for sub in patch["subtitles"].as_array().into_iter().flatten() {
                    if let Some(url) = sub["url"].as_str() {
                        if known_subtitles.insert(url.to_owned()) {
                            let lang = sub["lang"].as_str().unwrap_or("");
                            send(&mut writer, json!(["sub-add",url,"auto",lang,lang])).await?;
                        }
                    }
                }
                if let Some(segments) = patch["skipSegments"].as_array() {
                    send(&mut writer, json!(["script-message","primio-segments",json!(segments).to_string()])).await?;
                }
            },
            result=lines.next_line()=>{
                let Some(line)=result.map_err(|e|e.to_string())? else {break};
                let Ok(event)=serde_json::from_str::<Value>(&line) else {continue};
                if !rows.is_empty() && *duration>0. && (chapter_duration-*duration).abs()>0.5 {
                    chapter_duration = *duration;
                    let segments=crate::media_tools::chapters(&rows,*duration,&options);
                    context["chapterOutro"] = segments.iter().find(|s| s["kind"] == "outro")
                        .map_or(Value::Null, |s| s["start"].clone());
                    send(&mut writer,json!(["script-message","primio-chapters",json!(segments).to_string()])).await?;
                }
                match event["event"].as_str().unwrap_or("") {
                    "property-change"=>match event["name"].as_str().unwrap_or("") {
                        "chapter-list"=>{rows=event["data"].as_array().cloned().unwrap_or_default(); chapter_duration=0.;context["chapterOutro"]=Value::Null;},
                        "user-data/primio/listener"=>listener=event["data"].as_str().unwrap_or("").to_owned(),
                        "current-tracks/audio/lang"=>audio_language=event["data"].as_str().unwrap_or("").to_owned(),
                        "user-data/primio/lesson-word" if extra["canLearn"]==true && event["data"].is_object()=>{
                            if let Some(word)=event["data"]["word"].as_str().filter(|w| !w.is_empty() && w.len()<=256){
                                let _=app.emit("primio-lesson",json!({"word":word,"translate":event["data"]["translate"]==true,
                                    "profileId":context["profileId"],"accountId":context["accountId"]}));
                            }
                        },
                        "user-data/primio/lesson-sid" if event["data"].is_number()=>{
                            let index=event["data"].as_i64().unwrap_or(0);
                            dual=index>0;
                            alignment=crate::media_tools::Alignment::default();
                            let mute=if !dual && auto{alignment.select(sid,&tracks).reference.unwrap_or(0)}else{0};
                            send(&mut writer,json!(["set_property","secondary-sub-visibility",dual])).await?;
                            send(&mut writer,json!(["set_property","secondary-sid",if dual{json!(index)}else if mute>0{json!(mute)}else{json!("no")}])).await?;
                        },
                        "track-list"|"sid" if auto=>{
                            if event["name"]=="sid" {sid=event["data"].as_i64().unwrap_or(0)}
                            else {tracks=event["data"].as_array().cloned().unwrap_or_default()}
                            if dual{continue}
                            let change=alignment.select(sid,&tracks);
                            if let Some(id)=change.reference{
                                send(&mut writer,json!(["set_property","secondary-sid",if id>0 {json!(id)}else{json!("no")}])).await?;
                            }
                            if let Some(delay)=change.delay{send(&mut writer,json!(["set_property","sub-delay",delay])).await?;}
                        },
                        "user-data/primio/manual-delay" if event["data"].is_number()=>alignment.manual(),
                        "sub-start"|"secondary-sub-start" if auto&&!dual=>{
                            let time=event["data"].as_f64();
                            let primary=event["name"]=="sub-start";
                            if let Some(delay)=alignment.sample(if primary{time}else{None},if primary{None}else{time}){
                                send(&mut writer,json!(["set_property","sub-delay",delay])).await?;
                            }
                        },
                        "user-data/primio/party-command"=>if let Some(p) = party.as_mut() { p.command(&event["data"]); },
                        "user-data/primio/cast" if can_cast && generation==GENERATION.load(Ordering::SeqCst) && cast_load.is_empty() && cast_discovery.is_empty()=> {
                            match event["data"]["action"].as_str(){
                                Some("discover")=>{
                                    receivers.clear();
                                    cast_discovery.spawn(crate::windows_cast::discover());
                                }
                                Some("load")=>{
                                    let device=event["data"]["index"].as_u64().and_then(|i|i.checked_sub(1)).and_then(|i|receivers.get(i as usize));
                                    if let Some(device)=device.filter(|_|context["playbackReady"]==true) {
                                        let title=args["title"].as_str().unwrap_or("Primio").to_owned();
                                        cast_load.spawn(crate::windows_cast::start(device.clone(),url.to_owned(),title,*position));
                                    }else{
                                        send(&mut writer,json!(["script-message","primio-cast-error"])).await?;
                                    }
                                }
                                _=>{}
                            }
                        },
                        "user-data/primio/window" if event["data"].is_object() && generation==GENERATION.load(Ordering::SeqCst)=>pip_region(child,&event["data"]),
                        "user-data/primio/search" if event["data"].is_number() && generation==GENERATION.load(Ordering::SeqCst)=>{
                            if let Some(window)=app.get_webview_window("main"){let _=window.unminimize();let _=window.set_focus();let _=window.emit("player-search",());}
                        },
                        "container-fps" if options["trackPolicy"]["rate"]==true && frame_rate.is_none()=>{
                            let screen=DISPLAY.lock().ok().and_then(|d| d.clone()).or_else(||app.get_webview_window("main").and_then(|w|w.current_monitor().ok().flatten()).and_then(|m|m.name().cloned()));
                            if let (Some(fps),Some(name))=(event["data"].as_f64(),screen){
                                frame_rate=crate::desktop_media::FrameRate::adapt(&name,fps);
                            }
                        },
                        "user-data/primio/pick-sub" if event["data"].is_number() && picker.is_empty()=>{
                            picker.spawn_blocking(crate::desktop_media::pick_subtitle);
                        },
                        "eof-reached"=>at_end=event["data"]==true,
                        "user-data/primio/display"=>if let Some(name)=event["data"].as_str() {
                            if app.available_monitors().unwrap_or_default().iter().any(|monitor| monitor.name().is_some_and(|current| current == name)) {
                                if let Ok(mut saved)=DISPLAY.lock() {*saved=Some(name.to_owned());}
                            }
                        },
                        "time-pos"=>if let Some(v)=event["data"].as_f64(){if v != *position {last_advance=std::time::Instant::now();} *position=v},
                        "duration"=>if let Some(v)=event["data"].as_f64(){*duration=v},
                        "user-data/primio/request"=>if event["data"]["id"].as_str().is_some(){if event["data"]["completed"]==true && *duration>0.0 {*position = *duration;}context["sleepSession"]=event["data"]["sleep"].clone();context["episodeRequest"]=event["data"].clone();break},
                        "user-data/primio/track-preferences"=>if event["data"].is_object(){context["trackPreferences"]=event["data"].clone();publish(app,context,*position,*duration,false,None);},
                        "user-data/primio/watched"=>if event["data"]["videoId"].is_string() && event["data"]["watched"].is_boolean() {
                            let mut change=event["data"].clone();change["updatedAt"]=json!(desktop::now());
                            if change["videoId"] == context["videoId"] {change["position"]=json!(*position);change["duration"]=json!(*duration);}
                            let mut changes=context["watchedChanges"].as_array().cloned().unwrap_or_default();
                            changes.retain(|item| item["videoId"] != change["videoId"]);changes.push(change);
                            context["watchedChanges"]=json!(changes);publish(app,context,*position,*duration,false,None);
                        },
                        "speed"=>speed=event["data"].as_f64().unwrap_or(1.0),
                        "pause"=>{ paused=event["data"].as_bool().unwrap_or(false); context["paused"]=json!(paused); if paused && *duration > 0.0 && context["playbackReady"] == true && last_sent != Some(*position) {
                            publish(app,context,*position,*duration,false,None);
                            last_sent = Some(*position);
                        }},
                        "user-data/primio/supply"=>context["depleting"]=json!(event["data"]["risk"]==true),
                        "paused-for-cache"=>{
                            buffering=event["data"].as_bool().unwrap_or(false);
                            if buffering&&loaded&&opened_at.elapsed()>Duration::from_secs(8){
                                context["stalled"]=json!(true);
                            }
                            last_advance=std::time::Instant::now();
                        },
                        "user-data/primio/episode-images"=>{
                            let w=event["data"]["width"].as_u64().unwrap_or(0);
                            let h=event["data"]["height"].as_u64().unwrap_or(0);
                            if (1..=512).contains(&w) && (1..=512).contains(&h) {
                                for index in event["data"]["indices"].as_array().into_iter().flatten().take(12).filter_map(Value::as_u64) {
                                    let Some(episode)=extra["episodes"].as_array().and_then(|eps|eps.get(index as usize)) else {continue};
                                    let thumbnail=episode["thumbnail"].as_str().unwrap_or("").to_owned();
                                    let fallback=episode["fallbackThumbnail"].as_str().unwrap_or("").to_owned();
                                    if thumbnail.is_empty() && fallback.is_empty() {continue}
                                    if requested_images.len()>=2048 || !requested_images.insert((index,w,h)) {continue}
                                    let directory=episode_image_dir.to_owned();let limit=image_limit.clone();
                                    image_jobs.spawn(async move {
                                        let Ok(_permit)=limit.acquire_owned().await else {return};
                                        if !thumbnail.is_empty() && prepare_episode_image(&thumbnail,&directory,index,w as u32,h as u32).await.is_ok() {return}
                                        if !fallback.is_empty() && fallback!=thumbnail {
                                            let _=prepare_episode_image(&fallback,&directory,index,w as u32,h as u32).await;
                                        }
                                    });
                                }
                            }
                        },
                        "user-data/primio/inferred-watched"=>{
                            infer_previous(context,&event["data"]);
                            publish(app,context,*position,*duration,false,None);
                        },
                        _=>{}
                    },
                    "file-loaded"=>{loaded=true;for sub in args["subtitles"].as_array().into_iter().flatten(){if let Some(url)=sub["url"].as_str(){send(&mut writer,json!(["sub-add",url,"auto",sub["lang"].as_str().unwrap_or(""),sub["lang"].as_str().unwrap_or("")])).await?;}}},
                    "playback-restart"=>{context["playbackReady"]=json!(true);last_advance=std::time::Instant::now();},
                    "end-file"=>{if event["reason"]=="error" {return Err("This source could not be played. Please choose another source.".into())}
                        if event["reason"]=="eof" && *duration>0.0 {
                            if context["sessionId"].is_string() && crate::playback_sync::interrupted(*position, *duration) {
                                return Err("Stream interrupted".into());
                            }
                            *position = *duration;
                        }
                        if loaded {break}},
                    "shutdown"=>break,
                    _=>{}
                }
            },
            _=party_timer.tick(), if party.is_some() && loaded =>{
                if at_end && *duration > 0. {
                    if crate::playback_sync::interrupted(*position, *duration) {
                        return Err("Stream interrupted".into());
                    }
                    *position = *duration;
                    if !party.as_mut().is_some_and(|p| p.hold_end()) { break; }
                }
                let state = crate::party::State { position:*position, paused:paused || buffering, speed };
                if let Some(change)=party.as_mut().and_then(|p|p.tick(app,state)){
                    if let Some(value)=change.seek{send(&mut writer,json!(["seek",value,"absolute+exact"])).await?;}
                    if let Some(value)=change.speed{send(&mut writer,json!(["set_property","speed",value])).await?;}
                    if let Some(value)=change.pause{send(&mut writer,json!(["set_property","pause",value])).await?;}
                }
                if let Some(id) = party.as_mut().and_then(|p|p.take_transition()) {
                    context["episodeRequest"]=json!({"id":id,"auto":true});
                    break;
                }
                if let Some(view) = party.as_mut().and_then(|p|p.take_view()) {
                    send(&mut writer,json!(["script-message","primio-party",view.to_string()])).await?;
                }
            },
            _=remote_timer.tick(), if remote_enabled && context["playbackReady"] == true && command_polls.is_empty() =>{
                if generation != GENERATION.load(Ordering::SeqCst) { break; }
                let app=app.clone();
                let mut poll_context=poll_context.clone();
                if let Some(source)=context["sourceId"].as_str(){
                    poll_context["clock"]=json!({"position":*position,"speed":speed,"paused":paused||buffering,"listener":listener,
                        "transit":transit,"language":audio_language,"source":source});
                }
                // Only one poll may consume commands. Keep reading the player
                // pipe (especially close/episode) during a slow response.
                command_polls.spawn(async move {
                    let before=std::time::Instant::now();
                    let batch=tokio::time::timeout(
                        Duration::from_millis(900),
                        crate::playback_sync::poll_remote_commands(&app, &poll_context),
                    ).await.unwrap_or_default();
                    (batch,before.elapsed().as_millis() as u64/2)
                });
            },
            result=command_polls.join_next(), if !command_polls.is_empty() =>{
                if generation != GENERATION.load(Ordering::SeqCst) { break; }
                let Some(Ok((commands,ms)))=result else {continue};
                transit=ms.min(350);
                let mut stop = false;
                for command in commands {
                    match command["type"].as_str().unwrap_or("") {
                        "pause" => send(&mut writer, json!(["set_property", "pause", true])).await?,
                        "private_listening"=>send(&mut writer,json!(["script-message","primio-listener",command["mode"],command["id"]])).await?,
                        "toggle_pause" => send(&mut writer, json!(["cycle", "pause"])).await?,
                        "seek" => if let Some(delta) = command["delta"].as_f64() {
                            send(&mut writer, json!(["seek", delta.clamp(-600.0, 600.0), "relative"])).await?;
                        },
                        "volume" => if let Some(delta) = command["delta"].as_f64() {
                            send(&mut writer, json!(["add", "volume", delta.clamp(-100.0, 100.0)])).await?;
                        },
                        "mute" => send(&mut writer, json!(["cycle", "mute"])).await?,
                        "next" => if let Some(next_id) = extra["nextVideoId"].as_str().filter(|id| !id.is_empty()) {
                            if party.as_mut().is_some_and(crate::party::Party::request_remote_next) {
                                continue;
                            }
                            context["episodeRequest"] = json!({"id": next_id, "auto": true});
                            stop = true;
                        },
                        "close" => {
                            let _ = send(&mut writer, json!(["quit"])).await;
                            stop = true;
                        },
                        _ => {}
                    }
                    if stop { break; }
                }
                if stop { break; }
            },
            _=timer.tick()=>{
                if generation!=GENERATION.load(Ordering::SeqCst){break}
                if child.lock().map_err(|e|e.to_string())?.try_wait().map_err(|e|e.to_string())?.is_some(){break}
                if (context["playbackReady"] != true && opened_at.elapsed()>Duration::from_secs(45)) || (buffering && last_advance.elapsed()>Duration::from_secs(60)) {
                    return Err("This source is not responding. Please choose another source.".into());
                }
                if *duration>0.0 && context["playbackReady"] == true && (last_sent != Some(*position) || last_heartbeat.elapsed() >= Duration::from_secs(10)) {
                    publish(app,context,*position,*duration,false,None);
                    last_sent = Some(*position);
                    last_heartbeat = std::time::Instant::now();
                }
            }
        }
    }
    image_jobs.abort_all();
    while image_jobs.join_next().await.is_some() {}
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    // Run explicitly on a Windows desktop with the packaged player prepared.
    #[test]
    #[ignore = "opens a private mpv test window"]
    fn native_pip_clips_only_the_owned_player_and_restores_the_rectangle() {
        use windows_sys::Win32::{
            Graphics::Gdi::{CreateRectRgn, DeleteObject, GetWindowRgn, PtInRegion},
            UI::WindowsAndMessaging::FindWindowW,
        };
        struct Window(Arc<Mutex<Child>>);
        impl Drop for Window {
            fn drop(&mut self) {
                let mut proc = self.0.lock().unwrap();
                let _ = proc.kill();
                let _ = proc.wait();
            }
        }
        let title = format!("Primio QA PiP {}", uuid::Uuid::new_v4());
        let child = Window(Arc::new(Mutex::new(
            Command::new("resources/windows/mpv/primio-player.exe")
                .args([
                    "--no-config",
                    "--idle=yes",
                    "--force-window=immediate",
                    "--no-border",
                    "--no-audio",
                    "--no-terminal",
                    "--geometry=520x300",
                ])
                .arg(format!("--title={title}"))
                .spawn()
                .unwrap(),
        )));
        let name: Vec<_> = title.encode_utf16().chain([0]).collect();
        let mut hwnd = std::ptr::null_mut();
        for _ in 0..100 {
            hwnd = unsafe { FindWindowW(std::ptr::null(), name.as_ptr()) };
            if !hwnd.is_null() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(!hwnd.is_null());
        std::thread::sleep(Duration::from_millis(180));
        pip_region(&child.0, &json!({"pip":true, "hwnd":hwnd as usize}));
        let (kind, corner, middle, reset);
        // SAFETY: the snapshot region belongs to the test and is never assigned
        // to the window. We release it before assertions can unwind the test.
        unsafe {
            let r = CreateRectRgn(0, 0, 1, 1);
            assert!(!r.is_null());
            kind = GetWindowRgn(hwnd, r);
            corner = PtInRegion(r, 0, 0);
            middle = PtInRegion(r, 160, 90);
            pip_region(&child.0, &json!({"pip":false,"hwnd":hwnd as usize}));
            reset = GetWindowRgn(hwnd, r);
            DeleteObject(r);
        }
        assert_ne!(kind, 0);
        assert_eq!(corner, 0);
        assert_ne!(middle, 0);
        assert_eq!(reset, 0);
    }
    #[test]
    fn large_inference_reserves_manual_choices_and_nearest_previous_episodes() {
        let mut context = json!({"videoId":"e504","watchedChanges":[
            {"videoId":"e0","watched":false},
            {"videoId":"e501","watched":false},
            {"videoId":"e504","watched":false}
        ]});
        let mut previous: Vec<_> = (0..=504)
            .map(|i| json!({"videoId":format!("e{i}"),"watched":true}))
            .collect();
        previous.push(json!({"videoId":"e503","watched":true}));
        previous.push(json!({"videoId":"","watched":true}));
        let rows = Value::Array(previous);
        infer_previous(&mut context, &rows);
        let changes = context["watchedChanges"].as_array().unwrap();
        assert_eq!(changes.len(), 500);
        assert!(changes[..3].iter().all(|edit| edit["watched"] == false));
        assert_eq!(changes[3]["videoId"], "e6");
        assert_eq!(changes[499]["videoId"], "e503");
        assert_eq!(
            changes
                .iter()
                .map(|edit| edit["videoId"].as_str().unwrap())
                .collect::<HashSet<_>>()
                .len(),
            500
        );
        let preserved = context.clone();
        infer_previous(&mut context, &rows);
        assert_eq!(context, preserved);
    }
    #[test]
    fn player_options_reject_invalid_shapes_without_panicking() {
        assert_eq!(decoded(&Value::Null).unwrap(), json!({}));
        assert_eq!(
            decoded(&json!("{\"locale\":\"en\"}")).unwrap(),
            json!({"locale":"en"})
        );
        for invalid in [
            json!([]),
            json!(true),
            json!(42),
            json!("[]"),
            json!("null"),
            json!("true"),
            json!("42"),
            json!("\"options\""),
            json!("malformed"),
        ] {
            assert!(decoded(&invalid).is_err());
        }
    }
}
