use crate::network::{client_for, read_body};
use serde_json::{json, Value};
use url::Url;

const LIMIT: usize = 2_000_000;

#[tauri::command]
pub async fn simkl_request(
    operation: String,
    client_id: String,
    token: Option<String>,
    data: Option<Value>,
) -> Result<Value, String> {
    if !(3..=160).contains(&client_id.len())
        || !client_id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err("Identifiant SIMKL invalide".into());
    }
    let path = match operation.as_str() {
        "start" => "oauth2/device",
        "token" | "refresh" => "oauth2/token",
        "history" => "sync/history",
        "plan" => "sync/add-to-list",
        "activities" => "sync/activities",
        "library" => "sync/all-items?extended=full&include_all_episodes=yes&episode_watched_at=yes",
        "resume" => "sync/playback",
        _ => return Err("Opération SIMKL inconnue".into()),
    };
    let mut url = Url::parse(&format!("https://api.simkl.com/{path}")).map_err(|_| "SIMKL")?;
    let data = data.unwrap_or(Value::Null);
    let client = client_for(&url).await?;
    let request = if path.starts_with("oauth2/") {
        let mut fields = vec![("client_id", client_id.as_str())];
        match operation.as_str() {
            "start" => fields.push(("scope", "media:read media:write")),
            "token" => fields.extend([
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("device_code", data["code"].as_str().ok_or("Code absent")?),
            ]),
            _ => fields.extend([
                ("grant_type", "refresh_token"),
                (
                    "refresh_token",
                    data["refresh"].as_str().ok_or("Session expirée")?,
                ),
            ]),
        }
        client.post(url).form(&fields)
    } else {
        url.query_pairs_mut()
            .append_pair("client_id", &client_id)
            .append_pair("app-name", "Primio")
            .append_pair("app-version", env!("CARGO_PKG_VERSION"));
        if matches!(operation.as_str(), "library" | "resume") {
            if let Some(from) = data["from"].as_str() {
                url.query_pairs_mut().append_pair("date_from", from);
            }
        }
        let req = if matches!(operation.as_str(), "history" | "plan") {
            client.post(url).json(&data)
        } else {
            client.get(url)
        };
        req.bearer_auth(token.ok_or("Session SIMKL manquante")?)
    };
    let response = request.send().await.map_err(|_| "SIMKL indisponible")?;
    let code = response.status();
    let bytes = read_body(
        response,
        16_000_000,
        "Réponse SIMKL incomplète",
        "Bibliothèque SIMKL trop grande",
    )
    .await?;
    let value: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if operation == "token"
        && matches!(
            value["error"].as_str(),
            Some("authorization_pending" | "slow_down")
        )
    {
        return Ok(json!({"pending":true,"slow":value["error"]=="slow_down"}));
    }
    if !code.is_success() || !value["error"].is_null() {
        return Err(format!("SIMKL · {}", code.as_u16()));
    }
    if value.is_null() && code.as_u16() != 204 {
        return Err("Réponse SIMKL invalide".into());
    }
    Ok(value)
}

#[tauri::command]
pub async fn television(
    app: tauri::AppHandle,
    action: String,
    data: Value,
) -> Result<Value, String> {
    #[cfg(target_os = "android")]
    return crate::mobile_call(
        &app,
        "television",
        json!({"action":action,"data":data.to_string()}),
    );
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, action, data);
        Ok(Value::Null)
    }
}

#[tauri::command]
pub async fn export_preferences(app: tauri::AppHandle, content: String) -> Result<bool, String> {
    if content.len() > LIMIT {
        return Err("Sauvegarde trop grande".into());
    }
    #[cfg(target_os = "android")]
    return crate::mobile_call(&app, "exportPreferences", json!({"text":content}))
        .map(|r| r["saved"] == true);
    #[cfg(not(target_os = "android"))]
    {
        use tauri::Manager;
        let folder = app
            .path()
            .download_dir()
            .map_err(|_| "Dossier indisponible")?;
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let file = folder.join(format!("Primio-{timestamp}.json"));
        let mut options = tokio::fs::OpenOptions::new();
        use tokio::io::AsyncWriteExt;
        let mut out = options
            .write(true)
            .create_new(true)
            .open(file)
            .await
            .map_err(|_| "Impossible de créer le fichier")?;
        out.write_all(content.as_bytes())
            .await
            .map_err(|_| "Écriture incomplète")?;
        out.flush().await.map_err(|_| "Écriture incomplète")?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn restrict_simkl_operations() {
        assert!(
            super::simkl_request("delete".into(), "client".into(), None, None)
                .await
                .is_err()
        );
        assert!(
            super::simkl_request("token".into(), "a?b".into(), None, None)
                .await
                .is_err()
        );
    }
}
