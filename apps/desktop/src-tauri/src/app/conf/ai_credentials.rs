//! Only the sealed payload is persisted. Settings commands expose presence and header
//! names, while the AI SDK resolves values for one saved provider at request time.
use super::{AppConf, CONFIG_COMMAND_WRITE_QUEUE, CONFIG_STORE_WRITE_LOCK};
use crate::app::startup_io;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN},
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::Once};
use tauri::AppHandle;

const PROVIDERS: [&str; 4] = ["openai", "deepseek", "google", "ollama"];
const LOCKED: &str = "credentials";
type Result<T> = std::result::Result<T, String>;

fn prefix(provider: &str) -> Result<&'static str> {
    match provider {
        "openai" => Ok("extensions_chatgpt"),
        "deepseek" => Ok("extensions_deepseek"),
        "google" => Ok("extensions_google"),
        "ollama" => Ok("extensions_ollama"),
        _ => Err("provider".into()),
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompatibleConnection {
    name: String,
    api_base: String,
    api_style: String,
    models: String,
}

fn is_connection(id: &str) -> bool {
    id.strip_prefix("openai@").is_some_and(|suffix| {
        (1..=64).contains(&suffix.len())
            && suffix
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    })
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SealedCredentials {
    nonce: String,
    ciphertext: String,
    has_key: bool,
    header_names: Vec<String>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Credentials {
    api_key: String,
    headers: BTreeMap<String, String>,
}

impl Credentials {
    fn is_empty(&self) -> bool {
        self.api_key.is_empty() && self.headers.is_empty()
    }
}

fn system_key(create: bool) -> Result<LessSafeKey> {
    let entry =
        keyring::Entry::new("com.drl990114.markflowy", "ai-credentials-v1").map_err(|_| LOCKED)?;
    let bytes = match entry.get_secret() {
        Ok(bytes) => bytes,
        Err(keyring::Error::NoEntry) if create => {
            let mut bytes = [0u8; 32];
            SystemRandom::new().fill(&mut bytes).map_err(|_| LOCKED)?;
            entry.set_secret(&bytes).map_err(|_| LOCKED)?;
            // Verify persistence before migrating the only copy of an old key.
            if entry.get_secret().map_err(|_| LOCKED)? != bytes {
                return Err(LOCKED.into());
            }
            bytes.to_vec()
        }
        _ => return Err(LOCKED.into()),
    };
    Ok(LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, &bytes).map_err(|_| LOCKED)?,
    ))
}

fn aad(provider: &str, base: &str) -> Aad<String> {
    Aad::from(format!("markflowy-ai-v1:{provider}:{base}"))
}

fn seal(
    key: &LessSafeKey,
    provider: &str,
    base: &str,
    value: &Credentials,
) -> Result<SealedCredentials> {
    let mut bytes = serde_json::to_vec(value).map_err(|_| LOCKED)?;
    let mut nonce = [0u8; NONCE_LEN];
    SystemRandom::new().fill(&mut nonce).map_err(|_| LOCKED)?;
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        aad(provider, base),
        &mut bytes,
    )
    .map_err(|_| LOCKED)?;
    Ok(SealedCredentials {
        nonce: STANDARD.encode(nonce),
        ciphertext: STANDARD.encode(bytes),
        has_key: !value.api_key.is_empty(),
        header_names: value.headers.keys().cloned().collect(),
    })
}

impl SealedCredentials {
    fn open(&self, key: &LessSafeKey, provider: &str, base: &str) -> Result<Credentials> {
        let nonce = STANDARD.decode(&self.nonce).map_err(|_| LOCKED)?;
        let mut bytes = STANDARD.decode(&self.ciphertext).map_err(|_| LOCKED)?;
        let plaintext = key
            .open_in_place(
                Nonce::try_assume_unique_for_key(&nonce).map_err(|_| LOCKED)?,
                aad(provider, base),
                &mut bytes,
            )
            .map_err(|_| LOCKED)?;
        serde_json::from_slice(plaintext).map_err(|_| LOCKED.into())
    }
}

