//! Public Lumio collections use a fixed, anonymous endpoint. Only the server
//! entered in the Jellyfin connection form ever sees a private session.
use crate::network::{client_for, read_body};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use url::Url;

fn key(body: &Value, name: &str) -> Result<String, String> {
    let v = body[name].as_str().unwrap_or("");
    if v.is_empty()
        || v.len() > 512
        || matches!(v, "." | "..")
        || !v
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.:".contains(&c))
    {
        return Err("Invalid Lumio identifier".into());
    }
    Ok(v.to_owned())
}

fn endpoint(op: &str, b: &Value, modern: bool) -> Result<Url, String> {
    let mut url = Url::parse(b["server"].as_str().unwrap_or("")).map_err(|_| "Invalid server")?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.cannot_be_a_base()
    {
        return Err("Invalid server".into());
    }
    let parts = match op {
        "lumioLogin" => vec!["Users".into(), "AuthenticateByName".into()],
        "lumioImage" => vec![
            "Items".into(),
            key(b, "id")?,
            "Images".into(),
            "Primary".into(),
        ],
        "lumioViews" if modern => vec!["UserViews".into()],
        "lumioItems" if modern => vec!["Items".into()],
        "lumioViews" | "lumioItems" => vec![
            "Users".into(),
            key(b, "user")?,
            if op == "lumioViews" { "Views" } else { "Items" }.into(),
        ],
        "lumioDetail" => vec![
            "Users".into(),
            key(b, "user")?,
            "Items".into(),
            key(b, "id")?,
        ],
        _ => return Err("Unknown Lumio operation".into()),
    };
    url.path_segments_mut()
        .map_err(|_| "Invalid server")?
        .pop_if_empty()
        .extend(&parts);
    if modern {
        url.query_pairs_mut()
            .append_pair("UserId", &key(b, "user")?);
    }
    if op == "lumioItems" {
        let start = b["start"]
            .as_u64()
            .filter(|v| *v <= 1_000_000)
            .ok_or("Invalid offset")?;
        url.query_pairs_mut()
            .append_pair("ParentId", &key(b, "id")?)
            .append_pair("Fields", "ProviderIds,Overview,Genres,OriginalTitle")
            .append_pair("Recursive", "false")
            .append_pair("StartIndex", &start.to_string())
            .append_pair("Limit", "48");
    }
    if op == "lumioImage" {
        url.query_pairs_mut()
            .append_pair("maxWidth", "440")
            .append_pair("quality", "86");
    }
    Ok(url)
}

// Rebuild the public request from the small subset used for browsing. Never
// forward arbitrary row definitions (imports, addon URLs, accounts or searches).
fn public_query(op: &str, b: &Value) -> Result<(&'static str, Option<Value>), String> {
    match op {
        "lumioLibrary" => Ok(("bibliotheque", None)),
        "lumioCollection" => {
            let group = key(b, "group")?;
            if !matches!(
                group.as_str(),
                "plateformes"
                    | "genres"
                    | "sagas"
                    | "decennies"
                    | "realisateurs"
                    | "acteurs"
                    | "studios"
                    | "palmares"
            ) {
                return Err("Invalid Lumio collection".into());
            }
            Ok(("collection", Some(json!({"d":{"col":{"de":group}}}))))
        }
        "lumioLine" => {
            let src = if b["cat"].is_string() {
                let id = key(b, "cat")?;
                if !id.starts_with("lc.") || id.len() > 150 {
                    return Err("Invalid Lumio catalog".into());
                }
                json!({"cat":id})
            } else {
                let ids = b["ids"]
                    .as_array()
                    .filter(|l| !l.is_empty() && l.len() <= 150)
                    .ok_or("Invalid Lumio list")?;
                if !ids.iter().all(|v| {
                    v.as_array().is_some_and(|pair| pair.len() == 2)
                        && matches!(v[0].as_str(), Some("movie" | "series"))
                        && v[1]
                            .as_u64()
                            .is_some_and(|id| id > 0 && id <= 9_999_999_999)
                }) {
                    return Err("Invalid Lumio title".into());
                }
                json!({"liste":{"de":"fige","ids":ids}})
            };
            let mut d = json!({"src":src});
            if matches!(b["kind"].as_str(), Some("films" | "series")) {
                d["contenu"] = b["kind"].clone();
            }
            Ok(("lignes", Some(json!({"lignes":[{"d":d,"n":100}]}))))
        }
        _ => Err("Invalid Lumio operation".into()),
    }
}

async fn public_read(op: &str, b: &Value) -> Result<Value, String> {
    let (path, body) = public_query(op, b)?;
    let url = Url::parse(&format!("https://mylumio.tv/api/moteur/v1/{path}"))
        .map_err(|_| "Invalid Lumio URL")?;
    let client = client_for(&url).await?;
    let response = match body {
        None => client.get(url),
        Some(body) => client.post(url).json(&body),
    }
    .send()
    .await
    .map_err(|_| "Lumio unavailable")?;
    if !response.status().is_success() {
        return Err(format!("Lumio HTTP {}", response.status().as_u16()));
    }
    let bytes = read_body(
        response,
        2_000_000,
        "Lumio interrupted",
        "Lumio response too large",
    )
    .await?;
    serde_json::from_slice(&bytes).map_err(|_| "Invalid Lumio response".into())
}

