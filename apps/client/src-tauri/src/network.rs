use crate::ApiError;
use reqwest::Client;
use serde_json::Value;
use std::{
    net::{IpAddr, SocketAddr},
    time::Duration,
};
use url::Url;

pub(crate) fn validate_headers(
    headers: &std::collections::HashMap<String, String>,
) -> Result<(), String> {
    if headers.len() > 20
        || headers.iter().any(|(name, value)| {
            name.len() > 100
                || value.len() > 4096
                || reqwest::header::HeaderName::from_bytes(name.as_bytes()).is_err()
                || reqwest::header::HeaderValue::from_str(value).is_err()
        })
    {
        return Err("En-têtes invalides".into());
    }
    Ok(())
}

/// Read streamed bodies with the same limit even when Content-Length is absent.
pub(crate) async fn read_body(
    mut response: reqwest::Response,
    limit: usize,
    interrupted: &str,
    too_large: &str,
) -> Result<Vec<u8>, String> {
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err(too_large.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| interrupted)? {
        if chunk.len() > limit.saturating_sub(bytes.len()) {
            return Err(too_large.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

pub fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            !v.is_private()
                && !v.is_loopback()
                && !v.is_link_local()
                && !v.is_broadcast()
                && !v.is_documentation()
                && !v.is_unspecified()
                && !v.is_multicast()
                && v.octets()[0] != 0
                && v.octets()[0] < 240
                && !(v.octets()[0] == 100 && (64..=127).contains(&v.octets()[1]))
                && !(v.octets()[0] == 198 && (18..=19).contains(&v.octets()[1]))
                && v.octets()[0..3] != [192, 0, 0]
        }
        IpAddr::V6(v) => v
            .to_ipv4_mapped()
            .map(|v| public_ip(IpAddr::V4(v)))
            .unwrap_or(
                (v.segments()[0] & 0xe000) == 0x2000
                    && !(v.segments()[0] == 0x2001 && v.segments()[1] < 0x0200)
                    && !(v.segments()[0] == 0x2001 && v.segments()[1] == 0x0db8)
                    && v.segments()[0] != 0x2002,
            ),
    }
}
pub fn validate_media(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| "URL invalide")?;
    if !["https", "http"].contains(&url.scheme())
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("URL de lecture invalide".into());
    }
    Ok(url)
}
pub(crate) async fn client_for(url: &Url) -> Result<Client, String> {
    resolved_client(url, false).await
}
pub(crate) async fn media_client_for(url: &Url) -> Result<Client, String> {
    resolved_client(url, true).await
}
async fn resolved_client(url: &Url, streaming: bool) -> Result<Client, String> {
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Un endpoint HTTPS public est requis.".into());
    }
    let host = url.host_str().unwrap();
    let addresses: Vec<SocketAddr> = tokio::time::timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((host, url.port_or_known_default().unwrap_or(443))),
    )
    .await
    .map_err(|_| "Délai DNS dépassé")?
    .map_err(|_| "Fournisseur introuvable")?
    .collect();
    if addresses.is_empty() || addresses.iter().any(|a| !public_ip(a.ip())) {
        return Err("Les adresses réseau privées ne sont pas autorisées pour un addon.".into());
    }
    let builder = Client::builder();
    let builder = if streaming {
        builder
            .connect_timeout(Duration::from_secs(8))
            .read_timeout(Duration::from_secs(20))
    } else {
        builder.timeout(Duration::from_secs(20))
    };
    builder
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, &addresses)
        .user_agent(concat!("Primio/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "Impossible d’initialiser le réseau".into())
}
pub async fn fetch_json(raw: &str) -> Result<Value, String> {
    let mut url = Url::parse(raw).map_err(|_| "URL invalide")?;
    for _ in 0..4 {
        let client = client_for(&url).await?;
        let response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| "Le fournisseur est indisponible.")?;
        if response.status().is_redirection() {
            let location = response
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .ok_or("Redirection invalide")?;
            url = url.join(location).map_err(|_| "Redirection invalide")?;
            continue;
        }
        if !response.status().is_success() {
            return Err(format!(
                "Le fournisseur répond HTTP {}.",
                response.status().as_u16()
            ));
        }
        let bytes = read_body(
            response,
            5_000_000,
            "Réponse interrompue",
            "Réponse trop volumineuse",
        )
        .await?;
        return serde_json::from_slice(&bytes).map_err(|_| "Réponse JSON invalide".into());
    }
    Err("Trop de redirections".into())
}
// Only the fixed Primio origin shares a pool. Addons retain their own DNS
// validation and pinning, and credentials belong to individual requests.
async fn api_client() -> Result<&'static Client, reqwest::Error> {
    static CLIENT: tokio::sync::OnceCell<Client> = tokio::sync::OnceCell::const_new();
    CLIENT
        .get_or_try_init(|| async {
            let builder = Client::builder()
                .timeout(Duration::from_secs(20))
                .redirect(reqwest::redirect::Policy::none())
                .pool_max_idle_per_host(2)
                .pool_idle_timeout(Duration::from_secs(30));
            #[cfg(test)]
            let builder = builder.no_proxy();
            builder.build()
        })
        .await
}