fn as_json(conf: &AppConf) -> Result<Value> {
    serde_json::to_value(conf).map_err(|_| "config".into())
}

fn field<'a>(conf: &'a Value, prefix: &str, name: &str) -> &'a str {
    conf[format!("{prefix}_{name}")]
        .as_str()
        .unwrap_or_default()
}

fn legacy(value: &Value, prefix: &str) -> Credentials {
    Credentials {
        api_key: field(value, prefix, "apikey").trim().to_string(),
        headers: value[format!("{prefix}_request_headers")]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(name, value)| {
                Some((name.trim().to_string(), value.as_str()?.trim().to_string()))
            })
            .filter(|(name, value)| !name.is_empty() && !value.is_empty())
            .collect(),
    }
}

pub(super) fn has_legacy(conf: &AppConf) -> bool {
    [
        &conf.extensions_chatgpt_apikey,
        &conf.extensions_deepseek_apikey,
        &conf.extensions_google_apikey,
    ]
    .iter()
    .any(|s| s.as_deref().is_some_and(|v| !v.is_empty()))
        || [
            &conf.extensions_chatgpt_request_headers,
            &conf.extensions_deepseek_request_headers,
            &conf.extensions_google_request_headers,
            &conf.extensions_ollama_request_headers,
        ]
        .iter()
        .any(|h| h.as_ref().is_some_and(|v| !v.is_empty()))
}

fn clear_legacy(value: &mut Value, prefix: &str) {
    if let Some(key) = value.get_mut(format!("{prefix}_apikey")) {
        *key = json!("");
    }
    value[format!("{prefix}_request_headers")] = json!({});
}

fn migrate(conf: &AppConf, key: &LessSafeKey) -> Result<AppConf> {
    let mut value = as_json(conf)?;
    for provider in PROVIDERS {
        let prefix = prefix(provider)?;
        let secrets = legacy(&value, prefix);
        if !secrets.is_empty() {
            let base = field(&value, prefix, "apibase");
            value["ai_credentials"][provider] = json!(seal(key, provider, base, &secrets)?);
        }
        clear_legacy(&mut value, prefix);
    }
    serde_json::from_value(value).map_err(|_| LOCKED.into())
}

pub(super) fn migrate_once(app: &AppHandle, current: AppConf) -> AppConf {
    static ATTEMPT: Once = Once::new();
    if !has_legacy(&current) {
        return current;
    }
    // Do not trigger repeated keychain prompts on every window refresh.
    let mut saved = None;
    ATTEMPT.call_once(|| {
        saved = system_key(true)
            .and_then(|key| migrate(&current, &key))
            .and_then(|conf| conf.write_to_store(app))
            .ok();
    });
    if let Some(conf) = saved {
        super::replace_cached_conf(conf.clone());
        return conf;
    }
    current
}

pub(super) fn public_settings(conf: &AppConf) -> Result<Value> {
    let mut value = as_json(conf)?;
    value["ai_credentials"] = json!({});
    for provider in PROVIDERS {
        let prefix = prefix(provider)?;
        let old = legacy(&value, prefix);
        clear_legacy(&mut value, prefix);
        if !old.is_empty() {
            value["ai_credentials"][provider] = json!({
                "revision": "legacy", "hasKey": !old.api_key.is_empty(),
                "headerNames": old.headers.keys().collect::<Vec<_>>()
            });
        } else if let Some(data) = conf
            .ai_credentials
            .as_ref()
            .and_then(|map| map.get(provider))
        {
            value["ai_credentials"][provider] = json!({
                "revision": data.nonce, "hasKey": data.has_key, "headerNames": data.header_names
            });
        }
    }
    if let (Some(connections), Some(credentials)) = (&conf.ai_connections, &conf.ai_credentials) {
        for id in connections.keys().filter(|id| is_connection(id)) {
            if let Some(data) = credentials.get(id) {
                value["ai_credentials"][id] = json!({
                    "revision": data.nonce, "hasKey": data.has_key, "headerNames": data.header_names
                });
            }
        }
    }
    Ok(value)
}