pub async fn request(op: &str, b: &Value) -> Result<Value, String> {
    if matches!(op, "lumioLibrary" | "lumioCollection" | "lumioLine") {
        return public_read(op, b).await;
    }
    let login = op == "lumioLogin";
    let device = key(b, "device")?;
    let mut auth = format!(
        r#"MediaBrowser Client="Primio", Device="Primio", DeviceId="{device}", Version="{}""#,
        env!("CARGO_PKG_VERSION")
    );
    if !login {
        let token = b["token"].as_str().unwrap_or("");
        if token.is_empty()
            || token.len() > 2048
            || !token
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-+=".contains(&c))
        {
            return Err("Invalid Lumio session".into());
        }
        auth.push_str(&format!(r#", Token="{token}""#));
    }
    let mut header =
        reqwest::header::HeaderValue::from_str(&auth).map_err(|_| "Invalid session")?;
    header.set_sensitive(true);
    let url = endpoint(op, b, false)?;
    let client = client_for(&url).await?;
    let req = if login {
        let pw = b["password"]
            .as_str()
            .filter(|v| !v.is_empty() && v.len() <= 1024)
            .ok_or("Missing password")?;
        client.post(url).json(&json!({"Username":"Primio","Pw":pw}))
    } else {
        client.get(url)
    };
    let send = |req: reqwest::RequestBuilder| {
        req.header(reqwest::header::AUTHORIZATION, header.clone())
            .send()
    };
    let mut response = send(req).await.map_err(|_| "Lumio unavailable")?;
    if matches!(op, "lumioViews" | "lumioItems") && matches!(response.status().as_u16(), 404 | 405)
    {
        response = send(client.get(endpoint(op, b, true)?))
            .await
            .map_err(|_| "Lumio unavailable")?;
    }
    if !response.status().is_success() {
        return Err(format!("Lumio HTTP {}", response.status().as_u16()));
    }
    if op == "lumioImage" {
        let bytes = read_body(response, 1_000_000, "Image interrupted", "Image too large").await?;
        let mime = if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
            "jpeg"
        } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            "png"
        } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            "webp"
        } else {
            return Err("Invalid image".into());
        };
        return Ok(Value::String(format!(
            "data:image/{mime};base64,{}",
            STANDARD.encode(bytes)
        )));
    }
    let data: Value = serde_json::from_slice(
        &read_body(
            response,
            5_000_000,
            "Lumio interrupted",
            "Lumio response too large",
        )
        .await?,
    )
    .map_err(|_| "Invalid Lumio response")?;
    if login {
        return Ok(json!({"user": data["User"]["Id"],"token":data["AccessToken"]}));
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn anonymous_catalogs_accept_only_lumio_ids_and_fixed_lists() {
        assert_eq!(
            public_query("lumioLibrary", &json!({"user":"private"})).unwrap(),
            ("bibliotheque", None)
        );
        let (_, body) = public_query(
            "lumioLine",
            &json!({"cat":"lc.top.netflix.series","token":"private","url":"https://example.org"}),
        )
        .unwrap();
        assert_eq!(
            body.unwrap(),
            json!({"lignes":[{"d":{"src":{"cat":"lc.top.netflix.series"}},"n":100}]})
        );
        assert!(public_query("lumioLine", &json!({"ids":[["movie",1],["series",2]]})).is_ok());
        assert!(public_query("lumioCollection", &json!({"group":"plateformes"})).is_ok());
        assert!(public_query("lumioCollection", &json!({"group":"perso"})).is_err());
        for bad in [
            json!({"cat":"lc.foo/other"}),
            json!({"cat":"foo"}),
            json!({"ids":[["addon",1]]}),
            json!({"ids":[["movie",1,"private"]]}),
        ] {
            assert!(public_query("lumioLine", &bad).is_err());
        }
    }

    #[tokio::test]
    #[ignore = "Live, anonymous Lumio catalog smoke test"]
    async fn lumio_public_catalog() {
        let api = |name, body| async move { request(name, &body).await.unwrap() };
        let library = api("lumioLibrary", json!({})).await;
        assert!(library["collections"]
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["id"] == "plateformes"));
        let family = api("lumioCollection", json!({"group":"plateformes"})).await;
        let tiles = family["tuiles"].as_array().unwrap();
        let tile = tiles.iter().find(|t| t["id"] == "netflix").unwrap();
        let row = &tile["lignes"][0]["d"]["src"]["cat"];
        let titles = api("lumioLine", json!({"cat":row})).await;
        let items = titles["lignes"][0]["metas"].as_array().unwrap();
        assert!(!items.is_empty() && items[0]["id"].is_string());
        println!("platforms={} first row={}", tiles.len(), items.len());
    }

    #[test]
    fn lumio_routes_are_scoped() {
        let mut b = json!({"server":"https://example.org/jellyfin/","user":"u","id":"abc:5","start":48,"token":"not-in-url"});
        let url = endpoint("lumioItems", &b, false).unwrap();
        assert_eq!(url.path(), "/jellyfin/Users/u/Items");
        assert!(url.as_str().contains("StartIndex=48"));
        assert!(!url.as_str().contains("not-in-url"));
        assert_eq!(
            endpoint("lumioViews", &b, true).unwrap().as_str(),
            "https://example.org/jellyfin/UserViews?UserId=u"
        );
        for id in ["..", "../Users", "x?api_key", "a/b", "%2f"] {
            b["id"] = json!(id);
            assert!(endpoint("lumioImage", &b, false).is_err());
        }
        for server in [
            "http://example.org",
            "https://x@example.org/",
            "https://example.org/?q",
            "https://example.org/#path",
        ] {
            b["server"] = json!(server);
            assert!(endpoint("lumioLogin", &b, false).is_err());
        }
    }
}