pub async fn api_request(
    path: &str,
    method: &str,
    mut body: Value,
    token: Option<String>,
) -> Result<Value, ApiError> {
    let err = |message: &str, status| ApiError {
        message: message.into(),
        status,
        data: Value::Null,
    };
    if path == "/auth/signup" || path == "/auth/login" {
        let fields = body
            .as_object_mut()
            .ok_or_else(|| err("Données invalides", 400))?;
        fields.insert("emailVerification".into(), Value::Bool(true));
    }
    let route = path.split('?').next().unwrap_or(path);
    let marketplace_query = route == "/marketplace"
        && method == "GET"
        && path.len() <= 64
        && !path.contains('#')
        && path.split_once('?').is_none_or(|(_, query)| {
            query
                .strip_prefix("page=")
                .is_some_and(|page| page.parse::<u32>().is_ok_and(|n| (1..=10).contains(&n)))
        });
    let marketplace_item = method == "GET"
        && path.strip_prefix("/marketplace/").is_some_and(|id| {
            !id.is_empty()
                && id.len() <= 100
                && id
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
                && !id.contains("..")
        });
    let fixed_route = [
        "/discord",
        "/auth/signup",
        "/auth/login",
        "/account/profile",
        "/account/logout",
        "/account/sync",
        "/account/sync/version",
        "/account/sync/changes",
        "/account/progress",
        "/account/presence",
        "/account/diagnostics",
        "/account/integrations",
        "/auth/verify-email",
        "/auth/resend-code",
        "/account",
        "/app-release",
        "/app-release?channel=preview",
        "/account/party",
        "/account/circles",
        "/account/reviews",
    ]
    .contains(&path);
    let captcha_query = method == "GET"
        && matches!(route, "/captcha/login" | "/captcha/signup")
        && path.split_once("?lang=").is_some_and(|(_, lang)| {
            matches!(
                lang,
                "fr" | "en" | "es" | "de" | "pt" | "ja" | "zh-Hans" | "zh-Hant"
            )
        });
    let tv_pairing = method == "POST"
        && token.is_none()
        && matches!(
            path,
            "/auth/tv/start" | "/auth/tv/status" | "/auth/tv/redeem" | "/auth/tv/cancel"
        );
    let tv_approval = path == "/account/tv"
        && method == "POST"
        && token.as_deref().is_some_and(|s| !s.trim().is_empty());
    if !(fixed_route
        || tv_pairing
        || tv_approval
        || captcha_query
        || marketplace_query
        || marketplace_item)
    {
        return Err(err("Route invalide", 400));
    }
    let method =
        reqwest::Method::from_bytes(method.as_bytes()).map_err(|_| err("Méthode invalide", 400))?;
    let client = api_client()
        .await
        .map_err(|_| err("Réseau indisponible", 0))?;
    let mut request = client.request(method, format!("https://primio-api.azks.fr/api/v1{path}"));
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    if !body.is_null() {
        request = request.json(&body);
    }
    let response = request
        .send()
        .await
        .map_err(|_| err("Le compte est temporairement inaccessible.", 0))?;
    let status = response.status().as_u16();
    if status == 204 {
        return Ok(Value::Null);
    }
    let bytes = read_body(
        response,
        5_000_000,
        "Réponse interrompue",
        "Réponse trop volumineuse",
    )
    .await
    .map_err(|message| err(&message, status))?;
    let data: Value =
        serde_json::from_slice(&bytes).map_err(|_| err("Réponse serveur invalide", status))?;
    if !(200..300).contains(&status) {
        let message = data["errors"][0]["message"]
            .as_str()
            .or_else(|| data["message"].as_str())
            .unwrap_or("La requête a échoué.")
            .to_owned();
        return Err(ApiError {
            message,
            status,
            data,
        });
    }
    Ok(data)
}

