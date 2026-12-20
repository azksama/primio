//! Discord desktop IPC. No user token or bot token is used.
use serde_json::{json, Value};
use std::time::Duration;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::windows::named_pipe::{ClientOptions, NamedPipeClient},
    sync::{oneshot, Mutex},
    time::timeout,
};
use uuid::Uuid;

static ACTIVE: Mutex<Option<oneshot::Sender<()>>> = Mutex::const_new(None);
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
async fn connect(id: &str, title: Option<String>) -> Result<NamedPipeClient> {
    let mut pipe = (0..10)
        .find_map(|i| {
            ClientOptions::new()
                .open(format!(r"\\.\pipe\discord-ipc-{i}"))
                .ok()
        })
        .ok_or(())?;
    packet(&mut pipe, 0, &json!({"v":1,"client_id":id})).await?;
    if next(&mut pipe).await?["evt"] != "READY" {
        return Err(());
    }
    let request = payload(activity(title));
    packet(&mut pipe, 1, &request).await?;
    while next(&mut pipe).await?["nonce"] != request["nonce"] {}
    Ok(pipe)
}

#[tauri::command]
pub async fn discord_presence(client_id: Option<String>, title: Option<String>) -> bool {
    let mut current = ACTIVE.lock().await;
    if let Some(done) = current.take() {
        let _ = done.send(());
    }
    let Some(id) = client_id else { return true };
    if !(17..=20).contains(&id.len())
        || !id.bytes().all(|c| c.is_ascii_digit())
        || id.parse::<u64>().is_err()
    {
        return false;
    }
    let Ok(Ok(mut pipe)) = timeout(Duration::from_secs(5), connect(&id, title)).await else {
        return false;
    };
    let (end, mut cancel) = oneshot::channel::<()>();
    *current = Some(end);
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                _=&mut cancel=>{
                    let _=timeout(Duration::from_secs(1),packet(&mut pipe,1,&payload(Value::Null))).await;
                    break
                }
                event=next(&mut pipe)=>if event.is_err(){break}
            }
        }
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_activity_has_no_content_or_stream() {
        assert_eq!(activity(None), json!({"type":3,"details":"Primio"}));
        assert_eq!(activity(Some("https://example.org".into())), activity(None));
        assert_eq!(
            activity(Some("Series · S2 E4".into()))["details"],
            "Series · S2 E4"
        );
        assert!(payload(Value::Null)["args"]["activity"].is_null());
    }
}