pub(super) fn validate_public_patch(patch: &Value) -> Result<()> {
    for name in patch.as_object().ok_or("config")?.keys() {
        if name == "ai_credentials"
            || name == "ai_connections"
            || name.starts_with("extensions_")
                && (name.ends_with("_apikey")
                    || name.ends_with("_request_headers")
                    || name.ends_with("_apibase"))
        {
            return Err("provider".into());
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ProviderUpdate {
    provider: String,
    connection_id: Option<String>,
    connection_name: Option<String>,
    expected_name: Option<String>,
    #[serde(default)]
    remove: bool,
    expected_base: String,
    expected_revision: Option<String>,
    expected_models: String,
    expected_api_style: Option<String>,
    api_base: String,
    api_style: Option<String>,
    // null keeps an existing value, an empty key explicitly removes it.
    api_key: Option<String>,
    headers: BTreeMap<String, Option<String>>,
    models: String,
}

fn validate_base(base: &str, authenticated: bool) -> Result<()> {
    if base.is_empty() {
        return Ok(());
    }
    let url = url::Url::parse(base).map_err(|_| "address")?;
    let local = match url.host() {
        Some(url::Host::Domain("localhost")) => true,
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        _ => false,
    };
    if !(url.scheme() == "https" || url.scheme() == "http" && (local || !authenticated))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.has_host()
    {
        return Err("address".into());
    }
    Ok(())
}

fn update_provider(
    conf: &AppConf,
    input: ProviderUpdate,
    get_key: impl Fn(bool) -> Result<LessSafeKey>,
) -> Result<AppConf> {
    let prefix = prefix(&input.provider)?;
    let named = input.connection_id.is_some();
    let provider = input.connection_id.as_deref().unwrap_or(&input.provider);
    if (named && (input.provider != "openai" || !is_connection(provider)))
        || (input.remove && !named)
    {
        return Err("provider".into());
    }
    let mut value = as_json(conf)?;
    let previous = conf
        .ai_connections
        .as_ref()
        .and_then(|map| map.get(provider));
    let old = if named {
        if previous.map(|c| c.name.as_str()) != input.expected_name.as_deref()
            || previous.map(|c| c.api_base.as_str()).unwrap_or_default() != input.expected_base
            || previous.map(|c| c.models.as_str()).unwrap_or_default() != input.expected_models
            || previous.map(|c| c.api_style.as_str()) != input.expected_api_style.as_deref()
        {
            return Err("stale".into());
        }
        Credentials::default()
    } else {
        if field(&value, prefix, "apibase") != input.expected_base
            || field(&value, prefix, "models") != input.expected_models
            || (provider == "openai"
                && input.expected_api_style != conf.extensions_chatgpt_api_style)
        {
            return Err("stale".into());
        }
        legacy(&value, prefix)
    };
    let stored = conf
        .ai_credentials
        .as_ref()
        .and_then(|map| map.get(provider));
    let revision = if old.is_empty() {
        stored.map(|s| s.nonce.as_str())
    } else {
        Some("legacy")
    };
    if input.expected_revision.as_deref() != revision {
        return Err("stale".into());
    }
    let base = input.api_base.trim().trim_end_matches('/');
    let style = match input.api_style.as_deref() {
        Some("chat") => "chat",
        _ => "responses",
    };
    let copilot = conf.copilot_provider.as_deref().unwrap_or_default();
    let is_active = if named {
        copilot == provider
    } else {
        copilot.eq_ignore_ascii_case(provider)
            || (provider == "openai" && copilot.eq_ignore_ascii_case("chatgpt"))
    };
    // A discovered Ollama model need not be in the manual list.
    let removed_model = conf.copilot_model.as_deref().is_some_and(|model| {
        !model.is_empty()
            && provider != "ollama"
            && input
                .expected_models
                .split(',')
                .any(|id| id.trim() == model)
            && !input.models.split(',').any(|id| id.trim() == model)
    });
    if is_active
        && (input.remove
            || removed_model
            || base != input.expected_base.trim().trim_end_matches('/'))
    {
        value["copilot_model"] = json!("");
        if input.remove {
            value["copilot_provider"] = json!("");
        }
    }
    if input.remove {
        for key in ["ai_connections", "ai_credentials"] {
            if let Some(map) = value[key].as_object_mut() {
                map.remove(provider);
            }
        }
        return serde_json::from_value(value).map_err(|_| "config".into());
    }
    if named {
        let name = input.connection_name.as_deref().unwrap_or_default().trim();
        if name.is_empty() || name.chars().count() > 80 || base.is_empty() {
            return Err("address".into());
        }
        value["ai_connections"][provider] = json!(CompatibleConnection {
            name: name.into(),
            api_base: base.into(),
            api_style: style.into(),
            models: input.models,
        });
    } else {
        clear_legacy(&mut value, prefix);
        value[format!("{prefix}_apibase")] = json!(base);
        value[format!("{prefix}_models")] = json!(input.models);
        if provider == "openai" {
            value["extensions_chatgpt_api_style"] = json!(style);
        }
    }
    // Editing just the visible model list must work even with a locked keychain.
    if base == input.expected_base
        && old.is_empty()
        && stored.is_some_and(|data| {
            (input.api_key.is_none() || (!data.has_key && input.api_key.as_deref() == Some("")))
                && input.headers.keys().eq(data.header_names.iter())
                && input.headers.values().all(Option::is_none)
        })
    {
        return serde_json::from_value(value).map_err(|_| "config".into());
    }
    let same_target = base == input.expected_base.trim().trim_end_matches('/');
    let mut unlocked = None;
    let mut secrets = if !same_target {
        Credentials::default()
    } else if let Some(data) = stored.filter(|data| {
        old.is_empty()
            && ((input.api_key.is_none() && data.has_key)
                || input.headers.values().any(Option::is_none))
    }) {
        data.open(
            unlocked.insert(get_key(false)?),
            provider,
            &input.expected_base,
        )?
    } else {
        old
    };
    if let Some(key) = input.api_key {
        secrets.api_key = key.trim().to_string();
    }
    let mut headers = BTreeMap::new();
    for (name, replacement) in input.headers {
        let header = replacement
            .or_else(|| secrets.headers.remove(&name))
            .ok_or("headers")?;
        if name.is_empty() || header.trim().is_empty() || header.contains(['\r', '\n']) {
            return Err("headers".into());
        }
        headers.insert(name, header.trim().to_string());
    }
    secrets.headers = headers;
    validate_base(base, !secrets.is_empty())?;
    if secrets.api_key.contains(char::is_whitespace)
        || (provider == "ollama" && !secrets.api_key.is_empty())
    {
        return Err("auth".into());
    }
    if secrets.is_empty() {
        if let Some(map) = value["ai_credentials"].as_object_mut() {
            map.remove(provider);
        }
    } else {
        let key = match unlocked {
            Some(key) => key,
            None => get_key(true)?,
        };
        value["ai_credentials"][provider] = json!(seal(&key, provider, base, &secrets)?);
    }
    serde_json::from_value(value).map_err(|_| "config".into())
}

#[tauri::command]
pub(crate) async fn save_ai_provider(app: AppHandle, data: ProviderUpdate) -> Result<Value> {
    let _queue = CONFIG_COMMAND_WRITE_QUEUE.lock().await;
    startup_io::run(move || {
        let _guard = CONFIG_STORE_WRITE_LOCK.lock().map_err(|_| "config")?;
        let conf = AppConf::read_with_app(&app);
        let mut candidate = update_provider(&conf, data, system_key)?;
        if has_legacy(&candidate) {
            candidate = migrate(&candidate, &system_key(true)?)?;
        }
        let saved = candidate.write_to_store(&app).map_err(|_| "config")?;
        super::replace_cached_conf(saved.clone());
        public_settings(&saved)
    })
    .await
    .map_err(|_| "config")?
}

#[tauri::command]
pub(crate) async fn resolve_ai_credentials(
    app: AppHandle,
    provider: String,
    api_base: String,
    revision: String,
) -> Result<Credentials> {
    startup_io::run(move || {
        let _guard = CONFIG_STORE_WRITE_LOCK.lock().map_err(|_| LOCKED)?;
        let conf = AppConf::read_with_app(&app);
        let value = as_json(&conf)?;
        if is_connection(&provider) {
            let connection = conf
                .ai_connections
                .as_ref()
                .and_then(|map| map.get(&provider))
                .ok_or("stale")?;
            if connection.api_base != api_base {
                return Err("stale".into());
            }
        } else {
            let prefix = prefix(&provider)?;
            if field(&value, prefix, "apibase") != api_base {
                return Err("stale".into());
            }
            if revision == "legacy" {
                validate_base(api_base.trim(), true)?;
                let secrets = legacy(&value, prefix);
                if !secrets.is_empty() {
                    return Ok(secrets);
                }
            }
        }
        validate_base(api_base.trim(), true)?;
        let data = conf
            .ai_credentials
            .as_ref()
            .and_then(|map| map.get(&provider))
            .filter(|s| s.nonce == revision)
            .ok_or("stale")?;
        data.open(&system_key(false)?, &provider, &api_base)
    })
    .await
    .map_err(|_| LOCKED)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_key(_: bool) -> Result<LessSafeKey> {
        Ok(LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, &[0x32; 32]).unwrap(),
        ))
    }

    fn sample() -> AppConf {
        serde_json::from_value(json!({
            "theme": "user-theme",
            "extensions_chatgpt_models": "old,custom:latest",
            "extensions_chatgpt_apikey": "secret-openai",
            "extensions_chatgpt_request_headers": {"X-User": "secret-header"},
            "extensions_deepseek_apikey": "secret-deepseek",
            "extensions_google_apikey": "secret-google",
            "extensions_ollama_request_headers": {"Authorization": "Bearer secret-ollama"}
        }))
        .unwrap()
    }

    fn edit(conf: &AppConf) -> ProviderUpdate {
        let public = public_settings(conf).unwrap();
        serde_json::from_value(json!({
            "provider": "openai",
            "expectedRevision": public["ai_credentials"]["openai"]["revision"],
            "expectedApiStyle": public["extensions_chatgpt_api_style"],
            "expectedBase": "",
            "expectedModels": "old,custom:latest",
            "apiBase": "",
            "apiKey": null,
            "headers": {"X-User": null},
            "models": "new:tag",
        }))
        .unwrap()
    }

    #[test]
    fn migration_encrypts_all_providers_and_redacts_both_public_snapshots() {
        let old = sample();
        let public = public_settings(&old).unwrap();
        assert_eq!(public["ai_credentials"]["openai"]["revision"], "legacy");
        assert!(!public.to_string().contains("secret-"));
        let key = test_key(true).unwrap();
        let migrated = migrate(&old, &key).unwrap();
        assert!(!has_legacy(&migrated));
        let disk = as_json(&migrated).unwrap();
        assert!(!disk.to_string().contains("secret-"));
        let reloaded: AppConf = serde_json::from_value(disk).unwrap();
        let public = public_settings(&reloaded).unwrap();
        assert!(!public.to_string().contains("ciphertext"));
        assert!(!public.to_string().contains("secret-"));
        assert_eq!(public["ai_credentials"]["ollama"]["hasKey"], false);
        assert_eq!(
            public["ai_credentials"]["ollama"]["headerNames"],
            json!(["Authorization"])
        );
        assert_eq!(public["extensions_chatgpt_models"], "old,custom:latest");
        assert_eq!(public["theme"], "user-theme");
        for provider in PROVIDERS {
            let data = &reloaded.ai_credentials.as_ref().unwrap()[provider];
            let original = legacy(&as_json(&old).unwrap(), prefix(provider).unwrap());
            let opened = data.open(&key, provider, "").unwrap();
            assert_eq!(opened.api_key, original.api_key);
            assert_eq!(opened.headers, original.headers);
        }
    }

    #[test]
    fn rejects_tampering_and_different_provider_or_endpoint() {
        let key = test_key(true).unwrap();
        let mut record = migrate(&sample(), &key)
            .unwrap()
            .ai_credentials
            .unwrap()
            .remove("openai")
            .unwrap();
        assert!(record.open(&key, "google", "").is_err());
        assert!(record
            .open(&key, "openai", "https://another.example/v1")
            .is_err());
        record.ciphertext.replace_range(..4, "xxxx");
        assert!(record.open(&key, "openai", "").is_err());
    }

    #[test]
    fn edits_retain_hidden_headers_and_reject_old_window_revisions() {
        let conf = migrate(&sample(), &test_key(true).unwrap()).unwrap();
        let mut update = edit(&conf);
        update.api_key = Some("new-secret".into());
        update.api_style = Some("chat".into());
        let saved = update_provider(&conf, update, test_key).unwrap();
        let data = &saved.ai_credentials.as_ref().unwrap()["openai"];
        let opened = data.open(&test_key(false).unwrap(), "openai", "").unwrap();
        assert_eq!(opened.api_key, "new-secret");
        assert_eq!(opened.headers["X-User"], "secret-header");
        assert_eq!(saved.extensions_chatgpt_api_style.as_deref(), Some("chat"));
        assert_eq!(saved.extensions_chatgpt_models.as_deref(), Some("new:tag"));
        assert!(!as_json(&saved).unwrap().to_string().contains("new-secret"));
        let mut stale = edit(&conf);
        stale.expected_models = "new:tag".into();
        assert_eq!(
            update_provider(&saved, stale, test_key).unwrap_err(),
            "stale"
        );
    }

    #[test]
    fn stale_window_cannot_overwrite_a_protocol_only_change() {
        let mut conf = migrate(&sample(), &test_key(true).unwrap()).unwrap();
        conf.extensions_chatgpt_api_style = Some("responses".into());
        let stale = edit(&conf);
        conf.extensions_chatgpt_api_style = Some("chat".into());
        assert_eq!(
            update_provider(&conf, stale, |_| panic!("unexpected unlock")).unwrap_err(),
            "stale"
        );
    }

    #[test]
    fn failure_does_not_lose_the_original_or_store_a_new_plaintext_key() {
        let conf = sample();
        let mut input = edit(&conf);
        input.api_key = Some("replacement".into());
        assert_eq!(
            update_provider(&conf, input, |_| Err(LOCKED.into())).unwrap_err(),
            LOCKED
        );
        assert_eq!(
            conf.extensions_chatgpt_apikey.as_deref(),
            Some("secret-openai")
        );
        assert!(!public_settings(&conf)
            .unwrap()
            .to_string()
            .contains("secret-"));
        for name in [
            "ai_credentials",
            "extensions_chatgpt_apikey",
            "extensions_google_apibase",
            "extensions_deepseek_request_headers",
            "extensions_ollama_request_headers",
        ] {
            assert!(validate_public_patch(&json!({name: "arbitrary"})).is_err());
        }
        assert!(validate_public_patch(&json!({"theme":"ok"})).is_ok());
    }

    #[test]
    fn endpoint_change_or_explicit_removal_drops_credentials_without_unlocking() {
        let conf = migrate(&sample(), &test_key(true).unwrap()).unwrap();
        for change_address in [false, true] {
            let mut update = edit(&conf);
            update.headers.clear();
            if change_address {
                update.api_base = "http://localhost:1234/v1".to_string();
            } else {
                update.api_key = Some(String::new());
            }
            let saved =
                update_provider(&conf, update, |_| panic!("unexpected credential access")).unwrap();
            let public = public_settings(&saved).unwrap();
            assert!(public["ai_credentials"]["openai"].is_null());
            assert_eq!(public["ai_credentials"]["deepseek"]["hasKey"], true);
        }
    }

    #[test]
    fn editing_the_model_list_keeps_the_sealed_record_and_does_not_unlock() {
        let conf = migrate(&sample(), &test_key(true).unwrap()).unwrap();
        let saved = update_provider(&conf, edit(&conf), |_| panic!("unexpected unlock")).unwrap();
        assert_eq!(saved.ai_credentials, conf.ai_credentials);
        assert_eq!(saved.extensions_chatgpt_models.as_deref(), Some("new:tag"));
    }

    #[test]
    fn removing_the_selected_model_clears_only_its_copilot_selection() {
        let mut conf = migrate(&sample(), &test_key(true).unwrap()).unwrap();
        conf.copilot_provider = Some("ChatGPT".into());
        conf.copilot_model = Some("custom:latest".into());
        let saved = update_provider(&conf, edit(&conf), test_key).unwrap();
        assert_eq!(saved.copilot_model.as_deref(), Some(""));
        conf.copilot_provider = Some("DeepSeek".into());
        let other = update_provider(&conf, edit(&conf), test_key).unwrap();
        assert_eq!(other.copilot_model, conf.copilot_model);
    }

    #[test]
    fn compatible_connections_keep_independent_settings_and_credentials() {
        let mut conf = migrate(&sample(), &test_key(true).unwrap()).unwrap();
        let original = conf.ai_credentials.as_ref().unwrap()["openai"].clone();
        for id in ["openai@one", "openai@two"] {
            let update = serde_json::from_value(json!({
                "provider": "openai", "connectionId": id, "connectionName": id,
                "expectedBase": "", "expectedModels": "", "apiBase": "https://example.com/v1",
                "models": "same", "apiStyle": "chat", "apiKey": "secret-value", "headers": {}
            }))
            .unwrap();
            conf = update_provider(&conf, update, test_key).unwrap();
        }
        let public = public_settings(&conf).unwrap();
        assert!(!public.to_string().contains("secret-value"));
        assert_eq!(public["ai_connections"]["openai@one"]["apiStyle"], "chat");
        assert_eq!(public["ai_credentials"]["openai@two"]["hasKey"], true);
        assert!(validate_public_patch(&json!({"ai_connections": {}})).is_err());
        conf.copilot_provider = Some("openai@one".into());
        conf.copilot_model = Some("same".into());
        let mut remove: ProviderUpdate = serde_json::from_value(json!({
            "provider": "openai", "connectionId": "openai@one", "remove": true,
            "expectedRevision": public["ai_credentials"]["openai@one"]["revision"],
            "expectedName": "old", "expectedBase": "https://example.com/v1",
            "expectedModels": "same", "expectedApiStyle": "chat",
            "apiBase": "", "models": "", "headers": {}
        }))
        .unwrap();
        assert!(update_provider(&conf, remove, test_key).is_err());
        remove = serde_json::from_value(json!({
            "provider": "openai", "connectionId": "openai@one", "remove": true,
            "expectedRevision": public["ai_credentials"]["openai@one"]["revision"],
            "expectedName": "openai@one", "expectedBase": "https://example.com/v1",
            "expectedModels": "same", "expectedApiStyle": "chat",
            "apiBase": "", "models": "", "headers": {}
        }))
        .unwrap();
        let saved =
            update_provider(&conf, remove, |_| panic!("unnecessary keychain access")).unwrap();
        let data = saved.ai_credentials.as_ref().unwrap();
        assert_eq!(data["openai"], original);
        assert!(!data.contains_key("openai@one"));
        assert!(data.contains_key("openai@two"));
        assert_eq!(saved.copilot_model.as_deref(), Some(""));
        assert_eq!(saved.ai_connections.unwrap().len(), 1);
    }

    #[test]
    fn validates_authenticated_targets_before_saving() {
        for invalid in [
            "http://remote.example",
            "https://user@remote.example/v1",
            "https://remote.example?key=example",
            "https://remote.example/#invalid",
            "file:///tmp",
        ] {
            assert!(validate_base(invalid, true).is_err());
        }
        for valid in [
            "",
            "http://localhost:1234/v1",
            "http://[::1]/api",
            "http://127.0.0.1:11434",
            "https://example.org/v1",
        ] {
            assert!(validate_base(valid, true).is_ok());
        }
    }
}
