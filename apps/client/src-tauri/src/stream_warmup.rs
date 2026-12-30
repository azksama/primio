//! Only direct, public, unmetered HTTPS files without credentials are eligible.
//! Keep one short-lived prefix. The actual play request must match profile,
//! episode and URL exactly. Never serialize media bytes to the webview or disk.
use crate::network;
use reqwest::{header, Client, StatusCode};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{oneshot, Semaphore};
use url::Url;

const PREFIX: usize = 1024 * 1024;
// Match nextEpisodeTtl in playback-preparation.ts. Keep only one prefix.
const WARM_TTL: Duration = Duration::from_secs(5 * 60);
static PROBES: Semaphore = Semaphore::const_new(2);
static WARMING: Semaphore = Semaphore::const_new(1);
static NEXT: Mutex<Option<Prepared>> = Mutex::new(None);
static SERVING: Mutex<Option<(String, oneshot::Sender<()>)>> = Mutex::new(None);

pub fn close(session: Option<&str>) {
    if let (Some(id), Ok(mut slot)) = (session, SERVING.lock()) {
        if slot.as_ref().is_some_and(|(active, _)| active == id) {
            slot.take();
        }
    }
}

fn eligible(raw: &str) -> Option<Url> {
    let url = network::validate_media(raw).ok()?;
    if raw.len() > 2048
        || url.scheme() != "https"
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !matches!(
            url.path().rsplit('.').next()?.to_ascii_lowercase().as_str(),
            "mp4" | "m4v" | "mkv" | "mov" | "avi" | "webm"
        )
    {
        return None;
    }
    Some(url)
}

#[tauri::command]
pub async fn probe_stream(url: String) -> Value {
    let Some(url) = eligible(&url) else {
        return Value::Null;
    };
    let Ok(_permit) = PROBES.try_acquire() else {
        return Value::Null;
    };
    let at = Instant::now();
    let result = tokio::time::timeout(Duration::from_millis(2800), async {
        let client = network::client_for(&url).await.ok()?;
        client.head(url).send().await.ok().map(|r| r.status())
    })
    .await;
    let ms = at.elapsed().as_millis();
    let status = match result {
        Ok(Some(code)) if code.is_success() => {
            if ms >= 1400 {
                "slow"
            } else {
                "ready"
            }
        }
        Ok(Some(code))
            if code.is_server_error() || matches!(code.as_u16(), 404 | 408 | 410 | 429) =>
        {
            "failed"
        }
        Err(_) => "slow",
        _ => "unknown", // A server refusing HEAD may still support a normal stream.
    };
    json!({"status":status,"ms":ms})
}

struct Prepared {
    key: String,
    url: Url,
    client: Client,
    data: Vec<u8>,
    etag: header::HeaderValue,
    total: u64,
    created: Instant,
}

fn content_range(text: &str) -> Option<(u64, u64, u64)> {
    let (a, t) = text.strip_prefix("bytes ")?.split_once('/')?;
    let (first, last) = a.split_once('-')?;
    let (first, last, total) = (first.parse().ok()?, last.parse().ok()?, t.parse().ok()?);
    (first <= last && last < total).then_some((first, last, total))
}

async fn prepare(url: Url, key: String) -> Option<Prepared> {
    let client = network::media_client_for(&url).await.ok()?;
    let response = client
        .get(url.clone())
        .header(header::RANGE, format!("bytes=0-{}", PREFIX - 1))
        .header(header::ACCEPT_ENCODING, "identity")
        .send()
        .await
        .ok()?;
    if response.status() != StatusCode::PARTIAL_CONTENT {
        return None;
    }
    let headers = response.headers();
    let etag = headers.get(header::ETAG)?.clone();
    let tag = etag.to_str().ok()?;
    let kind = headers.get(header::CONTENT_TYPE)?.to_str().ok()?;
    if !tag.starts_with('"')
        || !tag.ends_with('"')
        || tag.len() > 256
        || !(kind.starts_with("video/") || kind == "application/octet-stream")
        || headers.contains_key(header::CONTENT_ENCODING)
    {
        return None;
    }
    let (start, end, total) = content_range(headers.get(header::CONTENT_RANGE)?.to_str().ok()?)?;
    if start != 0 || end != PREFIX as u64 - 1 || total <= PREFIX as u64 {
        return None;
    }
    let data = network::read_body(response, PREFIX, "", "").await.ok()?;
    if data.len() != PREFIX {
        return None;
    }
    Some(Prepared {
        key,
        url,
        client,
        data,
        etag,
        total,
        created: Instant::now(),
    })
}

