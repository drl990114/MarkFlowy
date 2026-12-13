use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::{Store, StoreExt};

const STORE_FILE: &str = ".markflowy_ai_ask.dat";
static WRITE_LOCK: Mutex<()> = Mutex::new(());

// The plugin shares one store across webviews, but only locks individual get/set calls.
// Check the revision and persist the update under the same process-wide lock.
fn compare_and_save<R: Runtime>(
    store: &Store<R>,
    key: &str,
    expected_revision: u64,
    mut state: Value,
) -> Result<bool, String> {
    let _guard = WRITE_LOCK.lock().map_err(|error| error.to_string())?;
    let previous = store.get(key);
    let revision = previous
        .as_ref()
        .and_then(|value| value.get("revision"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if revision != expected_revision {
        return Ok(false);
    }
    // The unversioned workspace key belongs to the single-chat client.
    if !key.starts_with("workspace:v2:")
        || state.get("version").and_then(Value::as_u64) != Some(2)
        || !state.get("sessions").is_some_and(Value::is_array)
    {
        return Err("Invalid Ask history update".into());
    }
    state["revision"] = Value::from(revision.checked_add(1).ok_or("Invalid Ask revision")?);
    store.set(key, state);
    if let Err(error) = store.save() {
        // Don't publish a failed write to later readers of the shared store.
        if let Some(previous) = previous {
            store.set(key, previous);
        } else {
            store.delete(key);
        }
        return Err(error.to_string());
    }
    Ok(true)
}

#[tauri::command]
pub async fn save_ask_history(
    app: AppHandle,
    key: String,
    expected_revision: u64,
    state: Value,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app
            .store_builder(STORE_FILE)
            .disable_auto_save()
            .build()
            .map_err(|error| error.to_string())?;
        compare_and_save(&store, &key, expected_revision, state)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn concurrent_windows_cannot_commit_the_same_revision_twice() {
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let store = app
            .store_builder(dir.path().join(STORE_FILE))
            .disable_auto_save()
            .build()
            .unwrap();
        let key = "workspace:v2:test";
        let legacy_key = "workspace:test";
        let legacy = json!({"messages": ["old"]});
        store.set(legacy_key, legacy.clone());
        assert!(compare_and_save(
            &store,
            legacy_key,
            0,
            json!({"version": 2, "sessions": [1]})
        )
        .is_err());
        let write =
            |id| compare_and_save(&store, key, 0, json!({"version": 2, "sessions": [id]})).unwrap();
        std::thread::scope(|scope| {
            let first = scope.spawn(|| write(1));
            let second = scope.spawn(|| write(2));
            assert_ne!(first.join().unwrap(), second.join().unwrap());
        });
        let mut state = store.get(key).unwrap();
        assert_eq!(state["revision"], 1);
        state["sessions"].as_array_mut().unwrap().push(json!(3));
        assert!(compare_and_save(&store, key, 1, state).unwrap());
        let file = std::fs::read(dir.path().join(STORE_FILE)).unwrap();
        let contents: Value = serde_json::from_slice(&file).unwrap();
        assert_eq!(contents[legacy_key], legacy);
        let saved = &contents[key];
        assert_eq!(saved["revision"], 2);
        assert_eq!(saved["sessions"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn failed_save_restores_the_previous_revision_and_messages() {
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(STORE_FILE);
        let store = app
            .store_builder(&path)
            .disable_auto_save()
            .build()
            .unwrap();
        let key = "workspace:v2:test";
        let initial = json!({"version": 2, "sessions": ["first"]});
        assert!(compare_and_save(&store, key, 0, initial).unwrap());
        let saved = store.get(key);
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        let update = json!({"version": 2, "sessions": ["second"]});
        assert!(compare_and_save(&store, key, 1, update).is_err());
        assert_eq!(store.get(key), saved);
    }
}