pub async fn provider_request(operation: &str, body: Value) -> Result<Value, String> {
    if operation.starts_with("lumio") {
        if body.to_string().len() > 16384 {
            return Err("Lumio request too large".into());
        }
        return crate::lumio::request(operation, &body).await;
    }
    let endpoint = match operation {
        "anilist" => "https://graphql.anilist.co",
        "tmdb" => "https://api.themoviedb.org/3/",
        "stremioLogin" => "https://api.strem.io/api/login",
        "stremioAddons" => "https://api.strem.io/api/addonCollectionGet",
        "stremioLibrary" => "https://api.strem.io/api/datastoreGet",
        _ => return Err("Unknown import provider".into()),
    };
    if body.to_string().len() > 16384 {
        return Err("Import request too large".into());
    }
    if operation == "anilist"
        && !body["query"]
            .as_str()
            .unwrap_or("")
            .trim_start()
            .starts_with("query ")
    {
        return Err("Read-only queries required".into());
    }
    let mut url = Url::parse(endpoint).map_err(|_| "Invalid provider")?;
    if operation == "tmdb" {
        let path = body["path"].as_str().unwrap_or("");
        if !tmdb_path(path) {
            return Err("Invalid TMDB path".into());
        }
        url = url.join(path).map_err(|_| "Invalid TMDB path")?;
        let params = body["params"]
            .as_object()
            .ok_or("Invalid TMDB parameters")?;
        for (key, value) in params {
            url.query_pairs_mut()
                .append_pair(key, value.as_str().ok_or("Invalid TMDB value")?);
        }
    }
    let client = client_for(&url).await?;
    let request = if operation == "tmdb" {
        let token = body["token"].as_str().unwrap_or("");
        if token.is_empty() || token.len() > 2048 || token.chars().any(char::is_whitespace) {
            return Err("TMDB HTTP 401".into());
        }
        client.get(url).bearer_auth(token)
    } else {
        client.post(url).json(&body)
    };
    let response = request
        .send()
        .await
        .map_err(|_| "Import provider unavailable")?;
    if !response.status().is_success() {
        return Err(format!(
            "Import provider HTTP {}",
            response.status().as_u16()
        ));
    }
    let bytes = read_body(
        response,
        5_000_000,
        "Import interrupted",
        "Import response too large",
    )
    .await?;
    serde_json::from_slice(&bytes).map_err(|_| "Invalid import response".into())
}