#[tauri::command]
pub async fn unmetered_connection(app: tauri::AppHandle) -> bool {
    #[cfg(target_os = "android")]
    return crate::mobile_call(&app, "unmetered", json!({}))
        .ok()
        .and_then(|v| v["ok"].as_bool())
        == Some(true);
    #[cfg(not(target_os = "android"))]
    let _ = app;
    #[cfg(target_os = "windows")]
    return tauri::async_runtime::spawn_blocking(|| {
        use windows::Networking::Connectivity::{NetworkCostType, NetworkInformation};
        NetworkInformation::GetInternetConnectionProfile()
            .and_then(|p| p.GetConnectionCost())
            .and_then(|cost| {
                Ok(cost.NetworkCostType()? == NetworkCostType::Unrestricted
                    && !cost.Roaming()?
                    && !cost.OverDataLimit()?
                    && !cost.ApproachingDataLimit()?
                    && !cost.BackgroundDataUsageRestricted()?)
            })
            .unwrap_or(false)
    })
    .await
    .unwrap_or(false);
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    false
}

#[tauri::command]
pub async fn warm_episode(app: tauri::AppHandle, url: String, key: String) -> bool {
    if key.len() != 36 || uuid::Uuid::parse_str(&key).is_err() || !unmetered_connection(app).await {
        return false;
    }
    let Some(url) = eligible(&url) else {
        return false;
    };
    let Ok(_permit) = WARMING.try_acquire() else {
        return false;
    };
    let Ok(Some(value)) =
        tokio::time::timeout(Duration::from_secs(8), prepare(url, key.clone())).await
    else {
        return false;
    };
    let Ok(mut next) = NEXT.lock() else {
        return false;
    };
    *next = Some(value);
    tokio::spawn(async move {
        tokio::time::sleep(WARM_TTL).await;
        if let Ok(mut next) = NEXT.lock() {
            if next.as_ref().is_some_and(|p| p.key == key) {
                *next = None
            }
        }
    });
    true
}

fn byte_window(range: Option<&str>, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let Some(range) = range else {
        return Some((0, total - 1));
    };
    let (lo, hi) = range.trim().strip_prefix("bytes=")?.split_once('-')?;
    let start: u64 = lo.parse().ok()?;
    let end = if hi.is_empty() {
        total - 1
    } else {
        hi.parse::<u64>().ok()?.min(total - 1)
    };
    (start <= end).then_some((start, end))
}

