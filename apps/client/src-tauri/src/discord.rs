//! Discord desktop IPC. No user token or bot token is used.
use serde_json::{json, Value};
use std::time::Duration;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::windows::named_pipe::{ClientOptions, NamedPipeClient},
    sync::{oneshot, Mutex},
    time::{sleep, timeout},
};
use uuid::Uuid;

struct Presence {
    stop: oneshot::Sender<()>,
    task: tauri::async_runtime::JoinHandle<()>,
}
static ACTIVE: Mutex<Option<Presence>> = Mutex::const_new(None);
type Result<T> = std::result::Result<T, ()>;

fn activity(title: Option<String>) -> Value {
    let details = title
        .as_deref()
        .map(str::trim)
        .filter(|s| s.chars().count() > 1 && !s.contains("://"))
        .unwrap_or("Primio")
        .chars()
        .filter(|c| !c.is_control())
        .take(120)
        .collect::<String>();
    json!({"type":3,"details":details})
}
fn with_invite(mut activity: Value, invite: Option<&str>) -> Value {
    if let Some(code) = invite.filter(|code| {
        code.len() == 16
            && code
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    }) {
        activity["buttons"] = json!([{"label":"Rejoindre sur Primio", "url":format!("https://primio.azks.fr/watch#{code}")}]);
    }
    activity
}
fn payload(value: Value) -> Value {
    json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":value},"nonce":Uuid::new_v4().to_string()})
}
async fn packet(pipe: &mut NamedPipeClient, code: u32, value: &Value) -> Result<()> {
    let data = serde_json::to_vec(value).map_err(|_| ())?;
    let mut buffer = Vec::with_capacity(data.len() + 8);
    buffer.extend(code.to_le_bytes());
    buffer.extend((data.len() as u32).to_le_bytes());
    buffer.extend(data);
    pipe.write_all(&buffer).await.map_err(|_| ())
}
async fn next(pipe: &mut NamedPipeClient) -> Result<Value> {
    loop {
        let code = pipe.read_u32_le().await.map_err(|_| ())?;
        let size = pipe.read_u32_le().await.map_err(|_| ())?;
        if size > 65536 {
            return Err(());
        }
        let mut bytes = vec![0; size as usize];
        pipe.read_exact(&mut bytes).await.map_err(|_| ())?;
        let event: Value = serde_json::from_slice(&bytes).map_err(|_| ())?;
        match code {
            1 if event["evt"] != "ERROR" => return Ok(event),
            3 => packet(pipe, 4, &event).await?,
            4 => {}
            _ => return Err(()),
        }
    }
}
fn open_discord() -> Option<NamedPipeClient> {
    (0..10).find_map(|i| {
        ClientOptions::new()
            .open(format!(r"\\.\pipe\discord-ipc-{i}"))
            .ok()
    })
}

async fn publish(pipe: &mut NamedPipeClient, activity: &Value, application_id: &str) -> Result<()> {
    packet(pipe, 0, &json!({"v":1,"client_id":application_id})).await?;
    if next(pipe).await?["evt"] != "READY" {
        return Err(());
    }
    set_activity(pipe, activity.clone()).await
}

async fn set_activity(pipe: &mut NamedPipeClient, activity: Value) -> Result<()> {
    let request = payload(activity);
    packet(pipe, 1, &request).await?;
    while next(pipe).await?["nonce"] != request["nonce"] {}
    Ok(())
}

// Keep a single connection for the current playback. Discord can start late
// or restart. Stopping must interrupt both the handshake and the retry delay.
async fn maintain(
    open: impl Fn() -> Option<NamedPipeClient>,
    activity: Value,
    application_id: String,
    mut stop: oneshot::Receiver<()>,
    retry: Duration,
) {
    loop {
        if let Some(mut pipe) = open() {
            let started = tokio::select! {
                biased;
                _ = &mut stop => return,
                result = timeout(Duration::from_secs(5), publish(&mut pipe, &activity, &application_id)) => result,
            };
            if let Ok(Ok(())) = started {
                loop {
                    tokio::select! {
                        biased;
                        _ = &mut stop => {
                            let _ = timeout(Duration::from_secs(1), set_activity(&mut pipe, Value::Null)).await;
                            return;
                        }
                        event = next(&mut pipe) => if event.is_err() { break }
                    }
                }
            }
        }
        tokio::select! {
            biased;
            _ = &mut stop => return,
            _ = sleep(retry) => {}
        }
    }
}