fn tmdb_path(path: &str) -> bool {
    matches!(
        path,
        "authentication" | "discover/movie" | "discover/tv" | "search/person" | "search/tv"
    ) || path
        .strip_prefix("find/tt")
        .is_some_and(|id| (5..=12).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_digit()))
        || path
            .split_once('/')
            .map(|(kind, id)| {
                matches!(kind, "movie" | "tv" | "person")
                    && !id.is_empty()
                    && id.bytes().all(|c| c.is_ascii_digit())
            })
            .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn api_connection_reuse() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;
        use std::time::Instant;
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/fixture", listener.local_addr().unwrap());
        let connections = Arc::new(AtomicUsize::new(0));
        let count = connections.clone();
        let server = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                count.fetch_add(1, Ordering::Relaxed);
                tokio::spawn(async move {
                    let mut reader = BufReader::new(stream);
                    let mut line = String::new();
                    loop {
                        line.clear();
                        if !matches!(reader.read_line(&mut line).await, Ok(n) if n > 0) {
                            break;
                        }
                        if line == "\r\n" {
                            reader
                                .get_mut()
                                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}")
                                .await
                                .unwrap();
                        }
                    }
                });
            }
        });
        for reuse in [false, true] {
            let before = connections.load(Ordering::Relaxed);
            let mut times = Vec::new();
            for _ in 0..100 {
                let start = Instant::now();
                let fresh;
                let client = if reuse {
                    api_client().await.unwrap()
                } else {
                    // Control: the builder previously used for every API call.
                    fresh = Client::builder()
                        .no_proxy()
                        .timeout(Duration::from_secs(20))
                        .redirect(reqwest::redirect::Policy::none())
                        .build()
                        .unwrap();
                    &fresh
                };
                let reply = client.get(&url).send().await.unwrap();
                assert_eq!(read_body(reply, 2, "short", "large").await.unwrap(), b"{}");
                times.push(start.elapsed().as_micros());
            }
            times.sort_unstable();
            let opened = connections.load(Ordering::Relaxed) - before;
            println!(
                "reuse={reuse} TCP={opened} n=100 (us) p50={} p95={} p99={}",
                times[49], times[94], times[98]
            );
            assert_eq!(opened, if reuse { 1 } else { 100 });
        }
        server.abort();
    }
    #[test]
    fn validates_header_syntax_for_playback_and_downloads() {
        use std::collections::HashMap;
        assert!(validate_headers(&HashMap::from([(
            "Referer".into(),
            "https://example.org/".into()
        )]))
        .is_ok());
        for (name, value) in [
            ("", "value"),
            ("Bad:Name", "value"),
            ("Two Words", "value"),
            ("X-Test", "line\r\nInjected: true"),
            ("X-Test", "null\0byte"),
        ] {
            assert!(validate_headers(&HashMap::from([(name.into(), value.into())])).is_err());
        }
        assert!(validate_headers(&HashMap::from([("X-Test".into(), "x".repeat(4097))])).is_err());
        assert!(
            validate_headers(&(0..21).map(|i| (format!("x-{i}"), "x".into())).collect()).is_err()
        );
    }
    #[tokio::test]
    async fn tv_pairing_accepts_only_anonymous_posts_to_fixed_paths() {
        for (path, method, token) in [
            ("/auth/tv/start", "GET", None),
            ("/auth/tv/status?device=example", "POST", None),
            ("/auth/tv/approve", "POST", None),
            ("/auth/tv/cancel", "POST", Some("unexpected".into())),
            ("/account/tv", "POST", None),
            ("/account/tv", "GET", Some("unexpected".into())),
            ("/account/tv", "POST", Some("".into())),
            (
                "/account/tv?code=example",
                "POST",
                Some("unexpected".into()),
            ),
        ] {
            assert_eq!(
                api_request(path, method, Value::Null, token)
                    .await
                    .unwrap_err()
                    .status,
                400
            );
        }
    }

    #[tokio::test]
    async fn malformed_auth_payloads_return_errors_without_panicking_or_using_network() {
        for body in [
            Value::Null,
            Value::Array(Vec::new()),
            Value::Bool(false),
            Value::String("invalid".into()),
        ] {
            assert_eq!(
                api_request("/auth/login", "POST", body, None)
                    .await
                    .unwrap_err()
                    .status,
                400
            );
        }
    }
    #[tokio::test]
    async fn response_limits_cover_fixed_and_chunked_bodies_and_truncation() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        async fn response(raw: &'static [u8]) -> reqwest::Response {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            tokio::spawn(async move {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut request = [0; 2048];
                let _ = stream.read(&mut request).await;
                stream.write_all(raw).await.unwrap();
            });
            Client::builder()
                .no_proxy()
                .build()
                .unwrap()
                .get(format!("http://{address}/fixture"))
                .send()
                .await
                .unwrap()
        }
        let exact =
            response(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\ntest")
                .await;
        assert_eq!(
            read_body(exact, 4, "interrupted", "large").await.unwrap(),
            b"test"
        );
        let fixed =
            response(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\ntests")
                .await;
        assert_eq!(
            read_body(fixed, 4, "interrupted", "large")
                .await
                .unwrap_err(),
            "large"
        );
        let chunked = response(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n").await;
        assert_eq!(
            read_body(chunked, 4, "interrupted", "large")
                .await
                .unwrap_err(),
            "large"
        );
        let truncated =
            response(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nab").await;
        assert_eq!(
            read_body(truncated, 4, "interrupted", "large")
                .await
                .unwrap_err(),
            "interrupted"
        );
    }
    #[test]
    fn blocks_private_networks() {
        for ip in [
            "127.0.0.1",
            "192.168.1.1",
            "10.0.0.1",
            "169.254.169.254",
            "100.64.0.1",
            "198.18.0.1",
            "192.0.0.1",
            "::1",
            "::ffff:127.0.0.1",
            "fc00::1",
            "fe80::1",
            "2001:db8::1",
            "2002:7f00:1::",
            "64:ff9b::127.0.0.1",
        ] {
            assert!(!public_ip(ip.parse().unwrap()), "{ip}");
        }
        assert!(public_ip("1.1.1.1".parse().unwrap()));
        assert!(public_ip("2606:4700:4700::1111".parse().unwrap()));
    }
    #[test]
    fn media_protocols_are_bounded() {
        assert!(validate_media("file:///private").is_err());
        assert!(validate_media("https://user:pass@example.org").is_err());
        assert!(validate_media("https://example.org/film.m3u8").is_ok());
    }
    #[test]
    fn tmdb_only_accepts_read_only_metadata_paths() {
        for path in [
            "authentication",
            "discover/movie",
            "discover/tv",
            "movie/42",
            "tv/2",
            "search/person",
            "find/tt1234567",
            "person/123",
        ] {
            assert!(tmdb_path(path));
        }
        for path in [
            "https://evil.example/",
            "//evil.example/",
            "movie/../account",
            "movie/1?api_key=x",
            "account/1",
            "find/tt1/profile",
            "person/8/edit",
            "movie/1/rating",
            "tv/",
        ] {
            assert!(!tmdb_path(path));
        }
    }
}
