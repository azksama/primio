use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::Manager;

// The IndexedDB copy is authoritative. A previous interrupted write may have
// left an existing but incomplete font, including one of the expected length.
static FONT_FILES: std::sync::Mutex<()> = std::sync::Mutex::new(());
fn store_font(path: &std::path::Path, data: &[u8]) -> Result<(), String> {
    use std::io::Read;
    let _guard = FONT_FILES.lock().map_err(|e| e.to_string())?;
    match std::fs::File::open(path) {
        Ok(file) => {
            let mut existing = Vec::new();
            file.take(data.len() as u64 + 1)
                .read_to_end(&mut existing)
                .map_err(|e| e.to_string())?;
            if existing == data {
                return Ok(());
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    let partial = path.with_extension("partial");
    if let Err(error) = std::fs::write(&partial, data).and_then(|_| std::fs::rename(&partial, path))
    {
        let _ = std::fs::remove_file(partial);
        return Err(error.to_string());
    }
    Ok(())
}

fn validate_id(id: &str) -> Result<(), String> {
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid font identifier".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn prepare_subtitle_font(
    app: tauri::AppHandle,
    id: String,
    data: Vec<u8>,
) -> Result<Value, String> {
    validate_id(&id)?;
    if data.len() < 12
        || data.len() > 5_000_000
        || !(data.starts_with(b"OTTO") || data.starts_with(&[0, 1, 0, 0]))
        || format!("{:x}", Sha256::digest(&data)) != id
    {
        return Err("Invalid font".into());
    }
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("subtitle-fonts");
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let path = directory.join(format!("{id}.ttf"));
    store_font(&path, &data)?;
    Ok(json!({"directory": directory, "path": path}))
}
#[tauri::command]
pub async fn remove_subtitle_font(app: tauri::AppHandle, id: String) -> Result<(), String> {
    validate_id(&id)?;
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("subtitle-fonts")
        .join(format!("{id}.ttf"));
    let _guard = FONT_FILES.lock().map_err(|e| e.to_string())?;
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn prepares_existing_fonts_again_only_when_the_bytes_differ() {
        let dir = std::env::temp_dir().join(format!(
            "primio-font-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&dir).unwrap();
        let data = b"OTTO#########1234";
        let target = dir.join("test.ttf");
        store_font(&target, data).unwrap();
        for bad in [&data[..4], &[0; 17]] {
            std::fs::write(&target, bad).unwrap();
            store_font(&target, data).unwrap();
            assert_eq!(std::fs::read(&target).unwrap(), data);
            assert!(!target.with_extension("partial").exists());
        }
        let time = std::fs::metadata(&target).unwrap().modified().unwrap();
        store_font(&target, data).unwrap();
        assert_eq!(
            time,
            std::fs::metadata(&target).unwrap().modified().unwrap()
        );
        std::fs::remove_file(target).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}