#[tauri::command]
pub async fn discord_presence(
    enabled: bool,
    title: Option<String>,
    invite: Option<String>,
    application_id: Option<String>,
) {
    let mut current = ACTIVE.lock().await;
    if let Some(previous) = current.take() {
        let _ = previous.stop.send(());
        // Clear the previous activity before another profile can publish.
        let _ = previous.task.await;
    }
    if enabled {
        let Some(id) = application_id.filter(|id| {
            (17..=20).contains(&id.len())
                && id.bytes().all(|c| c.is_ascii_digit())
                && id.parse::<u64>().is_ok()
        }) else {
            return;
        };
        let (stop, cancel) = oneshot::channel();
        let task = tauri::async_runtime::spawn(maintain(
            open_discord,
            with_invite(activity(title), invite.as_deref()),
            id,
            cancel,
            Duration::from_secs(10),
        ));
        *current = Some(Presence { stop, task });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};

    async fn receive(server: &mut NamedPipeServer, code: u32) -> Value {
        assert_eq!(server.read_u32_le().await.unwrap(), code);
        let mut bytes = vec![0; server.read_u32_le().await.unwrap() as usize];
        server.read_exact(&mut bytes).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    async fn reply(server: &mut NamedPipeServer, code: u32, data: Value) {
        let bytes = serde_json::to_vec(&data).unwrap();
        server.write_u32_le(code).await.unwrap();
        server.write_u32_le(bytes.len() as u32).await.unwrap();
        server.write_all(&bytes).await.unwrap();
    }

    #[tokio::test]
    async fn late_start_restart_and_clear_use_only_the_primio_application() {
        // Use an isolated pipe, never the Discord session on this computer.
        let name = format!(r"\\.\pipe\primio-test-{}", Uuid::new_v4());
        let mut server = ServerOptions::new().create(&name).unwrap();
        let attempts = AtomicUsize::new(0);
        let open = || {
            if attempts.fetch_add(1, Ordering::SeqCst) == 0 {
                return None;
            }
            ClientOptions::new().open(&name).ok()
        };
        let (stop, cancel) = oneshot::channel();
        let peer = async {
            for pass in 0..2 {
                server.connect().await.unwrap();
                assert_eq!(
                    receive(&mut server, 0).await,
                    json!({"v":1, "client_id":"1584535422359568416"})
                );
                reply(&mut server, 1, json!({"evt":"READY"})).await;
                let request = receive(&mut server, 1).await;
                assert_eq!(request["cmd"], "SET_ACTIVITY");
                assert_eq!(request["args"]["activity"], activity(None));
                reply(&mut server, 1, json!({"nonce":request["nonce"]})).await;
                reply(&mut server, 3, json!({"ping":pass})).await;
                assert_eq!(receive(&mut server, 4).await["ping"], pass);
                if pass == 0 {
                    server = ServerOptions::new().create(&name).unwrap();
                }
            }
            stop.send(()).unwrap();
            let clear = receive(&mut server, 1).await;
            assert_eq!(clear["cmd"], "SET_ACTIVITY");
            assert_eq!(clear["args"]["activity"], Value::Null);
            reply(&mut server, 1, json!({"nonce":clear["nonce"]})).await;
        };
        timeout(Duration::from_secs(5), async {
            tokio::join!(
                maintain(
                    open,
                    activity(None),
                    "1584535422359568416".into(),
                    cancel,
                    Duration::from_millis(10)
                ),
                peer
            );
        })
        .await
        .unwrap();
        assert!(attempts.load(Ordering::SeqCst) >= 3);
    }

    #[tokio::test]
    async fn stopping_while_offline_cancels_the_retry() {
        let (stop, cancel) = oneshot::channel();
        let attempts = AtomicUsize::new(0);
        let open = || {
            attempts.fetch_add(1, Ordering::SeqCst);
            None
        };
        timeout(Duration::from_secs(1), async {
            tokio::join!(
                maintain(
                    open,
                    activity(None),
                    "1584535422359568416".into(),
                    cancel,
                    Duration::from_secs(10)
                ),
                async { stop.send(()).unwrap() }
            );
        })
        .await
        .unwrap();
        assert!(attempts.load(Ordering::SeqCst) <= 1);
    }

    #[test]
    fn private_activity_has_no_content_or_stream() {
        assert!(with_invite(activity(None), None)["buttons"].is_null());
        assert!(with_invite(activity(None), Some("bad/link"))["buttons"].is_null());
        let party = with_invite(activity(None), Some("test_session_123"));
        assert_eq!(
            party["buttons"][0]["url"],
            "https://primio.azks.fr/watch#test_session_123"
        );
        assert_eq!(party["details"], "Primio");
        assert_eq!(activity(None), json!({"type":3,"details":"Primio"}));
        assert_eq!(activity(Some("https://example.org".into())), activity(None));
        assert_eq!(
            activity(Some("Series · S2 E4".into()))["details"],
            "Series · S2 E4"
        );
        assert!(payload(Value::Null)["args"]["activity"].is_null());
    }
}