async fn serve(mut socket: TcpStream, route: Arc<str>, source: Arc<Prepared>) -> Option<()> {
    let mut buffer = [0; 8192];
    let mut len = 0;
    let request = tokio::time::timeout(Duration::from_secs(3), async {
        while len < buffer.len() {
            let size = socket.read(&mut buffer[len..]).await.ok()?;
            if size == 0 {
                return None;
            }
            len += size;
            if buffer[..len].ends_with(b"\r\n\r\n") {
                return Some(());
            }
        }
        None
    })
    .await
    .ok()?;
    request?;
    let mut lines = std::str::from_utf8(&buffer[..len]).ok()?.lines();
    let mut parts = lines.next()?.split_ascii_whitespace();
    let method = parts.next()?;
    if !matches!(method, "HEAD" | "GET") || parts.next()? != route.as_ref() {
        return None;
    }
    let mut range = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        let (key, value) = line.split_once(':')?;
        if key.eq_ignore_ascii_case("range") {
            if range.is_some() {
                return None;
            }
            range = Some(value)
        }
        if key.eq_ignore_ascii_case("origin") {
            return None;
        }
    }
    let (first, last) = byte_window(range, source.total)?;
    let total = source.total;
    let status = if range.is_some() {
        format!("206 Partial Content\r\nContent-Range: bytes {first}-{last}/{total}")
    } else {
        "200 OK".into()
    };
    let header=format!("HTTP/1.1 {status}\r\nConnection: close\r\nAccept-Ranges: bytes\r\nContent-Length: {}\r\nContent-Type: application/octet-stream\r\nCache-Control: no-store\r\n\r\n",last-first+1);
    socket.write_all(header.as_bytes()).await.ok()?;
    if method == "HEAD" {
        return Some(());
    }
    let from = first.max(source.data.len() as u64);
    let response = async {
        if from > last {
            return Some(None);
        }
        let resp = source
            .client
            .get(source.url.clone())
            .header(header::ACCEPT_ENCODING, "identity")
            .header(header::IF_RANGE, source.etag.clone())
            .header(header::RANGE, format!("bytes={from}-{last}"))
            .send()
            .await
            .ok()?;
        if resp.status() != StatusCode::PARTIAL_CONTENT
            || resp.headers().get(header::ETAG)? != source.etag
            || resp.headers().contains_key(header::CONTENT_ENCODING)
            || content_range(resp.headers().get(header::CONTENT_RANGE)?.to_str().ok()?)?
                != (from, last, total)
        {
            return None;
        }
        Some(Some(resp))
    };
    // First frames can be demuxed while the origin is accepting the continuation.
    let prefix = async {
        if first < source.data.len() as u64 {
            socket
                .write_all(
                    &source.data[first as usize..(last + 1).min(source.data.len() as u64) as usize],
                )
                .await
                .ok()?;
        }
        Some(())
    };
    let (sent, upstream) = tokio::join!(prefix, response);
    sent?;
    if let Some(mut response) = upstream? {
        let mut left = last - from + 1;
        while left > 0 {
            let bytes = response.chunk().await.ok()??;
            if bytes.len() as u64 > left {
                return None;
            }
            socket.write_all(&bytes).await.ok()?;
            left -= bytes.len() as u64;
        }
    }
    Some(())
}

// A single, unguessable, read-only media path. No URL or user-selected header is
// accepted by this listener. A new play invocation tears down the old listener.
pub async fn attach(raw: &str, key: Option<&str>, session: Option<&str>) -> Option<String> {
    SERVING.lock().ok()?.take();
    let value = NEXT.lock().ok()?.take()?;
    if key? != value.key || value.url.as_str() != raw || value.created.elapsed() >= WARM_TTL {
        return None;
    }
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
        .await
        .ok()?;
    let suffix = value.url.path().rsplit('.').next()?;
    let route: Arc<str> = format!("/{}.{}", uuid::Uuid::new_v4(), suffix).into();
    let local = format!("http://{}{route}", listener.local_addr().ok()?);
    let (end, mut cancel) = oneshot::channel();
    *SERVING.lock().ok()? = Some((session?.to_owned(), end));
    tokio::spawn(async move {
        let source = Arc::new(value);
        let mut tasks = tokio::task::JoinSet::new();
        let expire = tokio::time::sleep(Duration::from_secs(12 * 3600));
        tokio::pin!(expire);
        loop {
            tokio::select! {
                _=&mut cancel=>break,
                _=&mut expire=>break,
                _=tasks.join_next(), if !tasks.is_empty()=>{},
                client=listener.accept(), if tasks.len()<8=>{
                    let Ok((socket,_))=client else{break};
                    tasks.spawn(serve(socket,route.clone(),source.clone()));
                }
            }
        }
    });
    Some(local)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_plain_media_files_are_eligible() {
        for value in [
            "https://host/path.m3u8",
            "http://host/title.mkv",
            "https://host/title.mkv?signature=test",
            "https://host:8443/v.mp4",
            "https://user@host/movie.mp4",
        ] {
            assert!(eligible(value).is_none())
        }
        assert!(eligible("https://cdn.example/episode.mkv").is_some());
        assert_eq!(content_range("bytes 0-19/20"), Some((0, 19, 20)));
        assert_eq!(content_range("bytes 5-20/20"), None);
        assert_eq!(byte_window(Some("bytes=40-49"), 100), Some((40, 49)));
        assert_eq!(byte_window(Some("bytes=40-"), 100), Some((40, 99)));
        assert_eq!(byte_window(Some("bytes=4-9,11-12"), 100), None);
        assert_eq!(byte_window(Some("bytes=4-0"), 100), None);
    }
    #[tokio::test]
    async fn local_reader_binds_episode_and_handles_seeks() {
        let key = uuid::Uuid::new_v4().to_string();
        let raw = "https://cdn.example/ep1.webm";
        *NEXT.lock().unwrap() = Some(Prepared {
            key: key.clone(),
            url: Url::parse(raw).unwrap(),
            client: Client::new(),
            data: b"abcdef".to_vec(),
            etag: header::HeaderValue::from_static("\"etag\""),
            total: 6,
            created: Instant::now() - Duration::from_secs(210),
        });
        let path = attach(raw, Some(&key), Some("new")).await.unwrap();
        close(Some("previous"));
        let reply = Client::new()
            .get(&path)
            .header(header::RANGE, "bytes=1-3")
            .send()
            .await
            .unwrap();
        assert_eq!(reply.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(reply.bytes().await.unwrap().as_ref(), b"bcd");
        assert_eq!(
            Client::new()
                .get(&path)
                .send()
                .await
                .unwrap()
                .bytes()
                .await
                .unwrap()
                .as_ref(),
            b"abcdef"
        );
        close(Some("new"));
        assert!(SERVING.lock().unwrap().is_none());
        assert!(attach(raw, Some(&key), Some("new")).await.is_none());
    }
    #[tokio::test]
    async fn ranges_join_only_the_same_representation() {
        for changed in [false, true] {
            let origin = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url =
                Url::parse(&format!("http://{}/clip.mp4", origin.local_addr().unwrap())).unwrap();
            let remote = tokio::spawn(async move {
                let (mut client, _) = origin.accept().await.unwrap();
                let mut input = vec![];
                while !input.ends_with(b"\r\n\r\n") && input.len() < 8192 {
                    if client.read_buf(&mut input).await.unwrap() == 0 {
                        break;
                    }
                }
                let req = String::from_utf8(input).unwrap().to_lowercase();
                assert!(req.contains("range: bytes=4-7\r\n"));
                assert!(req.contains("if-range: \"v1\"\r\n"));
                let tag = if changed { "v2" } else { "v1" };
                client.write_all(format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/10\r\nETag: \"{tag}\"\r\nContent-Length: 4\r\nConnection: close\r\n\r\nefgh").as_bytes()).await.unwrap();
            });
            let reader = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let prepared = Arc::new(Prepared {
                key: "unused".into(),
                url,
                client: Client::builder().no_proxy().build().unwrap(),
                data: b"abcd".to_vec(),
                etag: header::HeaderValue::from_static("\"v1\""),
                total: 10,
                created: Instant::now(),
            });
            let mut socket = TcpStream::connect(reader.local_addr().unwrap())
                .await
                .unwrap();
            let (peer, _) = reader.accept().await.unwrap();
            let response = tokio::spawn(serve(peer, Arc::from("/clip"), prepared));
            socket
                .write_all(b"GET /clip HTTP/1.1\r\nRange: bytes=2-7\r\n\r\n")
                .await
                .unwrap();
            let mut reply = String::new();
            tokio::time::timeout(Duration::from_secs(5), socket.read_to_string(&mut reply))
                .await
                .unwrap()
                .unwrap();
            assert_eq!(
                reply.split_once("\r\n\r\n").unwrap().1,
                if changed { "cd" } else { "cdefgh" }
            );
            assert_eq!(response.await.unwrap().is_some(), !changed);
            remote.await.unwrap();
        }
    }
}
